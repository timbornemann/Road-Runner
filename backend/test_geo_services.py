import os
import tempfile
import unittest
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException
from fastapi.testclient import TestClient

from . import geo_services
from .app import app


class MapServices(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {"RR_DATA_DIR": directory, "RR_MCP_ENABLED": "false"}))
        self.web = self.enterContext(TestClient(app))
        self.tid = self.web.post("/api/trips", json={"name": "Straßentest"}).json()["id"]
        self.path = f"/api/trips/{self.tid}"
        self.request_json = geo_services.request_json
        self.upstream = self.enterContext(patch.object(geo_services, "request_json"))

    def test_localized_search_and_bounded_area(self):
        self.upstream.return_value = {"features": [{"geometry": {"coordinates": [12.1, 50.25]},
            "properties": {"osm_type": "W", "osm_id": 88, "name": "Stadtpark", "osm_key": "leisure",
                           "osm_value": "park", "street": "Am Park", "city": "Jena"}}]}
        response = self.web.get("/api/geo/search", params={"q": "Stadtpark", "lat": 50.25, "lon": 12.1})
        self.assertEqual(response.json()["items"][0], {"title": "Stadtpark", "address": "Am Park, Jena",
            "lat": 50.25, "lon": 12.1, "category": "Park", "osm_type": "way", "osm_id": 88})
        self.assertIn("lang=de", self.upstream.call_args.args[1])
        bounds = {"west": 11, "east": 11.1, "south": 50, "north": 50.1}
        self.assertEqual(self.web.get("/api/geo/nearby", params={**bounds, "east": 30}).status_code, 422)
        self.assertEqual(self.web.get("/api/geo/nearby", params={**bounds, "category": "fremd"}).status_code, 422)
        self.assertEqual(self.upstream.call_count, 1)
        self.upstream.return_value = {"elements": [{"type": "relation", "id": 30, "center": {"lat": 50, "lon": 11},
                                                    "tags": {"leisure": "park", "name": "Park"}}]}
        self.assertEqual(self.web.get("/api/geo/nearby", params={**bounds, "category": "Park"}).json()["items"][0]["osm_id"], 30)
        query = parse_qs(self.upstream.call_args.args[2].decode())["data"][0]
        self.assertIn('nwr["leisure"="park"]', query)
        self.assertNotIn("tourism", query)

    def make_visit(self, title, coord):
        place = {"title": title}
        if coord is not None:
            place.update(lat=coord, lon=8)
        response = self.web.post(self.path + "/visits", json={"place": place})
        response.raise_for_status()
        return response.json()

    def test_public_nearby_outage_uses_only_visible_photon_results(self):
        def fallback(service, url, *args, **kwargs):
            if service == "OVERPASS":
                raise HTTPException(503, "Offline")
            params = parse_qs(urlsplit(url).query)
            self.assertEqual(params["include"], ["osm.leisure.park"])
            return {"features": [{"properties": {"osm_id": i, "osm_type": "W", "name": str(i)},
                                  "geometry": {"coordinates": [x, 50.1]}} for i, x in [(1, 11), (2, 15)]]}
        self.upstream.side_effect = fallback
        bounds = {"west": 10.9, "east": 11.1, "south": 50, "north": 50.2, "category": "Park"}
        result = self.web.get("/api/geo/nearby", params=bounds).json()
        self.assertEqual(result["source"], "photon")
        self.assertEqual([p["osm_id"] for p in result["items"]], [1])
        self.upstream.reset_mock()
        with patch.dict(os.environ, {"RR_OVERPASS_URL": "http://private.example/api/interpreter"}):
            self.assertEqual(self.web.get("/api/geo/nearby", params=bounds).status_code, 503)
        self.upstream.assert_called_once()

    def road(self, visits, calculate):
        return self.web.post(self.path + "/road-route", json={"visit_ids": [v["id"] for v in visits],
                                                               "calculate": calculate})

    @staticmethod
    def fake_osrm(_service, url):
        coords = [list(map(float, c.split(","))) for c in urlsplit(url).path.split("/")[-1].split(";")]
        if any(pt[1] == 47 for pt in coords):
            return {"code": "NoSegment"}
        return {"code": "Ok", "routes": [{"legs": [{"distance": 1200, "duration": 90,
                "steps": [{"geometry": {"coordinates": [a, b]}}]} for a, b in zip(coords, coords[1:])]}]}

    def test_road_geometry_partial_cache_filter_and_coordinate_change(self):
        visits = [self.make_visit(str(i), lat) for i, lat in enumerate([50, 51, 52, 47, None, 54])]
        self.upstream.side_effect = self.fake_osrm
        initial = self.road(visits, False).json()
        self.assertEqual(initial["legs"][0]["status"], "not_calculated")
        self.upstream.assert_not_called()
        result = self.road(visits, True).json()
        self.assertFalse(result["complete"])
        self.assertEqual(result["distance_m"], 2400)
        self.assertEqual(result["duration_s"], 180)
        self.assertEqual(result["legs"][0]["geometry"], [[50, 8], [51, 8]])
        self.assertEqual([leg["status"] for leg in result["legs"]],
                         ["ok", "ok", "unavailable", "missing_coordinates", "missing_coordinates"])
        self.upstream.reset_mock()
        self.upstream.side_effect = HTTPException(503, "Offline")
        cached = self.road(visits[:3], True).json()
        self.assertTrue(cached["complete"])
        self.upstream.assert_not_called()
        self.assertFalse(self.road(list(reversed(visits[:3])), False).json()["complete"])
        self.web.patch(self.path + "/places/" + str(visits[0]["place_id"]), json={"lon": 8.5}).raise_for_status()
        self.assertEqual([l["status"] for l in self.road(visits[:3], True).json()["legs"]], ["unavailable", "ok"])
        self.upstream.assert_called_once()
        foreign = self.web.post("/api/trips", json={"name": "Andere Reise"}).json()["id"]
        self.assertEqual(self.web.post(f"/api/trips/{foreign}/road-route",
                                       json={"visit_ids": [visits[0]["id"]]}).status_code, 404)

    def test_two_visits_at_same_place_do_not_require_routing(self):
        first = self.make_visit("Campingplatz", 50)
        second = self.web.post(self.path + "/visits", json={"place_id": first["place_id"]}).json()
        result = self.road([first, second], True).json()
        self.assertEqual((result["complete"], result["distance_m"], result["duration_s"]), (True, 0, 0))
        self.upstream.assert_not_called()

    def test_hamburg_to_nordkap_across_stages_and_active_variants(self):
        def create(path, **body):
            response = self.web.post(self.path + path, json=body)
            response.raise_for_status()
            return response.json()

        self.upstream.side_effect = self.fake_osrm
        start = create("/visits", place={"title": "Hamburg", "lat": 53.5526, "lon": 9.9923})
        end = create("/visits", place={"title": "Nordkap", "lat": 71.169, "lon": 25.7835})
        original = self.road([start, end], True).json()
        self.assertTrue(original["complete"])
        self.assertEqual(original["legs"][0]["geometry"], [[53.5526, 9.9923], [71.169, 25.7835]])
        route_path = urlsplit(self.upstream.call_args.args[1]).path

        south = create("/stages", name="Norddeutschland")["id"]
        north = create("/stages", name="Nordnorwegen")["id"]
        variants = f"/stages/{north}/variants"
        cape = create(variants, name="Nordkap")["id"]
        coast = create(variants, name="Küste")["id"]
        self.web.patch(f'{self.path}/visits/{start["id"]}', json={"stage_id": south}).raise_for_status()
        self.web.patch(f'{self.path}/visits/{end["id"]}', json={"stage_id": north, "variant_id": cape}).raise_for_status()
        other = create("/visits", place={"title": "Hammerfest", "lat": 70.663, "lon": 23.683},
                       stage_id=north, variant_id=coast)

        def active_visits():
            trip = self.web.get(self.path).json()
            active = {stage["id"]: stage["active_variant_id"] for stage in trip["stages"]}
            return [visit for visit in trip["visits"]
                    if visit["variant_id"] is None or visit["variant_id"] == active[visit["stage_id"]]]

        # A stage change alone must not invalidate an identical, directed road segment.
        self.assertEqual(self.road(active_visits(), False).json(), original)
        self.upstream.assert_called_once()
        # Also compare a fresh calculation without a cached segment.
        with patch.dict(os.environ, {"RR_OSRM_URL": "https://example.test/routed-car"}):
            self.assertEqual(self.road(active_visits(), True).json(), original)
            self.assertEqual(urlsplit(self.upstream.call_args.args[1]).path.split("/route/v1/")[-1],
                             route_path.split("/route/v1/")[-1])

        self.web.put(self.path + f"{variants}/{coast}/activate").raise_for_status()
        changed = self.road(active_visits(), True).json()
        self.assertEqual([(leg["from_id"], leg["to_id"]) for leg in changed["legs"]], [(start["id"], other["id"])])
        self.web.put(self.path + f"{variants}/{cape}/activate").raise_for_status()
        self.assertEqual(self.road(active_visits(), False).json(), original)

    def test_routing_errors_are_distinct_and_not_cached(self):
        visits = [self.make_visit("Start", 53), self.make_visit("Ziel", 71)]
        for code, hint in [("NoSegment", "300 m"), ("NoRoute", "Autoverbindung"), ("TooBig", "Zwischenstopp")]:
            self.upstream.return_value = {"code": code}
            result = self.road(visits, True).json()
            self.assertFalse(result["complete"])
            self.assertEqual(result["legs"][0]["status"], "unavailable")
            self.assertIn(hint, result["legs"][0]["message"])
        self.upstream.side_effect = HTTPException(503, "Zeitüberschreitung")
        self.assertEqual(self.road(visits, True).json()["legs"][0]["message"], "Zeitüberschreitung")
        self.assertEqual(self.road(visits, False).json()["legs"][0]["status"], "not_calculated")

    def test_osrm_http_no_segment_and_timeout_reach_route_summary(self):
        visits = [self.make_visit("Start", 53), self.make_visit("Plateau", 71)]
        self.upstream.side_effect = self.request_json
        no_road = HTTPError("https://example.test/route", 400, "Bad request", {}, BytesIO(
            b'{"code":"NoSegment","message":"Could not find a matching segment for coordinate 1"}'))
        for error, hint in [(no_road, "300 m"), (TimeoutError(), "nicht rechtzeitig")]:
            with patch.dict(geo_services._last_request, clear=True), patch.object(geo_services, "urlopen", side_effect=error):
                result = self.road(visits, True).json()
            self.assertFalse(result["complete"])
            self.assertIn(hint, result["legs"][0]["message"])
            self.assertEqual(result["legs"][0].get("unreachable"), "to" if error is no_road else None)

    def test_large_road_response_is_split_at_shared_visit(self):
        visits = [self.make_visit(str(lat), lat) for lat in [53, 62, 71]]
        with patch.dict(geo_services._last_request, clear=True), patch.object(geo_services, "urlopen") as opener:
            opener.return_value.__enter__.return_value.read.return_value = b"x" * 8_000_001
            oversized = self.request_json("OSRM", "https://example.test/route")
        self.assertEqual(oversized, {"code": "TooBig"})

        def split(service, url):
            return oversized if urlsplit(url).path.count(";") > 1 else self.fake_osrm(service, url)

        self.upstream.side_effect = split
        result = self.road(visits, True).json()
        self.assertEqual(self.upstream.call_count, 3)
        self.assertTrue(result["complete"])
        self.assertEqual([leg["geometry"] for leg in result["legs"]], [[[53, 8], [62, 8]], [[62, 8], [71, 8]]])
