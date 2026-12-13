"""Copy a complete export into a new trip. Never resolve an exported ID against local data."""

import errno
import json
import sqlite3
import tempfile
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool

from . import import_media, import_schema, journal, notebook, store
from .import_schema import require

router = APIRouter()
MAX_BYTES = 2 * 1024**3


def resolve(mapping, key):
    require(key in mapping, "Eine Verknüpfung verweist auf einen Eintrag außerhalb dieser Reise.")
    return mapping[key]


def optional(mapping, key):
    return None if key is None else resolve(mapping, key)


def mapped_places(ids, keys):
    require(len(keys) == len(set(keys)), "Ein Ort ist mehrfach mit demselben Eintrag verknüpft.")
    return [resolve(ids["stop"], key) for key in keys]


def restore_stages(con, tid, stages, ids):
    for stage in stages:
        sid = con.execute("INSERT INTO stages(trip_id,name,notes,position) VALUES(?,?,?,?)",
                          (tid, stage.name, stage.notes, stage.position)).lastrowid
        ids["stage"][stage.id] = sid
        for variant in stage.variants:
            vid = con.execute("INSERT INTO stage_variants(stage_id,name,notes) VALUES(?,?,?)",
                              (sid, variant.name, variant.notes)).lastrowid
            ids["variant"][variant.id] = vid
            if variant.id == stage.active_variant_id:
                con.execute("UPDATE stages SET active_variant_id=? WHERE id=?", (vid, sid))


def restore_records(con, tid, source, ids):
    # Reserve IDs first. Splitting allocation from filling the rows preserves circular cost links.
    # Replaying checkouts or calling upsert here would change inventory and create duplicate costs.
    def reserve(group):
        return con.execute("INSERT INTO records(trip_id,collection,data) VALUES(?,?,'{}')",
                           (tid, group)).lastrowid

    for kind, group in notebook.RECORD_GROUPS.items():
        for row in sorted(getattr(source, group), key=lambda r: r.id):
            ids[kind][row.id] = reserve(group)
    stop_ids = ids["stop"]
    # Notebook, diary and transport refer to geographic places, never to repeated visits.
    ids["stop"] = {p.id: stop_ids[p.id] for p in source.places}
    variants = {v.id: s.id for s in source.stages for v in s.variants}
    historical_lines = {}
    for kind, group in notebook.RECORD_GROUPS.items():
        for row in getattr(source, group):
            fields = {k: store.simple(v) for k, v in row.model_dump(exclude={"id", "trip_id"}).items()}
            local_id = stop_ids[row.id] if kind == "stop" else ids[kind][row.id]
            if kind == "stop":
                if row.variant_id is not None:
                    require(resolve(variants, row.variant_id) == row.stage_id,
                            "Eine Variante gehört nicht zur angegebenen Etappe.")
                fields.update(place_id=resolve(ids["stop"], row.place_id),
                              stage_id=optional(ids["stage"], row.stage_id),
                              variant_id=optional(ids["variant"], row.variant_id))
            if group in store.COSTED or group == "shopping":
                fields["expense_id"] = optional(ids["expense"], row.expense_id)
            if kind == "mobility":
                fields["stop_id"] = optional(ids["stop"], row.stop_id)
            if kind == "expense":
                if row.source_type in store.COSTED:
                    owner = "purchase" if row.source_type == "purchases" else "mobility"
                    fields["source_id"] = resolve(ids[owner], row.source_id)
                for line in fields["items"]:
                    old_id = line["id"]
                    if old_id in ids["shopping"]:
                        line["id"] = ids["shopping"][old_id]
                    else:
                        # Give an already-deleted shopping line a unique, retired ID. Multiple
                        # partial receipts can share it, but a future purchase must never reuse it.
                        if old_id not in historical_lines:
                            retired = reserve("shopping")
                            con.execute("DELETE FROM records WHERE trip_id=? AND id=?", (tid, retired))
                            historical_lines[old_id] = retired
                        line["id"] = historical_lines[old_id]
                    line["quantity"] = float(line["quantity"])
            store.put(con, tid, group, {**fields, "id": local_id})

    used = {s.place_id for s in source.stops if not s.saved or s.id != s.place_id}
    for p in source.places:
        links = json.dumps([link.model_dump() for link in p.links], ensure_ascii=False)
        con.execute("""INSERT INTO places(id,trip_id,category,icon_type,icon,links,osm_type,osm_id,anchor_used)
                       VALUES(?,?,?,?,?,?,?,?,?)""",
                    (ids["stop"][p.id], tid, p.category, p.icon_type, p.icon, links, p.osm_type, p.osm_id, p.id in used))


