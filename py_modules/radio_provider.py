"""Radio Browser open global internet radio directory provider (zero login)."""

import asyncio
import urllib.error
import urllib.parse
from collections import OrderedDict
from typing import Any

from net_utils import fetch_json, normalize_ascii_url, svg_cover_data_uri

MIRRORS = (
    "https://fi1.api.radio-browser.info",
    "https://at1.api.radio-browser.info",
    "https://de1.api.radio-browser.info",
)
ALLOWED_CODECS = frozenset({"MP3", "AAC", "AAC+", "OGG", "FLAC"})
URL_CACHE_MAX = 2000

_url_cache: OrderedDict[str, str] = OrderedDict()
_cached_mirror: str = ""


def _log_warn(msg: str) -> None:
    try:
        from log import log

        log("bridge", "own", "warn", msg)
    except Exception:
        pass


def _err_code(err: Exception) -> str:
    if isinstance(err, (urllib.error.URLError, TimeoutError, OSError)):
        return "fetch_failed"
    return "provider_error"

_GENRE_PACKS: tuple[tuple[str, str, str, str, str], ...] = (
    ("lofi", "Lo-Fi", "#0d9488", "#1e293b", "24/7 Chill"),
    ("synthwave", "Synthwave", "#db2777", "#312e81", "Night Drive"),
    ("video game music", "Game OST", "#2563eb", "#0f172a", "Retro & RPG"),
    ("anime", "Anime", "#f43f5e", "#4c0519", "J-Pop & OST"),
    ("chillout", "Chillout", "#14b8a6", "#164e63", "Ambient Mix"),
    ("jazz", "Jazz", "#d97706", "#451a03", "Smooth Live"),
    ("ambient", "Ambient", "#6366f1", "#0f172a", "Deep Space"),
    ("classical", "Classical", "#a16207", "#1c1917", "Symphony"),
    ("electronic", "Electronic", "#7c3aed", "#1e1b4b", "Club & EDM"),
    ("rock", "Rock", "#dc2626", "#1f2937", "Classic & Alt"),
)

_REGION_CHARTS: tuple[tuple[str, str, str, str, str], ...] = (
    ("radio_top:vote", "Top Voted", "#f59e0b", "#78350f", "Global Best"),
    ("radio_top:click", "Trending", "#ef4444", "#7f1d1d", "Most Played"),
    ("radio_cc:US", "United States", "#2563eb", "#1e3a8a", "US Live"),
    ("radio_cc:JP", "Japan", "#ec4899", "#831843", "JP Live"),
    ("radio_cc:GB", "United Kingdom", "#0284c7", "#0c4a6e", "UK Live"),
    ("radio_cc:DE", "Germany", "#475569", "#0f172a", "DE Live"),
    ("radio_cc:FR", "France", "#6366f1", "#312e81", "FR Live"),
    ("radio_cc:CN", "China", "#dc2626", "#7f1d1d", "CN Live"),
    ("radio_cc:KR", "Korea", "#0d9488", "#134e4a", "KR Live"),
    ("radio_cc:CA", "Canada", "#e11d48", "#881337", "CA Live"),
)

_HOT_TAGS: tuple[str, ...] = (
    "lofi",
    "synthwave",
    "video game music",
    "anime",
    "ambient",
    "jazz",
    "chillout",
    "classical",
    "electronic",
    "city pop",
    "rock",
    "news",
)


def _cache_url(uuid: str, url: str) -> None:
    if not uuid or not url:
        return
    _url_cache[uuid] = url
    _url_cache.move_to_end(uuid)
    while len(_url_cache) > URL_CACHE_MAX:
        _url_cache.popitem(last=False)


def _radio_get_sync(path: str, params: dict[str, Any] | None = None, timeout: float = 5.5) -> Any:
    global _cached_mirror
    qs = f"?{urllib.parse.urlencode(params)}" if params else ""
    candidates = (
        [_cached_mirror] + [m for m in MIRRORS if m != _cached_mirror]
        if _cached_mirror
        else list(MIRRORS)
    )
    last_err: Exception | None = None
    for base in candidates:
        try:
            data = fetch_json(f"{base}{path}{qs}", timeout=timeout)
            if base != _cached_mirror:
                _cached_mirror = base
            return data
        except Exception as err:
            last_err = err
            if base == _cached_mirror:
                _cached_mirror = ""
    if last_err:
        _log_warn(f"radio request failed for {path}: {type(last_err).__name__}: {last_err}")
        raise last_err
    return []


def _is_hls_url(url: str) -> bool:
    clean = url.split("?", 1)[0].split("#", 1)[0].lower()
    return clean.endswith(".m3u8") or clean.endswith(".m3u") or clean.endswith(".pls")


def _map_station(st: Any) -> dict | None:
    if not isinstance(st, dict):
        return None
    uuid = str(st.get("stationuuid") or "").strip()
    name = str(st.get("name") or "").strip()
    if not uuid or not name:
        return None
    codec = str(st.get("codec") or "").upper().strip()
    if codec not in ALLOWED_CODECS:
        return None
    raw_url = str(st.get("url_resolved") or st.get("url") or "").strip()
    if not raw_url or _is_hls_url(raw_url):
        return None
    norm_url = normalize_ascii_url(raw_url)
    if not norm_url:
        return None
    _cache_url(uuid, norm_url)

    parts: list[str] = []
    cc = str(st.get("countrycode") or "").upper().strip()
    if cc:
        parts.append(cc)
    raw_tags = str(st.get("tags") or "")
    tags = [tag.strip() for tag in raw_tags.split(",") if tag.strip()][:2]
    if tags:
        parts.append(", ".join(tags))
    bitrate = st.get("bitrate") or 0
    if isinstance(bitrate, int) and bitrate > 0:
        parts.append(f"{bitrate}k {codec}")
    else:
        parts.append(codec)

    favicon = str(st.get("favicon") or "").strip()
    if favicon and not favicon.startswith(("https://", "http://")):
        favicon = ""

    return {
        "mid": f"radio:{uuid}",
        "name": name,
        "singer": " · ".join(parts),
        "album": "LIVE",
        "duration": 0,
        "cover": favicon,
        "vip": False,
    }


