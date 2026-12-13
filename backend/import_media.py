"""Read a Road-Runner export without materializing its Base64 attachments in RAM."""

import base64
import binascii
import hashlib
import json
import mmap
import re
import shutil
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass

from fastapi import HTTPException

from . import journal_media, place_images
from .import_schema import EXPORT_SCHEMA_VERSION


MAX_METADATA = 32 * 1024 * 1024
_SECTION = re.compile(rb'"(journal_media_content|place_image_content)"\s*:\s*\{')
_ATTACHMENT = re.compile(rb'"([1-9][0-9]{0,18})"\s*:\s*"([^"]*)"')


def _invalid_constant(value):
    raise ValueError(value)


def _metadata(source):
    # Exported Base64 is plain ASCII without backslashes, quotes or braces. Leave
    # empty strings in its place so json.loads still validates the entire structure,
    # including duplicate IDs, delimiters and arbitrary ordering of the top-level keys.
    raw = bytearray()
    cursor = 0
    last_end = -1
    sections = {}

    def append_until(end):
        if end - cursor + len(raw) > MAX_METADATA:
            raise HTTPException(413, "Die Reisedaten ohne Bilder und Videos dürfen höchstens 32 MiB groß sein.")
        raw.extend(source[cursor:end])

    for section in _SECTION.finditer(source):
        field = section[1].decode("ascii")
        end = source.find(b"}", section.end())
        if end < 0 or section.start() <= last_end or field in sections:
            raise HTTPException(422, "Der Medienbereich der JSON-Datei ist beschädigt.")
        last_end = end
        spans = sections[field] = {}
        for item in _ATTACHMENT.finditer(source, section.end(), end):
            append_until(item.start(2))
            key = item[1].decode("ascii")
            if key in spans or item.start(2) == item.end(2):
                raise HTTPException(422, "Eine Mediendatei ist leer oder doppelt vorhanden.")
            spans[key] = item.span(2)
            cursor = item.end(2)
    append_until(len(source))

    # Only the root may contain these fields. A similarly named nested field
    # must never provide payload bytes for a different object.
    media_owner = None

    def checked_object(pairs):
        nonlocal media_owner
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise HTTPException(422, "Die JSON-Datei enthält doppelte Schlüssel.")
        if "journal_media_content" in obj or "place_image_content" in obj:
            if media_owner is not None:
                raise HTTPException(422, "Die JSON-Datei enthält verschachtelte Medienbereiche.")
            media_owner = obj
        return obj

    try:
        data = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=checked_object, parse_constant=_invalid_constant)
    except (ValueError, RecursionError) as exc:
        raise HTTPException(422, "Die Datei enthält kein gültiges JSON im UTF-8-Format.") from exc
    if not isinstance(data, dict) or (media_owner is not None and media_owner is not data):
        raise HTTPException(422, "Bitte wähle eine exportierte Road-Runner-Reise aus.")
    version = data.get("schema_version")
    for field, since in (("journal_media_content", 3), ("place_image_content", 5)):
        if type(version) is int and since <= version <= EXPORT_SCHEMA_VERSION and field not in data:
            raise HTTPException(422, "Der Medienbereich fehlt. Bitte verwende einen vollständigen Export.")
        values = data.pop(field, {})
        spans = sections.setdefault(field, {})
        if not isinstance(values, dict) or values.keys() != spans.keys() or any(v != "" for v in values.values()):
            raise HTTPException(422, "Die eingebetteten Mediendaten sind ungültig.")
    return data, sections


@dataclass
class _Attachment:
    owner: int
    cover: bool
    filename: str
    mime: str
    size: int
    span: tuple[int, int]

    def decode(self, source, file):
        digest = hashlib.sha256()
        start, end = self.span
        # A multiple of four keeps Base64 quanta intact at chunk boundaries.
        for offset in range(start, end, journal_media.CHUNK):
            stop = min(offset + journal_media.CHUNK, end)
            encoded = source[offset:stop]
            try:
                block = base64.b64decode(encoded, validate=True)
            except binascii.Error as exc:
                raise HTTPException(422, "Eine Mediendatei enthält ungültige Base64-Daten.") from exc
            # Padding can occur only at the end of the entire attachment.
            if (stop < end and encoded.endswith(b"=")) or (stop == end and base64.b64encode(block) != encoded):
                raise HTTPException(422, "Die Base64-Kodierung einer Mediendatei ist beschädigt.")
            file.write(block)
            digest.update(block)
        if file.tell() != self.size:
            raise HTTPException(422, "Die Größe einer Mediendatei stimmt nicht mit dem Export überein.")
        file.seek(0)
        mime = journal_media.media_type(file.read(4096))
        if mime != self.mime or (self.cover and not mime.startswith("image/")):
            raise HTTPException(422, "Der Dateityp eines Bildes oder Videos stimmt nicht mit dem Export überein.")
        file.seek(0)
        return digest.hexdigest()


