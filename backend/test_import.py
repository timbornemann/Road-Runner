"""Round-trip real exports into an occupied, disposable Road-Runner database."""

import json
import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from .app import app
from .test_journal import PNG


class TripImportAPI(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {"RR_DATA_DIR": directory}))
        self.client = self.enterContext(TestClient(app))
        self.trip = self.client.post("/api/trips", json={
            "name": "Küstentour", "region": "Nordland", "budget": 999.31, "start_date": "2027-07-12",
            "description": "## Planung\r\n\r\n- [x] Fähre  \r\n",
        }).json()
        self.path = f"/api/trips/{self.trip['id']}"

    def post(self, path, **body):
        result = self.client.post(self.path + path, json=body)
        result.raise_for_status()
        return result.json()

    def upload(self, content, **params):
        return self.client.post("/api/trips/import", content=content, params=params,
                                headers={"Content-Type": "application/json"})

    def copy(self, path=None, **params):
        source = self.client.get((path or self.path) + "/export")
        source.raise_for_status()
        result = self.upload(source.content, **params)
        self.assertEqual(result.status_code, 201, result.text)
        trip = result.json()
        self.assertNotEqual(trip["id"], source.json()["trip"]["id"])
        self.assertFalse(trip["is_demo"])
        path = f"/api/trips/{trip['id']}"
        data = self.client.get(path).json()
        self.assertEqual(data["trip"], trip)
        return path, data

    def test_shared_itinerary_rebuilds_local_ids_for_visits_notebook_diary_and_media(self):
        stage = self.post("/stages", name="Nord", notes="**Mit Fähre**")
        variants = f"/stages/{stage['id']}/variants"
        inland = self.post(variants, name="Inland")
        coast = self.post(variants, name="Küste", notes="Mit Übernachtung")
        self.client.put(self.path + variants + f"/{coast['id']}/activate").raise_for_status()
        fields = {"title": "Hafen", "category": "Schlafplatz", "lat": 68.2, "lon": 14.1,
                  "icon_type": "emoji", "icon": "⛺", "tags": ["Meer"], "osm_type": "way", "osm_id": 45,
                  "links": [{"label": "Karte", "url": "https://example.org/hafen"}]}
        place = self.client.post(self.path + "/places/with-image", data={"payload": json.dumps(fields)},
                                 files={"file": ("Küste.png", PNG, "image/png")}).json()
        pid = place["id"]
        self.post("/visits", place_id=pid, stage_id=stage["id"], variant_id=inland["id"], kind="stop")
        self.post("/visits", place_id=pid, stage_id=stage["id"], variant_id=coast["id"], position=0,
                  date="2027-07-12", end_date="2027-07-13", time="17:30", done=True)
        other = self.post("/places", title="Aussicht")
        self.client.put(self.path + f"/favorites/{pid}").raise_for_status()
        entry = self.post("/journal", date="2027-07-12", text="Windstill.", stop_ids=[other["id"], pid])
        # Cover multiple base64 streaming blocks and a partial final block.
        video = b"\x00\x00\x00\x18ftypisom\x00\x00\x00\x00isommp42" + b"video" * 90001
        url = self.path + f"/journal/{entry['id']}/media"
        for filename, body in [("Strand.png", PNG), ("Überfahrt.mp4", video)]:
            self.client.post(url, params={"filename": filename}, content=body).raise_for_status()

        root = self.post("/notebook/topics", title="Anreise")
        topic = self.post("/notebook/topics", title="Tickets", parent_id=root["id"])
        note = self.post("/notebook/notes", topic_id=topic["id"], title="Plan", body="- [ ] **Buchen**\n")
        area = self.post("/notebook/areas", name="Bucht", stop_ids=[pid, other["id"]])
        ride = self.post("/mobility", title="Fähre", kind="ferry", stop_id=pid, estimated_cost=80)
        purchase = self.post("/purchases", title="Jacke")
        targets = {"stop": pid, "stage": stage["id"], "variant": coast["id"], "area": area["id"],
                   "journal": entry["id"], "topic": root["id"], "purchase": purchase["id"],
                   "mobility": ride["id"], "expense": ride["expense_id"]}
        for kind, item_id in targets.items():
            self.post("/notebook/links", source_type="note", source_id=note["id"], target_type=kind, target_id=item_id)
        before = self.client.get(self.path).json()
        path, data = self.copy(name="Meine Kopie")
        self.assertEqual(data["trip"], {**self.trip, "name": "Meine Kopie", "id": data["trip"]["id"]})
        self.assertEqual(self.client.get(self.path).json(), before)
        self.assertTrue({s["id"] for s in before["stops"]}.isdisjoint(s["id"] for s in data["stops"]))
        self.assertEqual(len(data["places"]), 2)
        harbor, view = [next(p for p in data["places"] if p["title"] == name) for name in ("Hafen", "Aussicht")]
        self.assertEqual({k: harbor[k] for k in fields}, fields)
        self.assertEqual(data["favorite_stop_ids"], [harbor["id"]])
        section, = data["stages"]
        land, sea = section["variants"]
        self.assertEqual((land["name"], sea["name"], section["active_variant_id"]), ("Inland", "Küste", sea["id"]))
        self.assertEqual([v["variant_id"] for v in data["visits"]], [sea["id"], land["id"]])
        for index, visit in enumerate(data["visits"]):
            self.assertEqual((visit["position"], visit["place_id"], visit["stage_id"]), (index, harbor["id"], section["id"]))
            for key in ("date", "end_date", "time", "kind", "done"):
                self.assertEqual(visit[key], before["visits"][index][key])

        diary, = data["journal_entries"]
        self.assertEqual(diary["stop_ids"], [view["id"], harbor["id"]])
        self.assertEqual([m["filename"] for m in diary["media"]], ["Strand.png", "Überfahrt.mp4"])
        book = data["notebook"]
        parent, child = book["topics"]
        copied_note, = book["notes"]
        copied_area, = book["areas"]
        self.assertEqual((child["parent_id"], copied_note["topic_id"]), (parent["id"], child["id"]))
        self.assertEqual(copied_note["body"], note["body"])
        self.assertEqual(copied_area["stop_ids"], [harbor["id"], view["id"]])
        self.assertEqual(data["mobility"][0]["stop_id"], harbor["id"])
        self.assertTrue(all(link["source_type"] == "note" and link["source_id"] == copied_note["id"]
                            for link in book["links"]))
        self.assertEqual({link["target_type"]: link["target_id"] for link in book["links"]}, {
            "stop": harbor["id"], "stage": section["id"], "variant": sea["id"], "area": copied_area["id"],
            "journal": diary["id"], "topic": parent["id"], "purchase": data["purchases"][0]["id"],
            "mobility": data["mobility"][0]["id"], "expense": data["expenses"][0]["id"],
        })
        self.client.delete(self.path).raise_for_status()
        with TestClient(app) as restarted:
            self.assertEqual(restarted.get(path).json(), data)
            self.assertEqual(restarted.get(harbor["image"]["url"]).content, PNG)
            self.assertEqual([restarted.get(m["url"]).content for m in diary["media"]], [PNG, video])
            exported = restarted.get(path + "/export").json()
            self.assertEqual(set(exported["journal_media_content"]), {str(m["id"]) for m in diary["media"]})
            self.assertEqual(set(exported["place_image_content"]), {str(harbor["id"])})

    def test_cost_links_and_receipt_snapshots_are_not_charged_or_stocked_twice(self):
        links = [{"label": "A", "url": "https://shop.example/gas?x=2#top"},
                 {"label": "B", "url": "https://shop.example/mini"}]
        self.post("/purchases", title="Kocher", estimated_cost=45.01, links=links)
        self.post("/mobility", title="Fähre", kind="ferry", estimated_cost=850, paid=True,
                  currency="NOK", exchange_rate=0.0845, date="2027-07-15")
        self.post("/expenses", title="Eintritt", amount=8.99, category="Freizeit")
        milk = self.post("/shopping", name="Milch", unit="l", quantity=2)
        rice = self.post("/shopping", name="Reis", unit="kg", quantity=1)
        self.post("/shopping/checkout", request_id="bon", amount=7.5, currency="CHF", exchange_rate=1.05,
                  items=[{"id": milk["id"], "quantity": 0.75}, {"id": rice["id"], "quantity": 1}])
        before = self.client.get(self.path).json()
        path, data = self.copy()
        self.assertEqual(data["trip"]["name"], self.trip["name"])
        self.assertEqual(data["purchases"][0]["links"], links)
        self.assertEqual(len(data["expenses"]), 4)
        ledger = {e["source_type"]: e for e in data["expenses"]}
        self.assertEqual(ledger[None]["amount"], 8.99)
        self.assertEqual(ledger["purchases"]["status"], "planned")
        ferry = ledger["mobility"]
        self.assertEqual((ferry["currency"], ferry["exchange_rate"], ferry["base_amount"]), ("NOK", 0.0845, 71.83))
        for group in ("purchases", "mobility"):
            item, = data[group]
            self.assertEqual((item["expense_id"], ledger[group]["source_id"]), (ledger[group]["id"], item["id"]))
        receipt = ledger["shopping"]
        self.assertEqual(receipt["base_amount"], 7.88)
        self.assertEqual({r["name"]: r["quantity"] for r in data["pantry"]}, {"Milch": 0.75, "Reis": 1})
        self.assertEqual({r["name"]: r["quantity"] for r in data["shopping"]}, {"Milch": 1.25, "Reis": 0})
        self.assertEqual({r["name"]: r["id"] for r in receipt["items"]}, {r["name"]: r["id"] for r in data["shopping"]})
        self.assertTrue(all(r["expense_id"] == receipt["id"] for r in data["shopping"]))
        self.client.patch(path + f"/expenses/{ferry['id']}", json={"amount": 740}).raise_for_status()
        self.assertEqual(self.client.get(path).json()["mobility"][0]["estimated_cost"], 740)
        self.assertEqual(self.client.get(self.path).json(), before)

    def test_repeated_imports_and_a_deleted_shopping_line_leave_independent_receipts(self):
        item = self.post("/shopping", name="Brot", quantity=2)
        self.post("/shopping/checkout", request_id="bon", amount=4, items=[{"id": item["id"], "quantity": 2}])
        self.client.delete(self.path + f"/shopping/{item['id']}").raise_for_status()
        first, _ = self.copy()
        second, data = self.copy()
        self.assertNotEqual(first, second)
        self.client.delete(first).raise_for_status()
        self.assertEqual(self.client.get(second).json(), data)
        self.assertEqual(data["shopping"], [])
        line, = data["expenses"][0]["items"]
        self.assertEqual((line["name"], line["quantity"], line["unit"]), ("Brot", 2, "Stk."))

    def test_importing_a_pre_product_links_demo_file_creates_a_regular_trip(self):
        demo = next(t for t in self.client.get("/api/trips").json() if t["is_demo"])
        archive = self.client.get(f"/api/trips/{demo['id']}/export").json()
        for item in archive["purchases"]:
            item.pop("links")
        # A JSON editor may change whitespace, key order and the encoding of umlauts.
        result = self.upload(json.dumps(archive, sort_keys=True, indent=2).encode())
        self.assertEqual(result.status_code, 201, result.text)
        trip = result.json()
        self.assertFalse(trip["is_demo"])
        data = self.client.get(f"/api/trips/{trip['id']}").json()
        for group in ("stages", "places", "visits", "journal_entries", "purchases", "expenses"):
            self.assertEqual(len(data[group]), len(archive[group]))
        self.assertTrue(all(item["links"] == [] for item in data["purchases"]))
        self.assertEqual([stop["title"] for stop in data["stops"]], [stop["title"] for stop in archive["stops"]])

    def test_pre_atlas_exports_keep_distinct_same_named_places(self):
        planned = self.post("/stops", title="Bucht", kind="sleep", date="2027-07-12", notes="Nordseite")
        self.post("/stops", title="Bucht", saved=True, notes="Südseite")
        self.post("/journal", date="2027-07-12", text="Abend", stop_ids=[planned["id"]])
        self.post("/notebook/topics", title="Schlafplätze")
        source = self.client.get(self.path + "/export").content
        for version in (2, 3, 4):
            with self.subTest(version=version):
                archive = json.loads(source)
                archive["schema_version"] = version
                for key in ("places", "visits", "place_image_content"):
                    archive.pop(key)
                for stop in archive["stops"]:
                    stop.pop("place_id")
                    if version == 2:
                        stop.pop("stage_id")
                        stop.pop("variant_id")
                if version < 4:
                    archive.pop("notebook")
                if version < 3:
                    for key in ("stages", "journal_entries", "journal_media_content", "favorite_stop_ids", "favorite_copies"):
                        archive.pop(key)
                result = self.upload(json.dumps(archive).encode())
                self.assertEqual(result.status_code, 201, result.text)
                restored = self.client.get(f"/api/trips/{result.json()['id']}").json()
                places = {p["description"]: p for p in restored["places"]}
                self.assertEqual(set(places), {"Nordseite", "Südseite"})
                visit, = restored["visits"]
                self.assertEqual((visit["place_id"], visit["kind"]), (places["Nordseite"]["id"], "sleep"))
                self.assertEqual(len(restored["notebook"]["topics"]), int(version >= 4))
                if version >= 3:
                    self.assertEqual(restored["journal_entries"][0]["stop_ids"], [visit["place_id"]])

    def test_import_never_reconnects_a_copied_favorite_to_another_local_trip(self):
        place = self.post("/places", title="Bucht")
        self.client.put(self.path + f"/favorites/{place['id']}").raise_for_status()
        tid = self.client.post("/api/trips", json={"name": "Nächste Reise"}).json()["id"]
        path = f"/api/trips/{tid}"
        self.client.post(path + f"/favorites/{place['id']}/copy").raise_for_status()
        self.assertTrue(self.client.get(path + "/export").json()["favorite_copies"])
        imported, data = self.copy(path)
        self.assertEqual(data["places"][0]["title"], "Bucht")
        self.assertEqual(self.client.get(imported + "/export").json()["favorite_copies"], [])

    def test_import_checks_the_upload_limit_before_and_during_streaming(self):
        source = self.client.get(self.path + "/export").content
        before = self.client.get("/api/trips").json()
        with patch("backend.trip_import.MAX_BYTES", len(source) - 1):
            self.assertEqual(self.upload(source).status_code, 413)
            self.assertEqual(self.upload(iter([source[:32], source[32:]])).status_code, 413)
        with patch("backend.import_media.MAX_METADATA", 128):
            self.assertEqual(self.upload(source).status_code, 413)
        self.assertEqual(self.client.get("/api/trips").json(), before)

    def test_notebook_resolves_moved_topics_and_rejects_cycles(self):
        first = self.post("/notebook/topics", title="Küste")
        child = self.post("/notebook/topics", title="Anfahrt", parent_id=first["id"])
        parent = self.post("/notebook/topics", title="Norwegen")
        self.client.patch(self.path + "/notebook/topics/" + str(first["id"]),
                          json={"parent_id": parent["id"]}).raise_for_status()
        note = self.post("/notebook/notes", topic_id=child["id"], title="Pass")
        self.client.patch(self.path + "/notebook/notes/" + str(note["id"]),
                          json={"revision": 1, "body": "Ticket"}).raise_for_status()
        _, copied = self.copy()
        book = copied["notebook"]
        topics = {t["title"]: t for t in book["topics"]}
        self.assertEqual(topics["Küste"]["parent_id"], topics["Norwegen"]["id"])
        self.assertEqual(topics["Anfahrt"]["parent_id"], topics["Küste"]["id"])
        self.assertEqual(book["notes"][0]["topic_id"], topics["Anfahrt"]["id"])
        self.assertEqual(book["notes"][0]["revision"], 2)

        before = self.client.get("/api/trips").json()
        source = self.client.get(self.path + "/export").json()
        root = next(t for t in source["notebook"]["topics"] if t["id"] == parent["id"])
        root["parent_id"] = child["id"]
        self.assertEqual(self.upload(json.dumps(source).encode()).status_code, 422)
        self.assertEqual(self.client.get("/api/trips").json(), before)

    def test_invalid_files_and_broken_references_never_leave_a_partial_trip(self):
        stop = self.post("/visits", place={"title": "See"})
        self.post("/purchases", title="Zelt", estimated_cost=149)
        self.client.post(self.path + "/journal/with-media", params={"filename": "See.png", "date": "2027-07-12"},
                         content=PNG).raise_for_status()
        trips = self.client.get("/api/trips").json()
        before = self.client.get(self.path).json()
        foreign = self.client.get(f"/api/trips/{trips[0]['id']}").json()["places"][0]["id"]
        source = self.client.get(self.path + "/export").content
        for problem, corrupt in [
            ("future schema", lambda d: d.update(schema_version=999)),
            ("duplicate IDs", lambda d: d["stops"].append(d["stops"][0])),
            ("foreign place", lambda d: d["journal_entries"][0].update(stop_ids=[foreign])),
            ("wrong collection", lambda d: d["expenses"][0].update(source_id=stop["id"])),
            ("invalid amount", lambda d: d["expenses"][0].update(base_amount=99)),
            ("missing media", lambda d: d["journal_media_content"].clear()),
            ("mislabeled photo", lambda d: d["journal_entries"][0]["media"][0].update(mime_type="image/jpeg")),
            ("broken base64", lambda d: d["journal_media_content"].update(
                {str(d["journal_entries"][0]["media"][0]["id"]): "%%%"})),
        ]:
            with self.subTest(problem=problem):
                data = json.loads(source)
                corrupt(data)
                response = self.upload(json.dumps(data).encode())
                self.assertIn(response.status_code, (400, 409, 415, 422), response.text)
                self.assertTrue(response.json()["detail"])
                self.assertEqual(self.client.get("/api/trips").json(), trips)
                self.assertEqual(self.client.get(self.path).json(), before)
        duplicate_key = b'{"schema_version":5,' + source[1:]
        for invalid in [b"", b"[]", b"{}", source[:-1], duplicate_key]:
            self.assertIn(self.upload(invalid).status_code, (400, 415, 422))
        self.assertEqual(self.client.get("/api/trips").json(), trips)
