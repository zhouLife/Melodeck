"""Audius open REST API provider (zero login, no API key required)."""

import asyncio
import random
import time
import urllib.error
import urllib.parse
from typing import Any

from net_utils import fetch_json, normalize_ascii_url, svg_cover_data_uri

APP_NAME = "Melodeck"
AUDIUS_HOSTS = (
    "https://api.audius.co",
    "https://discoveryprovider.audius.co",
    "https://discoveryprovider2.audius.co",
    "https://discoveryprovider3.audius.co",
)
HOST_TTL_SEC = 1800

_cached_host: str = ""
_cached_host_at: float = 0.0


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

_GENRE_CHARTS: tuple[tuple[str, str, str, str, str], ...] = (
    ("Electronic", "Electronic", "#6366f1", "#312e81", "EDM & Bass"),
    ("Lo-Fi", "Lo-Fi", "#0d9488", "#115e59", "Chill Beats"),
    ("Hip-Hop/Rap", "Hip-Hop", "#f59e0b", "#92400e", "Top Bars"),
    ("Experimental", "Experimental", "#a855f7", "#581c87", "Leftfield"),
    ("Ambient", "Ambient", "#3b82f6", "#1e3a8a", "Deep Focus"),
    ("House", "House", "#ec4899", "#831843", "Club Grooves"),
    ("Synthwave", "Synthwave", "#e11d48", "#4c1d95", "Retro Neon"),
    ("Rock", "Rock", "#ef4444", "#7f1d1d", "Guitars"),
    ("Pop", "Pop", "#06b6d4", "#155e75", "Fresh Hits"),
    ("Soundtrack", "Soundtrack", "#8b5cf6", "#3b0764", "OST & Scores"),
)

_HOT_TAGS: tuple[str, ...] = (
    "synthwave",
    "lofi",
    "electronic",
    "dubstep",
    "house",
    "ambient",
    "phonk",
    "cyberpunk",
    "drum and bass",
    "chill",
    "game ost",
    "hip hop",
)


def _discover_hosts_sync() -> list[str]:
    try:
        payload = fetch_json("https://api.audius.co", timeout=4.5)
        hosts = payload.get("data") if isinstance(payload, dict) else None
        if isinstance(hosts, list):
            return [
                h.rstrip("/")
                for h in hosts
                if isinstance(h, str) and h.startswith("https://")
            ]
    except Exception:
        pass
    return []


def _select_host_sync() -> str:
    global _cached_host, _cached_host_at
    now = time.monotonic()
    if _cached_host and (now - _cached_host_at) < HOST_TTL_SEC:
        return _cached_host
    _cached_host = AUDIUS_HOSTS[0]
    _cached_host_at = now
    return _cached_host


def _audius_get_sync(path: str, params: dict[str, Any] | None = None, timeout: float = 6.0) -> Any:
    global _cached_host, _cached_host_at
    query = dict(params or {})
    query["app_name"] = APP_NAME
    qs = urllib.parse.urlencode(query)
    first_host = _select_host_sync()
    candidates = [first_host] + [h for h in AUDIUS_HOSTS if h != first_host]
    seen = set(candidates)
    last_err: Exception | None = None

    for host in candidates:
        url = f"{host}{path}?{qs}"
        try:
            data = fetch_json(url, timeout=timeout)
            if host != _cached_host:
                _cached_host = host
                _cached_host_at = time.monotonic()
            return data
        except Exception as err:
            last_err = err
            if host == _cached_host:
                _cached_host = ""
                _cached_host_at = 0.0

    # If all static hosts failed, try discovering fresh HTTPS nodes from api.audius.co.
    for host in _discover_hosts_sync():
        if host in seen:
            continue
        seen.add(host)
        url = f"{host}{path}?{qs}"
        try:
            data = fetch_json(url, timeout=timeout)
            _cached_host = host
            _cached_host_at = time.monotonic()
            return data
        except Exception as err:
            last_err = err

    if last_err:
        _log_warn(f"audius request failed for {path}: {type(last_err).__name__}: {last_err}")
        raise last_err
    return {}


def _pick_image(obj: Any) -> str:
    if not isinstance(obj, dict):
        return ""
    for size in ("480x480", "150x150", "1000x1000"):
        url = obj.get(size)
        if isinstance(url, str) and url.startswith("http"):
            return url
    return ""