def _attachment(spans, owner, metadata, cover=False):
    if type(owner) is not int or owner < 1 or not isinstance(metadata, dict):
        raise HTTPException(422, "Ungültige Medienzuordnung.")
    key = owner if cover else metadata.get("id")
    if type(key) is not int or key < 1 or str(key) not in spans:
        raise HTTPException(422, "Eine Mediendatei fehlt oder wurde mehrfach zugeordnet.")
    filename, size = metadata.get("filename"), metadata.get("size")
    if (not isinstance(filename, str) or not filename.strip() or len(filename) > 255 or
            not filename.isprintable() or "/" in filename or "\\" in filename or filename in (".", "..")):
        raise HTTPException(422, "Eine Mediendatei hat einen ungültigen Dateinamen.")
    if type(size) is not int or size < 1:
        raise HTTPException(422, "Die Dateigröße einer Mediendatei ist ungültig.")
    if size > (place_images.MAX_IMAGE if cover else journal_media.MAX_SIZE):
        raise HTTPException(413, "Titelbilder dürfen höchstens 12 MiB, Tagebuchdateien höchstens 100 MiB groß sein.")
    span = spans.pop(str(key))
    if span[1] - span[0] != 4 * ((size + 2) // 3):
        raise HTTPException(422, "Die Größe einer Mediendatei stimmt nicht mit dem Export überein.")
    return _Attachment(owner, cover, filename, metadata.get("mime_type"), size, span)


class _Media:
    def __init__(self, source, data, sections):
        self.source = source
        self.files = []
        journal = sections["journal_media_content"]
        covers = sections["place_image_content"]
        if not isinstance(data.get("journal_entries", []), list) or not isinstance(data.get("places", []), list):
            raise HTTPException(422, "Die Ortsliste oder das Reisetagebuch ist ungültig.")
        for entry in data.get("journal_entries", []):
            if not isinstance(entry, dict) or not isinstance(entry.get("media"), list):
                raise HTTPException(422, "Die Medienliste eines Tagebucheintrags ist ungültig.")
            for item in entry["media"]:
                self.files.append(_attachment(journal, entry.get("id"), item))
        for place in data.get("places", []):
            if not isinstance(place, dict):
                raise HTTPException(422, "Die Ortsliste ist ungültig.")
            if place.get("image") is not None:
                self.files.append(_attachment(covers, place.get("id"), place["image"], cover=True))
        if journal or covers:
            raise HTTPException(422, "Eine eingebettete Mediendatei ist keinem Ort oder Tagebucheintrag zugeordnet.")

    def restore(self, con, tid, place_ids, entry_ids):
        saved = set()
        for item in self.files:
            owner = (place_ids if item.cover else entry_ids).get(item.owner)
            if owner is None:
                raise HTTPException(422, "Der zugehörige Ort oder Tagebucheintrag fehlt.")
            with tempfile.TemporaryFile() as file:
                digest = item.decode(self.source, file)
                if item.cover:
                    con.execute("INSERT INTO place_images(place_id,filename,mime_type,size,content) "
                                "VALUES(?,?,?,?,zeroblob(?))", (owner, item.filename, item.mime, item.size, item.size))
                    with con.blobopen("place_images", "content", owner) as blob:
                        shutil.copyfileobj(file, blob, journal_media.CHUNK)
                else:
                    result = journal_media.save_upload(con, tid, owner, item.filename, file, item.size, digest)
                    if result["id"] in saved:
                        raise HTTPException(422, "Ein Tagebucheintrag enthält eine Mediendatei doppelt.")
                    saved.add(result["id"])


@contextmanager
def read_export(file):
    file.flush()
    if not file.seek(0, 2):
        raise HTTPException(422, "Die ausgewählte Datei ist leer.")
    with mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as source:
        data, sections = _metadata(source)
        yield data, _Media(source, data, sections)
