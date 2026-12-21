"""Automatic global synced & bilingual lyrics lookup (LRCLIB + zero-login NetEase public API).

- Strips track-number prefixes (`01. Artist - Title`, `1-03 Song`), bracketed noise (`(Live)`,
  `(Official Video)`, `[FLAC]`), and tests both `Artist - Title` and `Title - Artist` order.
- CJK tracks (Chinese / Japanese / Korean) query NetEase public bilingual lyrics first (which
  include translations and higher CJK hit rates), then fall back to LRCLIB.
- Non-CJK tracks query LRCLIB first, then fall back to NetEase public bilingual lyrics.
- Transient network errors are never permanently cached, so Wi-Fi hiccups recover on next open.
"""

import asyncio
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import re
import time
import urllib.error
import urllib.parse

from local_library import parse_lrc_text
from net_utils import fetch_json

LRCLIB_BASE = "https://lrclib.net/api"
NCM_SEARCH_URL = "https://music.163.com/api/search/get"
NCM_LYRIC_URL = "https://music.163.com/api/song/lyric"
CACHE_MAX = 128
NEGATIVE_CACHE_TTL_S = 180.0
ALIGN_TOLERANCE_MS = 350
HTTP_TIMEOUT_S = 4.5

_NOISE_RE = re.compile(
    r"\s*[\(\[【（]\s*(?:official\s+(?:audio|video|music\s+video|lyric\s+video|visualizer)|"
    r"lyrics?|visualizer|audio|hd|4k|hq|flac|lossless|hi-res|mv|live|ver\.?|version|"
    r"remastered(?:\s+\d{4})?|explicit|clean|feat\.?[^\]\)】）]*|ft\.?[^\]\)】）]*)\s*[\)\]】）]\s*",
    re.IGNORECASE,
)
_TRACK_PREFIX_RE = re.compile(r"^\s*(?:\d{1,2}\s*[-._]\s*)?\d{1,3}\s*[-._、\s]+\s*")
_CJK_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]")

_cache: OrderedDict[tuple[str, str, int], dict] = OrderedDict()
_neg_cache: OrderedDict[tuple[str, str, int], float] = OrderedDict()


def _empty() -> dict:
    return {"word_by_word": False, "lines": []}


def _clean_candidates(name: str, singer: str) -> list[tuple[str, str]]:
    raw_title = str(name or "").replace("_", " ").strip()
    raw_artist = str(singer or "").strip()
    # Strip leading track numbers like "01. ", "02 - ", "1-03 "
    no_num_title = _TRACK_PREFIX_RE.sub("", raw_title).strip() or raw_title
    clean_title = _NOISE_RE.sub(" ", no_num_title).strip() or no_num_title
    clean_artist = _NOISE_RE.sub(" ", raw_artist).strip()
    if " / " in clean_artist:
        clean_artist = clean_artist.split(" / ", 1)[0].strip()
    elif ", " in clean_artist:
        clean_artist = clean_artist.split(", ", 1)[0].strip()

    cands: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()

    def add(t: str, a: str) -> None:
        t = t.strip()
        a = a.strip()
        if not t:
            return
        key = (t.casefold(), a.casefold())
        if key not in seen:
            seen.add(key)
            cands.append((t, a))

    # Inspect title for "Artist - Title" / "Title - Artist" even when singer tag is present
    # (e.g. title="Train - 50 Ways to Say Goodbye", singer="Train").
    split_pair: tuple[str, str] | None = None
    for sep in (" - ", " – ", " — "):
        if sep in clean_title:
            left, right = clean_title.split(sep, 1)
            if left.strip() and right.strip():
                split_pair = (left.strip(), right.strip())
                break

    if clean_artist:
        if split_pair is not None:
            left, right = split_pair
            art_cf = clean_artist.casefold()
            if art_cf in left.casefold() or left.casefold() in art_cf:
                add(right, clean_artist)
            elif art_cf in right.casefold() or right.casefold() in art_cf:
                add(left, clean_artist)
        add(clean_title, clean_artist)
        if no_num_title != clean_title:
            add(no_num_title, clean_artist)
        if split_pair is not None:
            left, right = split_pair
            add(right, left)
            add(left, right)
        add(clean_title, "")
    else:
        if split_pair is not None:
            left, right = split_pair
            add(right, left)
            add(left, right)
        elif "-" in clean_title:
            left, right = clean_title.split("-", 1)
            if left.strip() and right.strip():
                add(right.strip(), left.strip())
                add(left.strip(), right.strip())
        add(clean_title, "")
    return cands


