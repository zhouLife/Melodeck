"""Automatic global synced lyrics lookup via LRCLIB (lrclib.net)."""

import asyncio
import re
import urllib.error
import urllib.parse
from collections import OrderedDict

from local_library import parse_lrc_text
from net_utils import fetch_json

LRCLIB_BASE = "https://lrclib.net/api"
CACHE_MAX = 128

_NOISE_RE = re.compile(
    r"\s*[\(\[]\s*(?:official\s+(?:audio|video|music\s+video|lyric\s+video|visualizer)|"
    r"lyrics?|visualizer|audio|hd|4k|remastered(?:\s+\d{4})?)\s*[\)\]]\s*",
    re.IGNORECASE,
)

_cache: OrderedDict[tuple[str, str, int], dict] = OrderedDict()


def _empty() -> dict:
    return {"word_by_word": False, "lines": []}


def _clean_title_artist(name: str, singer: str) -> tuple[str, str]:
    title = _NOISE_RE.sub(" ", str(name or "")).strip()
    artist = _NOISE_RE.sub(" ", str(singer or "")).strip()
    if " / " in artist:
        artist = artist.split(" / ", 1)[0].strip()
    if not artist and " - " in title:
        left, right = title.split(" - ", 1)
        if left.strip() and right.strip():
            artist, title = left.strip(), right.strip()
    return title, artist


def _plain_to_timed_lines(plain_text: str, duration: int) -> list[dict]:
    if not plain_text or duration <= 0:
        return []
    raw_lines = [line.strip() for line in plain_text.splitlines() if line.strip()]
    if not raw_lines:
        return []
    total_ms = int(duration * 1000)
    step = total_ms / max(1, len(raw_lines))
    lines = []
    for i, text in enumerate(raw_lines):
        t_ms = int(round(i * step))
        end_ms = int(round((i + 1) * step))
        lines.append({"t_ms": t_ms, "end_ms": end_ms, "text": text})
    return lines


def _extract_lines(item: dict, duration: int) -> list[dict]:
    if not isinstance(item, dict) or item.get("instrumental") is True:
        return []
    synced = item.get("syncedLyrics")
    if isinstance(synced, str) and synced.strip():
        lines = parse_lrc_text(synced)
        if lines:
            return lines
    plain = item.get("plainLyrics")
    if isinstance(plain, str) and plain.strip():
        eff_dur = duration if duration > 0 else int(round(float(item.get("duration") or 0)))
        if eff_dur > 0:
            return _plain_to_timed_lines(plain, eff_dur)
    return []


def _pick_best_candidate(items: list, duration: int) -> list[dict]:
    if not isinstance(items, list) or not items:
        return []
    # Prefer synced lyrics whose duration is closest to the track duration
    synced_close: list[tuple[float, dict]] = []
    synced_other: list[tuple[float, dict]] = []
    plain_fallback: list[dict] = []

    for item in items:
        if not isinstance(item, dict) or item.get("instrumental") is True:
            continue
        item_dur = float(item.get("duration") or 0)
        diff = abs(item_dur - duration) if (duration > 0 and item_dur > 0) else 9999.0
        synced = item.get("syncedLyrics")
        if isinstance(synced, str) and synced.strip():
            if duration > 0 and diff <= 10.0:
                synced_close.append((diff, item))
            else:
                synced_other.append((diff, item))
        elif isinstance(item.get("plainLyrics"), str) and item["plainLyrics"].strip():
            plain_fallback.append(item)

    for bucket in (synced_close, synced_other):
        if bucket:
            bucket.sort(key=lambda pair: pair[0])
            for _, cand in bucket:
                lines = _extract_lines(cand, duration)
                if lines:
                    return lines

    if duration > 0:
        for cand in plain_fallback:
            lines = _extract_lines(cand, duration)
            if lines:
                return lines
    return []


def _cache_get(key: tuple[str, str, int]) -> dict | None:
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    return None


def _cache_put(key: tuple[str, str, int], value: dict) -> None:
    _cache[key] = value
    _cache.move_to_end(key)
    while len(_cache) > CACHE_MAX:
        _cache.popitem(last=False)


def _fetch_lrclib_sync(name: str, singer: str, duration: int = 0) -> dict:
    title, artist = _clean_title_artist(name, singer)
    if not title:
        return _empty()
    dur = int(duration) if duration and duration > 0 else 0
    key = (title.casefold(), artist.casefold(), dur)
    cached = _cache_get(key)
    if cached is not None:
        return cached

    lines: list[dict] = []

    # 1. Exact lookup via /api/get when both title and artist are known
    if artist:
        params: dict[str, str | int] = {"track_name": title, "artist_name": artist}
        if dur > 0:
            params["duration"] = dur
        url = f"{LRCLIB_BASE}/get?{urllib.parse.urlencode(params)}"
        try:
            data = fetch_json(url, timeout=6.0)
            lines = _extract_lines(data, dur)
        except urllib.error.HTTPError:
            pass
        except Exception:
            pass

    # 2. Fallback fuzzy lookup via /api/search
    if not lines:
        if artist:
            params = {"track_name": title, "artist_name": artist}
        else:
            params = {"q": title}
        url = f"{LRCLIB_BASE}/search?{urllib.parse.urlencode(params)}"
        try:
            results = fetch_json(url, timeout=6.0)
            lines = _pick_best_candidate(results, dur)
        except Exception:
            pass

    result = {"word_by_word": False, "lines": lines}
    _cache_put(key, result)
    return result


async def fetch_lrclib_lyric(name: str, singer: str, duration: int = 0) -> dict:
    """Fetch synced lyrics (with timed plain fallback) from LRCLIB asynchronously."""
    if not isinstance(name, str) or not name.strip():
        return _empty()
    try:
        return await asyncio.to_thread(_fetch_lrclib_sync, name, singer or "", int(duration or 0))
    except Exception:
        return _empty()
