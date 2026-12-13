"""Validate Road-Runner's public snapshots before allocating any local IDs."""

import datetime as dt
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import Field, StrictBool, ValidationError

from . import journal, models, notebook, places, stages, store

EXPORT_SCHEMA_VERSION = 5
Id = Annotated[int, Field(strict=True, gt=0, le=2**63 - 1)]
Position = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]


def require(condition, message="Die Exportdatei enthält eine ungültige Verknüpfung."):
    if not condition:
        raise HTTPException(422, message)


class Trip(models.Trip):
    id: Id
    is_demo: StrictBool


class Row(models.Form):
    id: Id
    trip_id: Id


class Stop(models.Stop, Row):
    stage_id: Id | None = None
    variant_id: Id | None = None
    place_id: Id
    position: Position
    saved: StrictBool


class Place(places.Place, Row):
    image: dict | None


class Variant(stages.Description):
    id: Id
    stage_id: Id


class Stage(stages.Description, Row):
    position: Position
    active_variant_id: Id | None
    variants: list[Variant]


class Purchase(models.Purchase, Row):
    expense_id: Id | None


class Ride(models.Mobility, Row):
    stop_id: Id | None
    expense_id: Id | None


class Shopping(models.Shopping, Row):
    expense_id: Id | None
    manual: StrictBool


class Pantry(models.Pantry, Row):
    pass


class ReceiptLine(models.Form):
    id: Id
    name: models.Name
    unit: models.Short
    quantity: models.PositiveQuantity


class Expense(models.Expense, Row):
    date: dt.date
    source_type: Literal["shopping", "mobility", "purchases"] | None
    source_id: Id | None
    base_amount: models.Money
    items: list[ReceiptLine]


class Entry(journal.JournalEntry, Row):
    stop_ids: list[Id]
    media: list[dict]


class FavoriteCopy(models.Form):
    stop_id: Id
    source_stop_id: Id
    source_trip_id: Id


class Topic(notebook.TopicCreate, Row):
    position: Position
    parent_id: Id | None


class Note(notebook.NoteCreate, Row):
    position: Position
    revision: Id
    topic_id: Id


class Area(notebook.AreaCreate, Row):
    stop_ids: list[Id]


class Link(notebook.LinkCreate, Row):
    source_id: Id
    target_id: Id


class Notebook(models.Form):
    topics: list[Topic]
    notes: list[Note]
    areas: list[Area]
    links: list[Link]