def _plain_to_timed_lines(plain_text: str, duration: int) -> list[dict]:
    if not plain_text or duration <= 0:
        return []
    raw_lines = [line.strip() for line in plain_text.splitlines() if line.strip()]
    if not raw_lines:
        return []
    total_ms = int(duration * 1000)
    step = total_ms / max(1, len(raw_lines))
    return [
        {
            "t_ms": int(round(i * step)),
            "end_ms": int(round((i + 1) * step)),
            "text": text,
        }
        for i, text in enumerate(raw_lines)
    ]


def _extract_lrclib_lines(item: dict, duration: int) -> list[dict]:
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


def _pick_best_lrclib(items: list, duration: int) -> list[dict]:
    if not isinstance(items, list) or not items:
        return []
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
                lines = _extract_lrclib_lines(cand, duration)
                if lines:
                    return lines

    if duration > 0:
        for cand in plain_fallback:
            lines = _extract_lrclib_lines(cand, duration)
            if lines:
                return lines
    return []


def _try_lrclib(candidates: list[tuple[str, str]], dur: int) -> tuple[list[dict], bool]:
    """Return (lines, had_network_error)."""
    had_net_err = False
    for cand in candidates[:3]:
        title, artist = cand
        if artist:
            params: dict[str, str | int] = {"track_name": title, "artist_name": artist}
            if dur > 0:
                params["duration"] = dur
            url = f"{LRCLIB_BASE}/get?{urllib.parse.urlencode(params)}"
            try:
                data = fetch_json(url, timeout=HTTP_TIMEOUT_S)
                lines = _extract_lrclib_lines(data, dur)
                if lines:
                    return lines, False
            except urllib.error.HTTPError:
                pass
            except Exception:
                had_net_err = True

        params = {"track_name": title, "artist_name": artist} if artist else {"q": title}
        url = f"{LRCLIB_BASE}/search?{urllib.parse.urlencode(params)}"
        try:
            results = fetch_json(url, timeout=HTTP_TIMEOUT_S)
            lines = _pick_best_lrclib(results, dur)
            if lines:
                return lines, False
        except urllib.error.HTTPError:
            pass
        except Exception:
            had_net_err = True
    return [], had_net_err


def _align_translation(lines: list[dict], trans: list[dict]) -> None:
    i = j = 0
    while i < len(lines) and j < len(trans):
        d = lines[i]["t_ms"] - trans[j]["t_ms"]
        if abs(d) > ALIGN_TOLERANCE_MS:
            if d < 0:
                i += 1
            else:
                j += 1
        elif i + 1 < len(lines) and abs(lines[i + 1]["t_ms"] - trans[j]["t_ms"]) < abs(d):
            i += 1
        elif j + 1 < len(trans) and abs(trans[j + 1]["t_ms"] - lines[i]["t_ms"]) < abs(d):
            j += 1
        else:
            if not lines[i].get("tr"):
                lines[i]["tr"] = trans[j]["text"]
            i += 1
            j += 1


def _ncm_request_json(url: str, data: bytes | None = None, timeout: float = HTTP_TIMEOUT_S):
    headers = {"Referer": "https://music.163.com"}
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    return fetch_json(url, timeout=timeout, data=data, headers=headers)


def _score_ncm_song(song: dict, title: str, artist: str, dur: int) -> tuple[int, float]:
    s_name = str(song.get("name") or "").casefold()
    artists = [str(a.get("name") or "").casefold() for a in (song.get("artists") or []) if isinstance(a, dict)]
    t_cf = title.casefold()
    a_cf = artist.casefold()
    score = 0
    if s_name == t_cf:
        score += 4
    elif t_cf and (t_cf in s_name or s_name in t_cf):
        score += 2
    if a_cf:
        if any(a_cf == ar for ar in artists):
            score += 4
        elif any(a_cf in ar or ar in a_cf for ar in artists):
            score += 2
    s_dur = float(song.get("duration") or 0) / 1000.0
    diff = abs(s_dur - dur) if (dur > 0 and s_dur > 0) else 999.0
    if dur > 0 and diff <= 5.0:
        score += 3
    elif dur > 0 and diff <= 12.0:
        score += 1
    return (score, -diff)