def _map_station_list(data: Any) -> list[dict]:
    if not isinstance(data, list):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in data:
        mapped = _map_station(item)
        if mapped and mapped["mid"] not in seen:
            seen.add(mapped["mid"])
            out.append(mapped)
    return out


async def get_recommend() -> dict:
    playlists = [
        {
            "id": f"radio_tag:{tag}",
            "name": label,
            "cover": svg_cover_data_uri(c1, c2, label, sub),
            "count": 0,
            "play_count": 0,
        }
        for tag, label, c1, c2, sub in _GENRE_PACKS
    ]
    try:
        raw = await asyncio.to_thread(
            _radio_get_sync, "/json/stations/topvote/24", {"hidebroken": "true", "lastcheckok": "1"}
        )
        newsongs = _map_station_list(raw)[:12]
    except Exception:
        newsongs = []
    return {"playlists": playlists, "newsongs": newsongs}


async def get_toplists() -> dict:
    toplists = [
        {
            "id": chart_id,
            "name": label,
            "cover": svg_cover_data_uri(c1, c2, label, sub),
            "count": 0,
            "play_count": 0,
        }
        for chart_id, label, c1, c2, sub in _REGION_CHARTS
    ]
    return {"ok": True, "toplists": toplists}


async def _fetch_collection(item_id: str, offset: int = 0) -> dict:
    off = max(0, int(offset))
    try:
        if item_id.startswith("radio_tag:"):
            tag = item_id[len("radio_tag:") :]
            raw = await asyncio.to_thread(
                _radio_get_sync,
                "/json/stations/search",
                {
                    "tag": tag,
                    "order": "votes",
                    "reverse": "true",
                    "hidebroken": "true",
                    "lastcheckok": "1",
                    "limit": 50,
                    "offset": off,
                },
            )
        elif item_id.startswith("radio_cc:"):
            cc = item_id[len("radio_cc:") :]
            raw = await asyncio.to_thread(
                _radio_get_sync,
                "/json/stations/search",
                {
                    "countrycode": cc,
                    "order": "votes",
                    "reverse": "true",
                    "hidebroken": "true",
                    "lastcheckok": "1",
                    "limit": 50,
                    "offset": off,
                },
            )
        elif item_id == "radio_top:click":
            raw = await asyncio.to_thread(
                _radio_get_sync,
                "/json/stations/topclick/50",
                {"hidebroken": "true", "lastcheckok": "1", "offset": off},
            )
        else:
            raw = await asyncio.to_thread(
                _radio_get_sync,
                "/json/stations/topvote/50",
                {"hidebroken": "true", "lastcheckok": "1", "offset": off},
            )
        return {"ok": True, "songs": _map_station_list(raw)}
    except Exception as err:
        return {"ok": False, "songs": [], "error": _err_code(err)}


async def get_playlist_songs(playlist_id: str, offset: int = 0) -> dict:
    return await _fetch_collection(playlist_id, offset)


async def get_toplist_songs(top_id: str, offset: int = 0) -> dict:
    return await _fetch_collection(top_id, offset)


async def search_songs(keyword: str, offset: int = 0) -> dict:
    kw = (keyword or "").strip()
    if not kw:
        return {"ok": True, "songs": []}
    off = max(0, int(offset))
    try:
        raw = await asyncio.to_thread(
            _radio_get_sync,
            "/json/stations/search",
            {
                "name": kw,
                "order": "votes",
                "reverse": "true",
                "hidebroken": "true",
                "lastcheckok": "1",
                "limit": 50,
                "offset": off,
            },
        )
        songs = _map_station_list(raw)
        if off == 0 and len(songs) < 5:
            tag_raw = await asyncio.to_thread(
                _radio_get_sync,
                "/json/stations/search",
                {
                    "tag": kw.lower(),
                    "order": "votes",
                    "reverse": "true",
                    "hidebroken": "true",
                    "lastcheckok": "1",
                    "limit": 30,
                },
            )
            seen = {s["mid"] for s in songs}
            for st in _map_station_list(tag_raw):
                if st["mid"] not in seen:
                    seen.add(st["mid"])
                    songs.append(st)
        return {"ok": True, "songs": songs}
    except Exception as err:
        return {"ok": False, "songs": [], "error": _err_code(err)}


async def search_hot() -> dict:
    return {
        "ok": True,
        "keywords": [
            {"keyword": kw, "label": "hot" if i < 3 else "new" if i < 6 else "none"}
            for i, kw in enumerate(_HOT_TAGS)
        ],
    }


def _resolve_stream_sync(mid: str) -> str:
    uuid = mid[len("radio:") :] if mid.startswith("radio:") else mid
    if not uuid:
        return ""
    cached = _url_cache.get(uuid)
    if cached:
        _url_cache.move_to_end(uuid)
        return cached
    try:
        raw = _radio_get_sync(f"/json/stations/byuuid/{urllib.parse.quote(uuid, safe='')}")
        if isinstance(raw, list) and raw:
            mapped = _map_station(raw[0])
            if mapped:
                return _url_cache.get(uuid, "")
    except Exception:
        pass
    return ""


async def resolve_stream_url(mid: str) -> str:
    return await asyncio.to_thread(_resolve_stream_sync, mid)