class Snapshot(models.Form):
    schema_version: int
    exported_at: dt.datetime
    trip: Trip
    stops: list[Stop]
    purchases: list[Purchase]
    mobility: list[Ride]
    shopping: list[Shopping]
    pantry: list[Pantry]
    expenses: list[Expense]
    stages: list[Stage]
    favorite_stop_ids: list[Id]
    favorite_copies: list[FavoriteCopy]
    journal_entries: list[Entry]
    notebook: Notebook
    places: list[Place]
    visits: list[dict]

    def validate_references(self):
        # Numeric IDs are only meaningful inside the exporting trip and their own table.
        groups = [getattr(self, name) for name in store.COLLECTIONS]
        records = [row for group in groups for row in group]
        book = self.notebook
        for rows in (records, self.places, self.stages, self.journal_entries,
                     book.topics, book.notes, book.areas, book.links):
            require(all(r.trip_id == self.trip.id for r in rows), "Ein Eintrag gehört zu einer anderen Reise.")
            require(len({r.id for r in rows}) == len(rows), "Eine ID kommt in der Exportdatei mehrfach vor.")

        variants = set()
        for stage in self.stages:
            children = {v.id for v in stage.variants}
            require(len(children) == len(stage.variants) and not variants.intersection(children))
            require(all(v.stage_id == stage.id for v in stage.variants))
            require(stage.active_variant_id in children if children else stage.active_variant_id is None)
            variants.update(children)
        self.validate_places()
        inventory = {store.inventory_key(item.model_dump()) for item in self.pantry}
        require(len(inventory) == len(self.pantry), "Ein Artikel kommt im Vorrat mit derselben Einheit mehrfach vor.")
        self.validate_expenses({r.id for r in records})

    def validate_places(self):
        anchors = {p.id: p for p in self.places}
        require(anchors.keys() == {s.id for s in self.stops if s.id == s.place_id},
                "Die Ortsliste passt nicht zu den Stopps der Reise.")
        for stop in self.stops:
            place = anchors.get(stop.place_id)
            require(place is not None, "Zu einem Stopp fehlt der zugehörige Ort.")
            require(all(getattr(stop, key) == getattr(place, 'description' if key == 'notes' else key)
                        for key in places.SHARED), "Ein Stopp und sein Ort enthalten widersprüchliche Angaben.")
        # Visits are a projection of stops, not additional records to insert.
        expected = [places.visit(s.model_dump(mode="json")) for s in self.stops if not s.saved]
        require(self.visits == expected, "Die Besuche passen nicht zur exportierten Routenfolge.")
        require(all(c.stop_id in anchors and c.source_trip_id != self.trip.id for c in self.favorite_copies))

    def validate_expenses(self, record_ids):
        messages = "Die Buchungen und ihre Verknüpfungen stimmen nicht überein."
        expenses = {e.id: e for e in self.expenses}
        other_records = record_ids - {s.id for s in self.shopping}
        sources = set()
        for group in store.COSTED:
            for item in getattr(self, group):
                if not item.estimated_cost:
                    require(item.expense_id is None and not item.paid, messages)
                    continue
                expense = expenses.get(item.expense_id)
                require(expense is not None and (expense.source_type, expense.source_id) == (group, item.id), messages)
                require((expense.amount, expense.currency, expense.exchange_rate, expense.status == "paid") ==
                        (item.estimated_cost, item.currency, item.exchange_rate, item.paid), messages)
                sources.add(expense.id)
        receipts = {}
        for expense in self.expenses:
            if expense.currency == self.trip.currency:
                require(expense.exchange_rate == 1, "Der Wechselkurs der Basiswährung muss 1 sein.")
            require(store.cents(expense.base_amount) == store.cents(expense.amount * expense.exchange_rate),
                    "Der Gegenwert einer Ausgabe stimmt nicht mit dem Wechselkurs überein.")
            if expense.source_type in store.COSTED:
                require(expense.id in sources and not expense.items, messages)
            elif expense.source_type == "shopping":
                require(expense.source_id is None and expense.status == "paid" and expense.items, messages)
                ids = {line.id for line in expense.items}
                # Deleted shopping lines survive only as historical snapshots in the receipt.
                require(len(ids) == len(expense.items) and ids.isdisjoint(other_records), messages)
                receipts[expense.id] = ids
            else:
                require(expense.source_id is None and not expense.items, messages)
        for item in self.shopping:
            if item.expense_id is not None:
                require(item.id in receipts.get(item.expense_id, ()), messages)


def load(data):
    require(isinstance(data, dict), "Bitte wähle eine Road-Runner-Exportdatei aus.")
    version = data.get("schema_version")
    require(type(version) is int and 2 <= version <= EXPORT_SCHEMA_VERSION,
            "Unbekanntes Exportformat. Unterstützt werden Road-Runner-Exporte der Versionen 2 bis 5.")
    # Upgrade as a copy. The media reader keeps the original metadata for restoring attachments.
    fields = dict(data)
    for since, names in ((3, ("journal_entries", "stages", "favorite_stop_ids", "favorite_copies")),
                         (4, ("notebook",)), (5, ("places", "visits"))):
        require(all((key in data) == (version >= since) for key in names),
                "Die Exportdatei ist unvollständig oder passt nicht zur angegebenen Formatversion.")
    if version < 3:
        fields.update(stages=[], journal_entries=[], favorite_stop_ids=[], favorite_copies=[])
    if version < 4:
        fields["notebook"] = dict(topics=[], notes=[], areas=[], links=[])
    if version < 5:
        # Before the atlas every stop was a separate place. Use the same defaults as the DB migration.
        require(isinstance(data.get("stops"), list), "In der Datei fehlt die Routenliste.")
        fields.update(stops=[], places=[], visits=[])
        for row in data["stops"]:
            require(isinstance(row, dict) and isinstance(row.get("kind"), str) and row["kind"] in places.OLD_CATEGORY)
            stop = {**row, "place_id": row.get("id")}
            if version == 2:
                stop.update(stage_id=None, variant_id=None)
            require(all(key in stop for key in ("id", "trip_id", *places.SCHEDULE, *places.SHARED)))
            fields["stops"].append(stop)
            if not stop.get("saved"):
                fields["visits"].append(places.visit(stop))
            fields["places"].append({
                **{k: row[k] for k in ("id", "trip_id", *places.SHARED) if k != "notes"},
                "description": row["notes"], "category": places.OLD_CATEGORY[row["kind"]],
                "icon": places.OLD_ICON[row["kind"]], "image": None,
            })
    try:
        snapshot = Snapshot.model_validate(fields)
    except ValidationError as exc:
        error = exc.errors(include_input=False, include_url=False)[0]
        message = models.validation_message([error])
        raise HTTPException(422, f"Unvollständige oder ungültige Exportdatei. {message}") from exc
    snapshot.validate_references()
    return snapshot
