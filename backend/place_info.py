"""On-demand Wikipedia articles near a point, with attributed Commons previews."""

import html
import re
from typing import Annotated
from urllib.parse import quote, urlencode

from fastapi import APIRouter, HTTPException, Query

from . import geo_services as geo

router = APIRouter()
RADIUS = 5_000
CANDIDATES = 12


def pages(service, **params):
    query = urlencode({"action": "query", "format": "json", "formatversion": 2, **params})
    result = geo.request_json(service, geo.endpoint(service) + "?" + query, cache=True)
    if "query" not in result and result.get("batchcomplete") is True:
        return []  # Empty geosearch results omit the entire query object.
    data = result.get("query")
    rows = data.get("pages") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise HTTPException(503, "Ungültige Antwort von Wikimedia.")
    return [row for row in rows[:CANDIDATES] if isinstance(row, dict)]


def text(value, limit=500):
    if not isinstance(value, str) or len(value) > limit or re.search(r"[\ud800-\udfff]", value):
        return ""
    return " ".join(value.split())


def first(rows):
    return rows[0] if isinstance(rows, list) and rows and isinstance(rows[0], dict) else {}


def preview(filename, info):
    thumbnail = text(info.get("thumburl"), 2048)
    if not thumbnail.startswith(("https://thumb.wikimedia.org/wikipedia/commons/",
                                 "https://upload.wikimedia.org/wikipedia/commons/")):
        return None
    metadata = info.get("extmetadata")
    if not isinstance(metadata, dict):
        return None

    def field(name):
        entry = metadata.get(name)
        return text(entry.get("value"), 2048) if isinstance(entry, dict) else ""

    # Commons supplies attribution as HTML. Return plain text, never external markup.
    credit = field("Attribution") or field("Artist")
    author = text(html.unescape(re.sub(r"<[^>]*>", "", credit)))
    if not author or field("Restrictions"):
        return None
    source = "https://commons.wikimedia.org/wiki/File:" + quote(filename.replace(" ", "_"))
    license_name = field("LicenseShortName")
    license_url = field("LicenseUrl").replace("http://", "https://", 1)
    if license_name == "Public domain":
        license_name, license_url = "Gemeinfrei", source
    elif license_name in ("CC0", "CC0 1.0"):
        if license_url.rstrip("/") != "https://creativecommons.org/publicdomain/zero/1.0":
            return None
    else:
        terms = re.fullmatch(r"CC (BY(?:-SA)?) ([1-4]\.[05])(?: ([A-Z]{2}))?", license_name)
        if not terms:
            return None
        path = "/".join(part.lower() for part in terms.groups() if part)
        if license_url.rstrip("/") != "https://creativecommons.org/licenses/" + path:
            return None
    return {"title": filename, "url": thumbnail, "source": source, "author": author,
            "license": license_name, "license_url": license_url}


def previews(names):
    if not names:
        return {}
    try:
        rows = pages("COMMONS", titles="|".join("File:" + n for n in sorted(names)),
                     prop="imageinfo", iiprop="url|extmetadata", iiurlwidth=500,
                     iiextmetadatafilter="Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions")
    except HTTPException:
        return {}  # Articles remain useful even if the image service is unavailable.
    images = {}
    for row in rows:
        filename = text(row.get("title")).removeprefix("File:").replace("_", " ")
        if filename in names:
            images[filename] = preview(filename, first(row.get("imageinfo")))
    return images


@router.get("/api/geo/info")
def place_info(lat: geo.Latitude, lon: geo.Longitude, title: Annotated[str, Query(max_length=250)] = ""):
    """Only send rounded coordinates to Wikipedia. Rank matching titles locally."""
    point = f"{lat:.4f}|{lon:.4f}"
    try:
        rows = pages("WIKIPEDIA", generator="geosearch", ggscoord=point, ggsradius=RADIUS, ggslimit=CANDIDATES,
                     prop="coordinates|extracts|pageimages", codistancefrompoint=point, colimit=CANDIDATES, exlimit=CANDIDATES,
                     exchars=320, exintro=1, explaintext=1, piprop="name", pilicense="free")
    except HTTPException as exc:
        raise HTTPException(503, "Wikipedia ist momentan nicht erreichbar. Bitte später erneut versuchen.") from exc
    candidates = []
    for row in rows:
        name, extract = text(row.get("title")), text(row.get("extract"), 1000)
        distance = first(row.get("coordinates")).get("dist")
        if not name or not extract or type(distance) not in (int, float) or not 0 <= distance <= RADIUS:
            continue
        filename = text(row.get("pageimage")).replace("_", " ")
        if "|" in filename or not filename.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            filename = ""
        candidates.append({"title": name, "extract": extract, "distance_m": round(distance),
                           "url": "https://de.wikipedia.org/wiki/" + quote(name.replace(" ", "_")),
                           "filename": filename})
    match = title.strip().casefold()
    candidates.sort(key=lambda item: (match not in (item["title"].casefold(), item["title"].casefold().split(" (")[0]),
                                      item["distance_m"]))
    items = candidates[:3]
    images = previews({item["filename"] for item in items if item["filename"]})
    for item in items:
        item["image"] = images.get(item.pop("filename"))
    return {"items": items}
