import json
import unittest
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient

from . import geo_services as geo
from .app import app


def articles(*pages):
    return BytesIO(json.dumps({"query": {"pages": pages}}).encode())


def article(title, distance, filename=None):
    return {"title": title, "coordinates": [{"dist": distance}], "extract": "Ein kurzer Auszug.", "pageimage": filename}


def image(name, url="https://thumb.wikimedia.org/wikipedia/commons/thumb/a/Beispiel.jpg", **overrides):
    metadata = {"Artist": '<a href="example">Alex &amp; Kim</a>', "LicenseShortName": "CC BY-SA 4.0",
                "LicenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/", **overrides}
    return {"title": "File:" + name, "imageinfo": [{"thumburl": url,
            "extmetadata": {key: {"value": value} for key, value in metadata.items()}}]}


class PlaceInfo(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.enterContext(patch.dict(geo._last_request, clear=True))
        self.enterContext(patch.dict(geo._wiki_retry_after, clear=True))
        for service in ("WIKIPEDIA", "COMMONS"):
            self.enterContext(patch.dict(geo._cache[service], clear=True))
        self.enterContext(patch.object(geo.time, "sleep"))
        self.opener = self.enterContext(patch.object(geo, "urlopen"))
        self.path = "/api/geo/info?lat=71.169012&lon=25.783516"

    def test_local_title_ranking_batch_attribution_and_reuse(self):
        self.opener.side_effect = [
            articles(article("Bucht", 70, "Am_Ufer.jpg"), article("Hafen", 38), article("Dorf", 87),
                     article("Nordkap", 390.7, "Kap.jpg")),
            articles(image("Am Ufer.jpg"), image("Kap.jpg", Attribution="<b>Kim</b>")),
        ]
        result = self.client.get(self.path + "&title=Nordkap").json()["items"]
        self.assertEqual([(a["title"], a["distance_m"]) for a in result], [("Nordkap", 391), ("Hafen", 38), ("Bucht", 70)])
        self.assertEqual(result[0]["url"], "https://de.wikipedia.org/wiki/Nordkap")
        self.assertEqual(result[0]["image"]["author"], "Kim")
        self.assertIsNone(result[1]["image"])
        credit = result[2]["image"]
        self.assertEqual(credit["author"], "Alex & Kim")
        self.assertEqual(credit["source"], "https://commons.wikimedia.org/wiki/File:Am_Ufer.jpg")
        self.assertEqual(credit["license_url"], "https://creativecommons.org/licenses/by-sa/4.0/")
        self.client.get(self.path + "&title=Nordkap").raise_for_status()
        self.assertEqual(self.opener.call_count, 2)
        articles_url, images_url = [call.args[0].full_url for call in self.opener.call_args_list]
        self.assertNotIn("Nordkap", articles_url + images_url)
        self.assertEqual(parse_qs(urlsplit(articles_url).query)["ggscoord"], ["71.1690|25.7835"])
        self.assertEqual(parse_qs(urlsplit(images_url).query)["titles"], ["File:Am Ufer.jpg|File:Kap.jpg"])

    def test_no_image_for_untrusted_urls_or_unclear_permits(self):
        self.opener.side_effect = [
            articles(article("A", 0, "A.jpg"), article("B", 2, "B.jpg"), article("C", 5, "C.jpg")),
            articles(image("A.jpg", url="https://thumb.wikimedia.org.example.org/a.jpg"),
                     image("B.jpg", LicenseUrl="javascript:alert(1)"), image("C.jpg", Artist="")),
        ]
        items = self.client.get(self.path).json()["items"]
        self.assertEqual([a["image"] for a in items], [None, None, None])

    def test_missing_image_data_keeps_articles(self):
        self.opener.side_effect = [
            articles(None, article("A", -1), article("B", 10_000), article("C", "nah"), {"coordinates": []},
                     article("D", 10, "D.jpg")),
            TimeoutError(),
        ]
        items = self.client.get(self.path).json()["items"]
        self.assertEqual([(a["title"], a["image"]) for a in items], [("D", None)])

    def test_validation_empty_result_and_temporary_api_errors(self):
        for params in ("lat=91&lon=0", "lat=0&lon=nan", "lat=1", "lat=1&lon=2&title=" + "a" * 251):
            self.assertEqual(self.client.get("/api/geo/info?" + params).status_code, 422)
        self.opener.assert_not_called()
        self.opener.side_effect = [BytesIO(b'{"error":{"code":"busy"}}'), BytesIO(b'{"batchcomplete":true}')]
        self.assertEqual(self.client.get(self.path).status_code, 503)
        self.assertEqual(self.client.get(self.path).json(), {"items": []})
        self.assertEqual(self.opener.call_count, 2)

    def test_rate_limit_blocks_further_searches_temporarily(self):
        self.opener.side_effect = HTTPError("https://example.org", 429, "busy", {"Retry-After": "30"}, None)
        self.assertEqual(self.client.get(self.path).status_code, 503)
        self.assertEqual(self.client.get("/api/geo/info?lat=55&lon=11").status_code, 503)
        self.opener.assert_called_once()