def restore_journal(con, tid, source, ids):
    for entry in source.journal_entries:
        body = journal.JournalEntry(date=entry.date, title=entry.title, text=entry.text,
                                    stop_ids=mapped_places(ids, entry.stop_ids))
        ids["journal"][entry.id] = journal.create_entry(con, tid, body)["id"]
    for pid in mapped_places(ids, source.favorite_stop_ids):
        con.execute("INSERT INTO favorite_stops(stop_id) VALUES(?)", (pid,))
    # favorite_copies is provenance from a different trip. Its place is already in this
    # export, but the original trip must not be linked to an unrelated local one.


def restore_notebook(con, tid, book, ids):
    # A subtopic can occur before its parent in the file after moves. Traverse the tree from its roots.
    children = defaultdict(list)
    for topic in book.topics:
        children[topic.parent_id].append(topic)
    pending = deque(children[None])
    while pending:
        topic = pending.popleft()
        parent = optional(ids["topic"], topic.parent_id)
        ids["topic"][topic.id] = con.execute(
            "INSERT INTO notebook_topics(trip_id,parent_id,title,position) VALUES(?,?,?,?)",
            (tid, parent, topic.title, topic.position)).lastrowid
        pending.extend(children.get(topic.id, ()))
    require(len(ids["topic"]) == len(book.topics), "Im Planungsheft fehlt ein übergeordnetes Thema oder es gibt einen Kreis.")
    for note in book.notes:
        ids["note"][note.id] = con.execute(
            "INSERT INTO notebook_notes(trip_id,topic_id,title,body,position,revision) VALUES(?,?,?,?,?,?)",
            (tid, resolve(ids["topic"], note.topic_id), note.title, note.body, note.position, note.revision)).lastrowid
    for area in book.areas:
        aid = con.execute("INSERT INTO notebook_areas(trip_id,name) VALUES(?,?)", (tid, area.name)).lastrowid
        ids["area"][area.id] = aid
        notebook.set_area_stops(con, tid, aid, mapped_places(ids, area.stop_ids))
    for link in book.links:
        notebook.add_link(con, tid, notebook.LinkCreate(
            source_type=link.source_type, source_id=resolve(ids[link.source_type], link.source_id),
            target_type=link.target_type, target_id=resolve(ids[link.target_type], link.target_id)))


def import_file(file, name):
    file.seek(0)
    try:
        with import_media.read_export(file) as (data, media):
            source = import_schema.load(data)
            fields = source.trip.model_dump(exclude={"id", "is_demo"})
            if name is not None and name.strip():
                fields["name"] = name.strip()
            with store.session(True) as con:
                trip = store.create_trip(con, fields)
                tid = trip["id"]
                ids = defaultdict(dict)
                restore_stages(con, tid, source.stages, ids)
                restore_records(con, tid, source, ids)
                restore_journal(con, tid, source, ids)
                restore_notebook(con, tid, source.notebook, ids)
                media.restore(con, tid, ids["stop"], ids["journal"])
                return trip
    except sqlite3.IntegrityError as exc:
        raise HTTPException(422, "Doppelte oder ungültige Einträge in der Exportdatei.") from exc
    except (UnicodeError, OverflowError, RecursionError, ValueError) as exc:
        raise HTTPException(422, "Die Datei enthält ungültige Reisedaten.") from exc


@router.post("/api/trips/import", status_code=201, openapi_extra={
    "requestBody": {"required": True, "content": {"application/json": {"schema": {"type": "object"}}}},
})
async def import_trip(request: Request, name: str | None = Query(None, max_length=250)):
    """Upload one Road-Runner JSON export as the request body and create an independent trip."""
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Bitte eine Road-Runner-Exportdatei als JSON hochladen.")
    length = request.headers.get("content-length", "")
    if length.isdigit() and (len(length) > 20 or int(length) > MAX_BYTES):
        raise HTTPException(413, "Die Exportdatei darf höchstens 2 GiB groß sein.")
    size = 0
    # A mobile connection may be slow. Only hold the SQLite write lock once the upload is complete.
    try:
        with tempfile.TemporaryFile() as file:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_BYTES:
                    raise HTTPException(413, "Die Exportdatei darf höchstens 2 GiB groß sein.")
                await run_in_threadpool(file.write, chunk)
            if not size:
                raise HTTPException(422, "Die Exportdatei ist leer.")
            return await run_in_threadpool(import_file, file, name)
    except OSError as exc:
        if exc.errno != errno.ENOSPC:
            raise
        raise HTTPException(507, "Auf dem Server fehlt Speicherplatz für die Importdatei.") from exc
    except sqlite3.OperationalError as exc:
        if getattr(exc, "sqlite_errorcode", None) != sqlite3.SQLITE_FULL:
            raise
        raise HTTPException(507, "Im Datenvolume fehlt Speicherplatz für die neue Reise.") from exc