def _try_ncm_public(
    candidates: list[tuple[str, str]], dur: int
) -> tuple[list[dict], int, bool]:
    """Zero-login NetEase public search + bilingual lyric fallback (returns lines, top_score, net_err)."""
    had_net_err = False
    tried_queries: set[str] = set()
    best_fallback: tuple[list[dict], int] = ([], 0)
    for title, artist in candidates[:3]:
        query = f"{title} {artist}".strip()
        if not query or query.casefold() in tried_queries:
            continue
        tried_queries.add(query.casefold())
        try:
            body = urllib.parse.urlencode(
                {"s": query, "type": "1", "limit": "5", "offset": "0"}
            ).encode("utf-8")
            res = _ncm_request_json(NCM_SEARCH_URL, data=body, timeout=HTTP_TIMEOUT_S)
            songs = ((res or {}).get("result") or {}).get("songs") or []
            if not isinstance(songs, list) or not songs:
                continue
            songs = [s for s in songs if isinstance(s, dict) and s.get("id")]
            scored = [(s, _score_ncm_song(s, title, artist, dur)[0]) for s in songs]
            scored.sort(key=lambda pair: _score_ncm_song(pair[0], title, artist, dur), reverse=True)
            for song, sc in scored[:2]:
                sid = song["id"]
                lyric_url = f"{NCM_LYRIC_URL}?os=pc&id={sid}&lv=-1&tv=-1"
                lres = _ncm_request_json(lyric_url, timeout=HTTP_TIMEOUT_S)
                raw_lrc = ((lres or {}).get("lrc") or {}).get("lyric") or ""
                if not isinstance(raw_lrc, str) or not raw_lrc.strip():
                    continue
                lines = parse_lrc_text(raw_lrc)
                # Reject copyright-placeholder / "纯音乐，请欣赏" stub lyrics (e.g. restricted tracks on NCM)
                if len(lines) < 5 or any("纯音乐，请欣赏" in ln.get("text", "") for ln in lines[:5]):
                    continue
                raw_tr = ((lres or {}).get("tlyric") or {}).get("lyric") or ""
                if isinstance(raw_tr, str) and raw_tr.strip():
                    tr_lines = parse_lrc_text(raw_tr)
                    if tr_lines:
                        _align_translation(lines, tr_lines)
                has_tr = any(ln.get("tr") for ln in lines)
                if has_tr and sc >= 4:
                    return lines, sc, False
                if not best_fallback[0] or sc > best_fallback[1]:
                    best_fallback = (lines, sc)
        except urllib.error.HTTPError:
            pass
        except Exception:
            had_net_err = True
    return best_fallback[0], best_fallback[1], had_net_err


def _cache_get(key: tuple[str, str, int]) -> dict | None:
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    if key in _neg_cache:
        if time.monotonic() - _neg_cache[key] < NEGATIVE_CACHE_TTL_S:
            _neg_cache.move_to_end(key)
            return _empty()
        _neg_cache.pop(key, None)
    return None


def _cache_put(key: tuple[str, str, int], value: dict, confirmed_empty: bool) -> None:
    if value.get("lines"):
        _neg_cache.pop(key, None)
        _cache[key] = value
        _cache.move_to_end(key)
        while len(_cache) > CACHE_MAX:
            _cache.popitem(last=False)
    elif confirmed_empty:
        _neg_cache[key] = time.monotonic()
        _neg_cache.move_to_end(key)
        while len(_neg_cache) > 64:
            _neg_cache.popitem(last=False)


def _fetch_lrclib_sync(name: str, singer: str, duration: int = 0) -> dict:
    candidates = _clean_candidates(name, singer)
    if not candidates:
        return _empty()
    dur = int(duration) if duration and duration > 0 else 0
    key = (candidates[0][0].casefold(), candidates[0][1].casefold(), dur)
    cached = _cache_get(key)
    if cached is not None:
        return cached

    with ThreadPoolExecutor(max_workers=2) as pool:
        ncm_fut = pool.submit(_try_ncm_public, candidates, dur)
        lrc_fut = pool.submit(_try_lrclib, candidates, dur)
        ncm_lines, ncm_score, ncm_err = ncm_fut.result()
        lrc_lines, lrc_err = lrc_fut.result()

    any_net_err = ncm_err or lrc_err
    ncm_has_tr = any(ln.get("tr") for ln in ncm_lines)
    lines: list[dict] = []

    if ncm_lines and (
        (ncm_has_tr and ncm_score >= 4)
        or not lrc_lines
        or (not (singer or "").strip() and ncm_score >= 4)
    ):
        lines = ncm_lines
    elif lrc_lines:
        lines = lrc_lines
        if ncm_has_tr and ncm_lines:
            tr_proxy = [
                {"t_ms": ln["t_ms"], "text": ln["tr"]}
                for ln in ncm_lines
                if ln.get("tr")
            ]
            if tr_proxy:
                _align_translation(lines, tr_proxy)
    elif ncm_lines:
        lines = ncm_lines

    result = {"word_by_word": False, "lines": lines}
    _cache_put(key, result, confirmed_empty=(not lines and not any_net_err))
    return result


async def fetch_lrclib_lyric(name: str, singer: str, duration: int = 0) -> dict:
    """Fetch synced lyrics (bilingual NetEase public API + LRCLIB fallback) asynchronously."""
    if not isinstance(name, str) or not name.strip():
        return _empty()
    try:
        return await asyncio.to_thread(_fetch_lrclib_sync, name, singer or "", int(duration or 0))
    except Exception:
        return _empty()