def _map_track(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    tid = str(raw.get("id") or "").strip()
    title = str(raw.get("title") or "").strip()
    if not tid or not title:
        return None
    user = raw.get("user") if isinstance(raw.get("user"), dict) else {}
    singer = str(user.get("name") or user.get("handle") or "").strip()
    dur_val = raw.get("duration") or 0
    try:
        duration = max(0, int(dur_val))
    except (ValueError, TypeError):
        duration = 0
    return {
        "mid": f"audius:{tid}",
        "name": title,
        "singer": singer,
        "album": str(raw.get("genre") or "").strip(),
        "duration": duration,
        "cover": _pick_image(raw.get("artwork")),
        "vip": False,
    }


def _map_playlist(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    pid = str(raw.get("id") or "").strip()
    name = str(raw.get("playlist_name") or "").strip()
    if not pid or not name:
        return None
    count = raw.get("track_count")
    if not isinstance(count, int):
        contents = raw.get("playlist_contents")
        count = len(contents) if isinstance(contents, list) else 0
    plays = raw.get("total_play_count") or 0
    try:
        play_count = max(0, int(plays))
    except (ValueError, TypeError):
        play_count = 0
    return {
        "id": f"audius_pl:{pid}",
        "name": name,
        "cover": _pick_image(raw.get("artwork")),
        "count": count,
        "play_count": play_count,
    }


def _map_artist(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    uid = str(raw.get("id") or "").strip()
    name = str(raw.get("name") or raw.get("handle") or "").strip()
    if not uid or not name:
        return None
    return {
        "id": f"audius_ar:{uid}",
        "name": name,
        "avatar": _pick_image(raw.get("profile_picture")),
    }


def _data_list(payload: Any) -> list:
    if isinstance(payload, dict) and isinstance(payload.get("data"), list):
        return payload["data"]
    return []


async def get_recommend() -> dict:
    async def _playlists() -> list[dict]:
        try:
            payload = await asyncio.to_thread(
                _audius_get_sync, "/v1/playlists/trending", {"time": "week", "limit": 10}
            )
            return [p for p in (_map_playlist(x) for x in _data_list(payload)) if p][:10]
        except Exception:
            return []

    async def _tracks() -> list[dict]:
        try:
            payload = await asyncio.to_thread(
                _audius_get_sync, "/v1/tracks/trending", {"time": "week", "limit": 10}
            )
            return [t for t in (_map_track(x) for x in _data_list(payload)) if t][:10]
        except Exception:
            return []

    playlists, newsongs = await asyncio.gather(_playlists(), _tracks())
    return {"playlists": playlists, "newsongs": newsongs}


async def get_toplists() -> dict:
    toplists = [
        {
            "id": f"audius_genre:{genre}",
            "name": label,
            "cover": svg_cover_data_uri(c1, c2, label, sub),
            "count": 0,
            "play_count": 0,
        }
        for genre, label, c1, c2, sub in _GENRE_CHARTS
    ]
    return {"ok": True, "toplists": toplists}


async def get_toplist_songs(top_id: str, offset: int = 0) -> dict:
    genre = top_id[len("audius_genre:") :] if top_id.startswith("audius_genre:") else top_id
    try:
        if genre.lower() == "synthwave":
            payload = await asyncio.to_thread(
                _audius_get_sync, "/v1/tracks/search", {"query": "synthwave", "limit": 50}
            )
        else:
            payload = await asyncio.to_thread(
                _audius_get_sync,
                "/v1/tracks/trending",
                {"genre": genre, "time": "month", "limit": 50},
            )
        songs = [t for t in (_map_track(x) for x in _data_list(payload)) if t]
        return {"ok": True, "songs": songs[offset : offset + 50]}
    except Exception as err:
        return {"ok": False, "songs": [], "error": _err_code(err)}


async def get_playlist_songs(playlist_id: str, offset: int = 0) -> dict:
    pid = playlist_id[len("audius_pl:") :] if playlist_id.startswith("audius_pl:") else playlist_id
    safe_pid = urllib.parse.quote(pid, safe="")
    try:
        payload = await asyncio.to_thread(_audius_get_sync, f"/v1/playlists/{safe_pid}/tracks")
        songs = [t for t in (_map_track(x) for x in _data_list(payload)) if t]
        return {"ok": True, "songs": songs[offset : offset + 50]}
    except Exception as err:
        return {"ok": False, "songs": [], "error": _err_code(err)}


async def search_songs(keyword: str, offset: int = 0) -> dict:
    kw = (keyword or "").strip()
    if not kw:
        return {"ok": True, "songs": []}
    try:
        payload = await asyncio.to_thread(
            _audius_get_sync,
            "/v1/tracks/search",
            {"query": kw, "limit": 50, "offset": max(0, int(offset))},
        )
        songs = [t for t in (_map_track(x) for x in _data_list(payload)) if t]
        return {"ok": True, "songs": songs}
    except Exception as err:
        return {"ok": False, "songs": [], "error": _err_code(err)}


async def search_playlists(keyword: str, offset: int = 0) -> dict:
    kw = (keyword or "").strip()
    if not kw:
        return {"ok": True, "playlists": []}
    try:
        payload = await asyncio.to_thread(
            _audius_get_sync,
            "/v1/playlists/search",
            {"query": kw, "limit": 50, "offset": max(0, int(offset))},
        )
        playlists = [p for p in (_map_playlist(x) for x in _data_list(payload)) if p]
        return {"ok": True, "playlists": playlists}
    except Exception as err:
        return {"ok": False, "playlists": [], "error": _err_code(err)}


async def search_artists(keyword: str, offset: int = 0) -> dict:
    kw = (keyword or "").strip()
    if not kw:
        return {"ok": True, "artists": []}
    try:
        payload = await asyncio.to_thread(
            _audius_get_sync,
            "/v1/users/search",
            {"query": kw, "limit": 50, "offset": max(0, int(offset))},
        )
        artists = [a for a in (_map_artist(x) for x in _data_list(payload)) if a]
        return {"ok": True, "artists": artists}
    except Exception as err:
        return {"ok": False, "artists": [], "error": _err_code(err)}


async def search_hot() -> dict:
    return {
        "ok": True,
        "keywords": [
            {"keyword": kw, "label": "hot" if i < 3 else "new" if i < 6 else "none"}
            for i, kw in enumerate(_HOT_TAGS)
        ],
    }


async def get_artist_detail(artist_id: str) -> dict:
    uid = artist_id[len("audius_ar:") :] if artist_id.startswith("audius_ar:") else artist_id
    safe_uid = urllib.parse.quote(uid, safe="")

    def _load() -> dict:
        user_payload = _audius_get_sync(f"/v1/users/{safe_uid}")
        tracks_payload = _audius_get_sync(
            f"/v1/users/{safe_uid}/tracks", {"sort": "plays", "limit": 50}
        )
        artist = _map_artist(user_payload.get("data") if isinstance(user_payload, dict) else None)
        songs = [t for t in (_map_track(x) for x in _data_list(tracks_payload)) if t]
        return {"ok": True, "artist": artist, "songs": songs}

    try:
        return await asyncio.to_thread(_load)
    except Exception as err:
        return {"ok": False, "error": _err_code(err)}


async def radio_fetch(kind: str) -> list[dict]:
    try:
        if kind == "audius_lofi":
            payload = await asyncio.to_thread(
                _audius_get_sync, "/v1/tracks/trending", {"genre": "Lo-Fi", "time": "month", "limit": 30}
            )
            songs = [t for t in (_map_track(x) for x in _data_list(payload)) if t]
            if len(songs) < 8:
                fallback = await asyncio.to_thread(
                    _audius_get_sync, "/v1/tracks/search", {"query": "lofi", "limit": 30}
                )
                songs = [t for t in (_map_track(x) for x in _data_list(fallback)) if t]
        else:
            payload = await asyncio.to_thread(
                _audius_get_sync, "/v1/tracks/trending", {"time": "week", "limit": 30}
            )
            songs = [t for t in (_map_track(x) for x in _data_list(payload)) if t]
        random.shuffle(songs)
        return songs[:25]
    except Exception:
        return []


def _resolve_stream_sync(mid: str) -> str:
    tid = mid[len("audius:") :] if mid.startswith("audius:") else mid
    if not tid:
        return ""
    safe_tid = urllib.parse.quote(tid, safe="")
    try:
        payload = _audius_get_sync(
            f"/v1/tracks/{safe_tid}/stream", {"no_redirect": "true"}, timeout=8.0
        )
        if isinstance(payload, dict) and isinstance(payload.get("data"), str):
            norm = normalize_ascii_url(payload["data"])
            if norm:
                return norm
    except Exception:
        pass
    host = _select_host_sync()
    return normalize_ascii_url(f"{host}/v1/tracks/{safe_tid}/stream?app_name={APP_NAME}")


async def resolve_stream_url(mid: str) -> str:
    return await asyncio.to_thread(_resolve_stream_sync, mid)
