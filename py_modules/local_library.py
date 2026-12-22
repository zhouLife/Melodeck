"""Local audio library scanner with pure-Python tag, large cover art, duration, and .lrc support.

Design goals:
- Fast initial scan: `_scan` passes `include_cover=False` and emits tiny `local-cover:<path>`
  tokens instead of embedding megabytes of base64 images. That keeps `scan_local_library` fast on
  large NAS libraries and ensures `play_queue` never hits Decky's 1 MB Frontend->Backend RPC limit.
- High cover hit rate: `get_local_covers` extracts embedded covers up to 15 MB on demand (with
  SHA-1 deduplication and LRU caching), handles ID3v2.2/2.3/2.4 (including unsynchronisation,
  data-length indicators, and malformed v2.4 sizes), FLAC with prepended ID3v2 tags, MP4/M4A
  `covr`, multi-page OGG/Opus `METADATA_BLOCK_PICTURE`, WAV `ID3 ` chunks, and case-insensitive
  external cover files (`<stem>.*`, `Cover.jpg`, `Artwork/`, single-image album folders).
"""

import asyncio
import base64
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import threading
import time
import urllib.parse

import net_utils

SUPPORTED = {".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".oga"}
LOCAL_COVER_PREFIX = "local-cover:"
MIN_AUDIO_BYTES = 1024

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
STANDARD_COVER_STEMS = {"cover", "folder", "front", "album", "artwork", "thumb"}
ARTWORK_SUBDIRS = {"artwork", "covers"}

MAX_ROOTS = 32
MAX_TRACKS = 10000
MAX_DEPTH = 32
MAX_COVER_BYTES = 15 * 1024 * 1024
MAX_TAG_READ_BYTES = 20 * 1024 * 1024
MAX_COVER_BATCH = 24

_LRC_TIME_RE = re.compile(r"\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]")
_LRC_OFFSET_RE = re.compile(r"\[offset:\s*([+-]?\d+)\s*\]", re.IGNORECASE)
_LRC_META_RE = re.compile(r"^\[[a-zA-Z]{1,10}:[^\]]*\]\s*$")
_INLINE_WORD_TIME_RE = re.compile(r"<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>|<\d+,\d+(?:,\d+)?>")
_TRACK_PREFIX_RE = re.compile(r"^\s*(?:\d{1,2}\s*[-._]\s*)?\d{1,3}\s*[-._\s]+\s*")
_PLACEHOLDER_ONLY_RE = re.compile(r"^[\s/\\_\-—~～·•….。]+$")
_VALID_FRAME_ID_RE = re.compile(rb"^[A-Z0-9]{4}$")

_CACHE_LOCK = threading.Lock()
_PATH_HASH_CACHE: OrderedDict[str, str] = OrderedDict()
_HASH_URI_CACHE: OrderedDict[str, str] = OrderedDict()
_MAX_PATH_CACHE = 4096
_MAX_URI_CACHE = 48

_ONLINE_CACHE_LOCK = threading.Lock()
_ONLINE_COVER_CACHE: OrderedDict[str, str] | None = None
_ONLINE_MISS_CACHE: dict[str, float] = {}
_MAX_ONLINE_CACHE = 2000
_MISS_TTL_SECONDS = 600.0
_PAREN_NOISE_RE = re.compile(r"\s*[\(\[（【](?:cover|翻唱|live|现场|伴奏|纯音乐|remix|dj|hq|sq|flac|mp3|wav)[^\)\]）】]*[\)\]）】]", re.IGNORECASE)
_ANY_PAREN_RE = re.compile(r"\s*[\(\[（【][^\)\]）】]*[\)\]）】]")
_NORM_TEXT_RE = re.compile(r"[\s\-–—_.,!?！？，。'\"`·•/\\]+")


def infer_artist_title_from_stem(stem: str, name: str = "", singer: str = "") -> tuple[str, str]:
    """Infer (title, artist) from filename stems like '展展与罗罗 - 沙漠骆驼' when tags are missing."""
    raw_stem = (stem or "").strip()
    cleaned_stem = _TRACK_PREFIX_RE.sub("", raw_stem).strip() or raw_stem
    eff_name = (name or "").strip()
    eff_singer = (singer or "").strip()

    if not eff_singer:
        source = ""
        if eff_name and (" - " in eff_name or " – " in eff_name or " — " in eff_name):
            source = eff_name
        elif " - " in cleaned_stem or " – " in cleaned_stem or " — " in cleaned_stem:
            source = cleaned_stem
        if source:
            parts = re.split(r"\s+[-–—]\s+", source, maxsplit=1)
            if len(parts) == 2:
                left, right = parts[0].strip(), parts[1].strip()
                if left and right and 1 <= len(left) <= 45:
                    if not eff_name or eff_name in (raw_stem, cleaned_stem, source):
                        eff_name = right
                    eff_singer = left

    if not eff_name:
        eff_name = cleaned_stem or raw_stem
    return eff_name, eff_singer


def _detect_image_mime(raw: bytes) -> str | None:
    if len(raw) < 12:
        return None
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    if raw[:2] == b"BM":
        return "image/bmp"
    if raw[:4] == b"GIF8":
        return "image/gif"
    return None


def _find_image_magic(payload: bytes, limit: int = 4096) -> int:
    head = payload[:limit]
    for sig in (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"GIF8", b"BM"):
        idx = head.find(sig)
        if idx != -1:
            return idx
    riff = head.find(b"RIFF")
    while riff != -1 and riff + 12 <= len(payload):
        if payload[riff + 8 : riff + 12] == b"WEBP":
            return riff
        riff = head.find(b"RIFF", riff + 1)
    return -1


def _encode_cover(raw: bytes, mime: str | None = None) -> str:
    if not raw or len(raw) > MAX_COVER_BYTES:
        return ""
    detected = _detect_image_mime(raw)
    if not detected and mime in (
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/bmp",
        "image/gif",
    ):
        detected = mime
    if not detected:
        return ""
    return f"data:{detected};base64,{base64.b64encode(raw).decode('ascii')}"


def _decode_id3_text(data: bytes, encoding: int) -> str:
    if not data:
        return ""
    try:
        if encoding == 0:
            raw = data.split(b"\x00", 1)[0]
            try:
                return raw.decode("utf-8").strip()
            except UnicodeDecodeError:
                pass
            try:
                return raw.decode("gb18030").strip()
            except UnicodeDecodeError:
                return raw.decode("latin-1", errors="replace").strip()
        if encoding == 1:
            return data.decode("utf-16", errors="replace").split("\x00", 1)[0].strip()
        if encoding == 2:
            return data.decode("utf-16-be", errors="replace").split("\x00", 1)[0].strip()
        if encoding == 3:
            return data.split(b"\x00", 1)[0].decode("utf-8", errors="replace").strip()
    except Exception:
        return ""
    return ""


def _synchsafe_to_int(b: bytes) -> int:
    return ((b[0] & 0x7F) << 21) | ((b[1] & 0x7F) << 14) | ((b[2] & 0x7F) << 7) | (b[3] & 0x7F)


def _deunsync(data: bytes) -> bytes:
    return data.replace(b"\xff\x00", b"\xff")


def _extract_apic_cover(payload: bytes, is_v22: bool = False) -> tuple[int, str]:
    """Return (pic_type, encoded_data_uri) for an APIC (v2.3/v2.4) or PIC (v2.2) frame."""
    if len(payload) < 6:
        return (-1, "")
    enc = payload[0]
    if is_v22:
        fmt = payload[1:4].decode("latin-1", errors="ignore").upper()
        mime = (
            "image/png"
            if fmt == "PNG"
            else "image/jpeg"
            if fmt in ("JPG", "JPE")
            else "image/gif"
            if fmt == "GIF"
            else ""
        )
        pic_type = payload[4]
        desc_start = 5
    else:
        mime_end = payload.find(b"\x00", 1)
        if mime_end == -1 or mime_end + 1 >= len(payload):
            # Fallback to direct magic scan if frame header is slightly malformed
            magic = _find_image_magic(payload)
            return (0, _encode_cover(payload[magic:])) if magic != -1 else (-1, "")
        mime = payload[1:mime_end].decode("latin-1", errors="ignore").strip().lower()
        if mime == "image/jpg":
            mime = "image/jpeg"
        pic_type = payload[mime_end + 1]
        desc_start = mime_end + 2

    if enc in (1, 2):
        # Scan UTF-16 null terminator aligned to 2 bytes
        img_start = -1
        p = desc_start
        while p + 1 < len(payload):
            if payload[p] == 0 and payload[p + 1] == 0:
                img_start = p + 2
                break
            p += 2
    else:
        desc_end = payload.find(b"\x00", desc_start)
        img_start = (desc_end + 1) if desc_end != -1 else -1

    raw = payload[img_start:] if (0 <= img_start < len(payload)) else b""
    if not _detect_image_mime(raw):
        magic = _find_image_magic(payload, limit=4096)
        if magic != -1:
            raw = payload[magic:]
    encoded = _encode_cover(raw, mime or None)
    if not encoded and b"\xff\x00" in payload:
        deun = _deunsync(payload)
        magic = _find_image_magic(deun, limit=4096)
        if magic != -1:
            encoded = _encode_cover(deun[magic:], mime or None)
    return (pic_type, encoded) if encoded else (-1, "")


def _parse_id3v2_bytes(
    raw_tag: bytes, ver_major: int, tag_flags: int, meta: dict, include_cover: bool
) -> None:
    if not raw_tag:
        return
    if (tag_flags & 0x80) and ver_major in (2, 3):
        raw_tag = _deunsync(raw_tag)

    pos = 0
    if (tag_flags & 0x40) and ver_major in (3, 4) and len(raw_tag) >= 4:
        ext_size = (
            _synchsafe_to_int(raw_tag[:4])
            if ver_major == 4
            else struct.unpack(">I", raw_tag[:4])[0]
        )
        pos = max(4, ext_size if ver_major == 4 else ext_size + 4)

    fallback_artist = ""
    best_pic_type = -1
    best_cover = ""
    total = len(raw_tag)

    if ver_major == 2:
        while pos + 6 <= total:
            fid = raw_tag[pos : pos + 3]
            if fid[0] == 0:
                break
            fsize = (raw_tag[pos + 3] << 16) | (raw_tag[pos + 4] << 8) | raw_tag[pos + 5]
            pos += 6
            if fsize <= 0 or pos + fsize > total:
                break
            payload = raw_tag[pos : pos + fsize]
            pos += fsize
            if fid == b"TT2" and len(payload) > 1 and not meta["name"]:
                meta["name"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TP1" and len(payload) > 1 and not meta["singer"]:
                meta["singer"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TP2" and len(payload) > 1 and not fallback_artist:
                fallback_artist = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TAL" and len(payload) > 1 and not meta["album"]:
                meta["album"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TLE" and len(payload) > 1 and meta["duration"] <= 0:
                val = _decode_id3_text(payload[1:], payload[0])
                if val.isdigit():
                    meta["duration"] = int(round(int(val) / 1000))
            elif fid == b"PIC" and include_cover and best_pic_type != 3:
                pic_type, encoded = _extract_apic_cover(payload, is_v22=True)
                if encoded and (not best_cover or pic_type == 3):
                    best_pic_type, best_cover = pic_type, encoded
    else:
        while pos + 10 <= total:
            fid = raw_tag[pos : pos + 4]
            if fid[0] == 0:
                break
            size_bytes = raw_tag[pos + 4 : pos + 8]
            frame_flag2 = raw_tag[pos + 9]
            if ver_major == 4:
                synch_size = _synchsafe_to_int(size_bytes)
                raw_size = struct.unpack(">I", size_bytes)[0]
                fsize = synch_size
                if synch_size != raw_size:
                    nxt_s = pos + 10 + synch_size
                    nxt_r = pos + 10 + raw_size
                    s_ok = nxt_s == total or (
                        nxt_s + 4 <= total
                        and (raw_tag[nxt_s] == 0 or _VALID_FRAME_ID_RE.match(raw_tag[nxt_s : nxt_s + 4]))
                    )
                    r_ok = nxt_r <= total and (
                        nxt_r == total
                        or (
                            nxt_r + 4 <= total
                            and (
                                raw_tag[nxt_r] == 0
                                or _VALID_FRAME_ID_RE.match(raw_tag[nxt_r : nxt_r + 4])
                            )
                        )
                    )
                    if not s_ok and r_ok:
                        fsize = raw_size
            else:
                fsize = struct.unpack(">I", size_bytes)[0]

            pos += 10
            if fsize <= 0 or pos + fsize > total:
                break
            payload = raw_tag[pos : pos + fsize]
            pos += fsize

            # Skip unknown binary payloads when scanning without cover
            if not include_cover and fid == b"APIC":
                continue

            if ver_major == 4:
                if frame_flag2 & 0x02:
                    payload = _deunsync(payload)
                if frame_flag2 & 0x01:
                    if len(payload) <= 4:
                        continue
                    payload = payload[4:]
            elif tag_flags & 0x80:
                # Some v2.3 writers unsynchronise per frame
                pass

            if fid == b"TIT2" and len(payload) > 1 and not meta["name"]:
                meta["name"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TPE1" and len(payload) > 1 and not meta["singer"]:
                meta["singer"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TPE2" and len(payload) > 1 and not fallback_artist:
                fallback_artist = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TALB" and len(payload) > 1 and not meta["album"]:
                meta["album"] = _decode_id3_text(payload[1:], payload[0])
            elif fid == b"TLEN" and len(payload) > 1 and meta["duration"] <= 0:
                val = _decode_id3_text(payload[1:], payload[0])
                if val.isdigit():
                    meta["duration"] = int(round(int(val) / 1000))
            elif fid == b"APIC" and include_cover and best_pic_type != 3:
                pic_type, encoded = _extract_apic_cover(payload, is_v22=False)
                if encoded and (not best_cover or pic_type == 3):
                    best_pic_type, best_cover = pic_type, encoded

    if not meta["singer"] and fallback_artist:
        meta["singer"] = fallback_artist
    if include_cover and best_cover and not meta["cover"]:
        meta["cover"] = best_cover


def _read_id3v2_metadata_streaming(f, ver_major: int, tag_flags: int, tag_size: int, meta: dict) -> None:
    """Walk ID3v2 frames on disk and seek past large binary frames (APIC/PIC/GEOB/PRIV)
    so text frames placed AFTER a multi-MB embedded cover are still read during fast scans."""
    end = 10 + tag_size
    pos = 10
    if (tag_flags & 0x40) and ver_major in (3, 4) and pos + 4 <= end:
        f.seek(pos)
        ext_hdr = f.read(4)
        if len(ext_hdr) < 4:
            return
        ext_size = (
            _synchsafe_to_int(ext_hdr)
            if ver_major == 4
            else struct.unpack(">I", ext_hdr)[0]
        )
        pos += max(4, ext_size if ver_major == 4 else ext_size + 4)

    fallback_artist = ""
    if ver_major == 2:
        want = {b"TT2", b"TP1", b"TP2", b"TAL", b"TLE"}
        while pos + 6 <= end:
            f.seek(pos)
            fhdr = f.read(6)
            if len(fhdr) < 6 or fhdr[0] == 0:
                break
            fid = fhdr[:3]
            fsize = (fhdr[3] << 16) | (fhdr[4] << 8) | fhdr[5]
            pos += 6
            if fsize <= 0 or pos + fsize > end:
                break
            if fid in want and fsize <= 65536:
                payload = f.read(fsize)
                if len(payload) > 1:
                    if fid == b"TT2" and not meta["name"]:
                        meta["name"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TP1" and not meta["singer"]:
                        meta["singer"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TP2" and not fallback_artist:
                        fallback_artist = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TAL" and not meta["album"]:
                        meta["album"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TLE" and meta["duration"] <= 0:
                        val = _decode_id3_text(payload[1:], payload[0])
                        if val.isdigit():
                            meta["duration"] = int(round(int(val) / 1000))
            pos += fsize
            if meta["name"] and meta["singer"] and meta["album"] and meta["duration"] > 0:
                break
    else:
        want = {b"TIT2", b"TPE1", b"TPE2", b"TALB", b"TLEN"}
        skip_big = {b"APIC", b"PIC", b"GEOB", b"PRIV"}
        while pos + 10 <= end:
            f.seek(pos)
            fhdr = f.read(10)
            if len(fhdr) < 10 or fhdr[0] == 0:
                break
            fid = fhdr[:4]
            size_bytes = fhdr[4:8]
            frame_flag2 = fhdr[9]
            if ver_major == 4:
                synch_size = _synchsafe_to_int(size_bytes)
                raw_size = struct.unpack(">I", size_bytes)[0]
                fsize = synch_size
                if synch_size != raw_size:
                    nxt_s = pos + 10 + synch_size
                    nxt_r = pos + 10 + raw_size
                    s_ok = nxt_s == end
                    if not s_ok and nxt_s + 4 <= end:
                        f.seek(nxt_s)
                        peek = f.read(4)
                        s_ok = len(peek) == 4 and (
                            peek[0] == 0 or bool(_VALID_FRAME_ID_RE.match(peek))
                        )
                    r_ok = nxt_r == end
                    if not r_ok and nxt_r + 4 <= end:
                        f.seek(nxt_r)
                        peek = f.read(4)
                        r_ok = len(peek) == 4 and (
                            peek[0] == 0 or bool(_VALID_FRAME_ID_RE.match(peek))
                        )
                    if not s_ok and r_ok:
                        fsize = raw_size
            else:
                fsize = struct.unpack(">I", size_bytes)[0]

            pos += 10
            if fsize <= 0 or pos + fsize > end:
                break
            if fid in want and fid not in skip_big and fsize <= 65536:
                f.seek(pos)
                payload = f.read(fsize)
                if ver_major == 4:
                    if frame_flag2 & 0x02:
                        payload = _deunsync(payload)
                    if frame_flag2 & 0x01:
                        if len(payload) <= 4:
                            pos += fsize
                            continue
                        payload = payload[4:]
                if len(payload) > 1:
                    if fid == b"TIT2" and not meta["name"]:
                        meta["name"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TPE1" and not meta["singer"]:
                        meta["singer"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TPE2" and not fallback_artist:
                        fallback_artist = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TALB" and not meta["album"]:
                        meta["album"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TLEN" and meta["duration"] <= 0:
                        val = _decode_id3_text(payload[1:], payload[0])
                        if val.isdigit():
                            meta["duration"] = int(round(int(val) / 1000))
            pos += fsize
            if meta["name"] and meta["singer"] and meta["album"] and meta["duration"] > 0:
                break

    if not meta["singer"] and fallback_artist:
        meta["singer"] = fallback_artist


def _read_id3v2_from_stream(f, meta: dict, include_cover: bool) -> int:
    """If stream starts with ID3v2, parse it and return audio start offset; otherwise 0."""
    f.seek(0)
    head = f.read(10)
    if len(head) < 10 or head[:3] != b"ID3":
        return 0
    ver_major = head[3]
    tag_flags = head[5]
    tag_size = _synchsafe_to_int(head[6:10])
    audio_start = 10 + tag_size + (10 if (tag_flags & 0x10) else 0)
    if tag_size <= 0:
        return audio_start
    if not include_cover and tag_size > 256 * 1024 and not (tag_flags & 0x80):
        _read_id3v2_metadata_streaming(f, ver_major, tag_flags, tag_size, meta)
        return audio_start
    read_cap = MAX_TAG_READ_BYTES if include_cover else min(tag_size, 256 * 1024)
    raw_tag = f.read(min(tag_size, read_cap))
    _parse_id3v2_bytes(raw_tag, ver_major, tag_flags, meta, include_cover)
    return audio_start


def _read_apev2_fallback(f, file_size: int, meta: dict, include_cover: bool) -> None:
    """Parse tail APEv2 tags (Title, Artist, Album, and Cover Art (Front)/(Other))."""
    need_text = not (meta["name"] and meta["singer"] and meta["album"])
    need_cover = include_cover and not meta["cover"]
    if (not need_text and not need_cover) or file_size < 32:
        return
    try:
        footer_pos = -1
        footer = b""
        for offset in (32, 160):
            if file_size < offset:
                continue
            f.seek(file_size - offset)
            cand = f.read(32)
            if len(cand) == 32 and cand[:8] == b"APETAGEX":
                footer_pos = file_size - offset
                footer = cand
                break
        if footer_pos < 0:
            return
        version, tag_size, item_count, _flags = struct.unpack("<IIII", footer[8:24])
        if version not in (1000, 2000) or tag_size < 32 or tag_size > MAX_TAG_READ_BYTES:
            return
        items_size = tag_size - 32
        items_start = footer_pos - items_size
        if items_start < 0:
            return
        f.seek(items_start)
        body = f.read(items_size)
        if len(body) < items_size:
            return

        pos = 0
        best_cover = ""
        is_front = False
        for _ in range(min(item_count, 256)):
            if pos + 8 > len(body):
                break
            val_len, item_flags = struct.unpack("<II", body[pos : pos + 8])
            pos += 8
            key_end = body.find(b"\x00", pos)
            if key_end == -1 or key_end + 1 + val_len > len(body):
                break
            key = body[pos:key_end].decode("ascii", errors="ignore").strip().lower()
            pos = key_end + 1
            val = body[pos : pos + val_len]
            pos += val_len
            is_binary = ((item_flags >> 1) & 0x3) == 1
            if not is_binary:
                text = val.decode("utf-8", errors="replace").replace("\x00", " / ").strip()
                if not text:
                    continue
                if key == "title" and not meta["name"]:
                    meta["name"] = text
                elif key in ("artist", "album artist", "albumartist") and not meta["singer"]:
                    meta["singer"] = text
                elif key == "album" and not meta["album"]:
                    meta["album"] = text
            elif include_cover and not meta["cover"] and key in ("cover art (front)", "cover art (other)"):
                nul = val.find(b"\x00")
                img = val[nul + 1 :] if nul != -1 else val
                magic = _find_image_magic(img, limit=256)
                if magic != -1 and not _detect_image_mime(img):
                    img = img[magic:]
                encoded = _encode_cover(img)
                if encoded and (not best_cover or (key == "cover art (front)" and not is_front)):
                    best_cover = encoded
                    is_front = key == "cover art (front)"
        if include_cover and best_cover and not meta["cover"]:
            meta["cover"] = best_cover
    except Exception:
        pass


def _read_id3v1_fallback(f, file_size: int, meta: dict) -> None:
    if (meta["name"] and meta["singer"] and meta["album"]) or file_size < 128:
        return
    f.seek(file_size - 128)
    v1 = f.read(128)
    if len(v1) == 128 and v1[:3] == b"TAG":
        if not meta["name"]:
            meta["name"] = v1[3:33].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()
        if not meta["singer"]:
            meta["singer"] = v1[33:63].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()
        if not meta["album"]:
            meta["album"] = v1[63:93].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()


_MP3_BITRATES_V1_L3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
_MP3_BITRATES_V2_L3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
_MP3_SAMPLERATES = {
    3: (44100, 48000, 32000),
    2: (22050, 24000, 16000),
    0: (11025, 12000, 8000),
}


def _estimate_mp3_duration(f, audio_start: int, file_size: int) -> int:
    try:
        f.seek(audio_start)
        chunk = f.read(16384)
        idx = 0
        end = len(chunk) - 4
        while idx < end:
            if chunk[idx] == 0xFF and (chunk[idx + 1] & 0xE0) == 0xE0:
                hdr = struct.unpack(">I", chunk[idx : idx + 4])[0]
                ver = (hdr >> 19) & 0x3
                layer = (hdr >> 17) & 0x3
                br_idx = (hdr >> 12) & 0xF
                sr_idx = (hdr >> 10) & 0x3
                if ver in _MP3_SAMPLERATES and layer == 1 and 0 < br_idx < 15 and sr_idx < 3:
                    sr = _MP3_SAMPLERATES[ver][sr_idx]
                    spf = 1152 if ver == 3 else 576
                    channel_mode = (hdr >> 6) & 0x3
                    side_len = (
                        (17 if channel_mode == 3 else 32)
                        if ver == 3
                        else (9 if channel_mode == 3 else 17)
                    )
                    xing_pos = idx + 4 + side_len
                    if xing_pos + 12 <= len(chunk) and chunk[xing_pos : xing_pos + 4] in (
                        b"Xing",
                        b"Info",
                    ):
                        flags = struct.unpack(">I", chunk[xing_pos + 4 : xing_pos + 8])[0]
                        if flags & 0x1:
                            frames = struct.unpack(">I", chunk[xing_pos + 8 : xing_pos + 12])[0]
                            if frames > 0 and sr > 0:
                                return int(round(frames * spf / sr))
                    br_kbps = (_MP3_BITRATES_V1_L3 if ver == 3 else _MP3_BITRATES_V2_L3)[br_idx]
                    audio_bytes = max(0, file_size - (audio_start + idx))
                    if br_kbps > 0:
                        return int(round((audio_bytes * 8) / (br_kbps * 1000)))
            idx += 1
    except Exception:
        pass
    return 0


def _has_valid_mpeg_sync(f, audio_start: int) -> bool:
    """Verify a real MPEG Layer I/II/III audio frame header exists within 64 KB."""
    try:
        f.seek(audio_start)
        chunk = f.read(65536)
        end = len(chunk) - 4
        idx = 0
        while idx <= end:
            if chunk[idx] == 0xFF and (chunk[idx + 1] & 0xE0) == 0xE0:
                hdr = struct.unpack(">I", chunk[idx : idx + 4])[0]
                ver = (hdr >> 19) & 0x3
                layer = (hdr >> 17) & 0x3
                br_idx = (hdr >> 12) & 0xF
                sr_idx = (hdr >> 10) & 0x3
                if ver in _MP3_SAMPLERATES and layer in (1, 2, 3) and 0 < br_idx < 15 and sr_idx < 3:
                    return True
            idx += 1
    except Exception:
        pass
    return False


def _has_valid_aac_header(f, audio_start: int) -> bool:
    """Verify ADTS sync or ADIF magic after optional ID3v2 tag."""
    try:
        f.seek(audio_start)
        chunk = f.read(4096)
        if chunk.startswith(b"ADIF"):
            return True
        end = len(chunk) - 7
        for i in range(max(0, end + 1)):
            if chunk[i] == 0xFF and (chunk[i + 1] & 0xF6) == 0xF0:
                sr_idx = (chunk[i + 2] >> 2) & 0xF
                frame_len = ((chunk[i + 3] & 0x3) << 11) | (chunk[i + 4] << 3) | (chunk[i + 5] >> 5)
                if sr_idx < 13 and frame_len >= 7:
                    return True
    except Exception:
        pass
    return False


def _inspect_mp4_tracks(f, start: int, end: int, flags: dict, depth: int = 0) -> None:
    if depth > 8:
        return
    pos = start
    containers = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"udta", b"ilst"}
    while pos + 8 <= end:
        f.seek(pos)
        hdr = f.read(8)
        if len(hdr) < 8:
            break
        size, atom = struct.unpack(">I4s", hdr)
        header_len = 8
        if size == 1:
            ext = f.read(8)
            if len(ext) < 8:
                break
            size = struct.unpack(">Q", ext)[0]
            header_len = 16
        elif size == 0:
            size = end - pos
        if size < header_len or pos + size > end:
            break
        body_start = pos + header_len
        body_end = pos + size

        if atom == b"hdlr" and body_end - body_start >= 12:
            f.seek(body_start + 8)
            htype = f.read(4)
            if htype == b"vide":
                flags["video"] = True
            elif htype == b"soun":
                flags["sound"] = True
        elif atom == b"stsd" and body_end - body_start >= 16:
            f.seek(body_start)
            sub = f.read(min(body_end - body_start, 256))
            for codec in (b"mp4a", b"alac"):
                if codec in sub:
                    flags["audio_codec"] = True
            if b"drms" in sub:
                flags["drm"] = True
        elif atom == b"meta":
            _inspect_mp4_tracks(f, body_start + 4, body_end, flags, depth + 1)
        elif atom in containers:
            _inspect_mp4_tracks(f, body_start, body_end, flags, depth + 1)
        pos = body_end


def _parse_mp3(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        file_size = path.stat().st_size
        with open(path, "rb") as f:
            audio_start = _read_id3v2_from_stream(f, meta, include_cover)
            if not _has_valid_mpeg_sync(f, audio_start):
                return meta
            meta["valid"] = True
            _read_apev2_fallback(f, file_size, meta, include_cover)
            _read_id3v1_fallback(f, file_size, meta)
            if meta["duration"] <= 0:
                meta["duration"] = _estimate_mp3_duration(f, audio_start, file_size)
    except Exception:
        pass
    return meta


def _parse_aac(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        file_size = path.stat().st_size
        with open(path, "rb") as f:
            audio_start = _read_id3v2_from_stream(f, meta, include_cover)
            if not _has_valid_aac_header(f, audio_start):
                return meta
            meta["valid"] = True
            _read_apev2_fallback(f, file_size, meta, include_cover)
            _read_id3v1_fallback(f, file_size, meta)
    except Exception:
        pass
    return meta


def _parse_vorbis_comment_block(data: bytes, meta: dict, include_cover: bool = True) -> None:
    pos = 0
    if len(data) < 8:
        return
    vendor_len = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4 + vendor_len
    if pos + 4 > len(data):
        return
    count = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4
    fallback_artist = ""
    for _ in range(min(count, 512)):
        if pos + 4 > len(data):
            break
        entry_len = struct.unpack("<I", data[pos : pos + 4])[0]
        pos += 4
        if pos + entry_len > len(data):
            break
        entry = data[pos : pos + entry_len]
        pos += entry_len
        eq = entry.find(b"=")
        if eq <= 0:
            continue
        key = entry[:eq].decode("ascii", errors="ignore").upper()
        if key == "METADATA_BLOCK_PICTURE":
            if include_cover and not meta["cover"]:
                try:
                    pic_bytes = base64.b64decode(entry[eq + 1 :])
                    meta["cover"] = _parse_flac_picture(pic_bytes)
                except Exception:
                    pass
            continue
        val = entry[eq + 1 :].decode("utf-8", errors="replace").strip()
        if not val:
            continue
        if key == "TITLE" and not meta["name"]:
            meta["name"] = val
        elif key == "ARTIST" and not meta["singer"]:
            meta["singer"] = val
        elif key == "ALBUMARTIST" and not fallback_artist:
            fallback_artist = val
        elif key == "ALBUM" and not meta["album"]:
            meta["album"] = val
    if not meta["singer"] and fallback_artist:
        meta["singer"] = fallback_artist


def _parse_flac_picture(data: bytes) -> str:
    try:
        pos = 4  # picture type
        if pos + 4 > len(data):
            return ""
        mime_len = struct.unpack(">I", data[pos : pos + 4])[0]
        pos += 4
        if pos + mime_len > len(data):
            return ""
        mime = data[pos : pos + mime_len].decode("latin-1", errors="ignore").lower()
        pos += mime_len
        if pos + 4 > len(data):
            return ""
        desc_len = struct.unpack(">I", data[pos : pos + 4])[0]
        pos += 4 + desc_len + 16  # skip width/height/depth/colors
        if pos + 4 > len(data):
            return ""
        pic_len = struct.unpack(">I", data[pos : pos + 4])[0]
        pos += 4
        if pic_len <= 0 or pos + pic_len > len(data):
            return ""
        return _encode_cover(data[pos : pos + pic_len], mime)
    except Exception:
        return ""


def _parse_flac(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        with open(path, "rb") as f:
            magic = f.read(4)
            if magic[:3] == b"ID3":
                # Handle non-standard FLAC files with a prepended ID3v2 tag
                audio_start = _read_id3v2_from_stream(f, meta, include_cover)
                f.seek(audio_start)
                probe = f.read(4096)
                flac_idx = probe.find(b"fLaC")
                if flac_idx == -1:
                    return meta
                f.seek(audio_start + flac_idx + 4)
            elif magic != b"fLaC":
                return meta

            best_pic_type = -1
            best_cover = ""
            while True:
                hdr = f.read(4)
                if len(hdr) < 4:
                    break
                is_last = bool(hdr[0] & 0x80)
                block_type = hdr[0] & 0x7F
                length = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3]
                if block_type == 0 and length >= 18:  # STREAMINFO
                    data = f.read(length)
                    if len(data) >= 18:
                        val = int.from_bytes(data[10:18], "big")
                        sample_rate = (val >> 44) & 0xFFFFF
                        total_samples = val & 0xFFFFFFFFF
                        if sample_rate > 0:
                            meta["valid"] = True
                        if sample_rate > 0 and total_samples > 0:
                            meta["duration"] = int(round(total_samples / sample_rate))
                elif block_type == 4 and length <= MAX_TAG_READ_BYTES:  # VORBIS_COMMENT
                    _parse_vorbis_comment_block(f.read(length), meta, include_cover=include_cover)
                elif (
                    block_type == 6
                    and include_cover
                    and best_pic_type != 3
                    and length <= MAX_COVER_BYTES + 4096
                ):  # PICTURE
                    pic_data = f.read(length)
                    pic_type = struct.unpack(">I", pic_data[:4])[0] if len(pic_data) >= 4 else 0
                    encoded = _parse_flac_picture(pic_data)
                    if encoded and (not best_cover or pic_type == 3):
                        best_pic_type, best_cover = pic_type, encoded
                else:
                    f.seek(length, os.SEEK_CUR)
                if is_last:
                    break
            if include_cover and best_cover and not meta["cover"]:
                meta["cover"] = best_cover
            if include_cover and not meta["cover"]:
                f.seek(0, os.SEEK_END)
                _read_apev2_fallback(f, f.tell(), meta, include_cover)
    except Exception:
        pass
    return meta


def _parse_mp4_atoms(
    f, start: int, end: int, meta: dict, include_cover: bool, depth: int = 0
) -> None:
    if depth > 8:
        return
    pos = start
    containers = {b"moov", b"udta", b"ilst"}
    while pos + 8 <= end:
        f.seek(pos)
        hdr = f.read(8)
        if len(hdr) < 8:
            break
        size, atom = struct.unpack(">I4s", hdr)
        header_len = 8
        if size == 1:
            ext = f.read(8)
            if len(ext) < 8:
                break
            size = struct.unpack(">Q", ext)[0]
            header_len = 16
        elif size == 0:
            size = end - pos
        if size < header_len or pos + size > end:
            break
        body_start = pos + header_len
        body_end = pos + size

        if atom == b"mvhd" and meta["duration"] <= 0:
            f.seek(body_start)
            ver = f.read(1)
            if ver == b"\x00":
                f.seek(body_start + 12)
                ts, dur = struct.unpack(">II", f.read(8))
                if ts > 0:
                    meta["duration"] = int(round(dur / ts))
            elif ver == b"\x01":
                f.seek(body_start + 20)
                ts, dur = struct.unpack(">IQ", f.read(12))
                if ts > 0:
                    meta["duration"] = int(round(dur / ts))
        elif atom == b"meta":
            _parse_mp4_atoms(f, body_start + 4, body_end, meta, include_cover, depth + 1)
        elif atom in containers:
            _parse_mp4_atoms(f, body_start, body_end, meta, include_cover, depth + 1)
        elif atom == b"covr":
            if include_cover and not meta["cover"]:
                f.seek(body_start)
                sub_size = min(body_end - body_start, MAX_COVER_BYTES + 1024)
                sub = f.read(sub_size)
                if len(sub) >= 16 and sub[4:8] == b"data":
                    d_size = struct.unpack(">I", sub[:4])[0]
                    d_type = struct.unpack(">I", sub[8:12])[0]
                    payload = sub[16 : min(len(sub), d_size)]
                    mime = (
                        "image/png"
                        if d_type == 14
                        else "image/bmp"
                        if d_type == 27
                        else "image/jpeg"
                    )
                    meta["cover"] = _encode_cover(payload, mime)
        elif atom in (b"\xa9nam", b"\xa9ART", b"aART", b"\xa9alb"):
            f.seek(body_start)
            sub = f.read(min(body_end - body_start, 8192))
            if len(sub) >= 16 and sub[4:8] == b"data":
                d_size = struct.unpack(">I", sub[:4])[0]
                text = sub[16 : min(len(sub), d_size)].decode("utf-8", errors="replace").strip()
                if text:
                    if atom == b"\xa9nam" and not meta["name"]:
                        meta["name"] = text
                    elif atom == b"\xa9ART" and not meta["singer"]:
                        meta["singer"] = text
                    elif atom == b"aART" and not meta["singer"]:
                        meta["singer"] = text
                    elif atom == b"\xa9alb" and not meta["album"]:
                        meta["album"] = text
        pos = body_end


def _parse_mp4(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        file_size = path.stat().st_size
        with open(path, "rb") as f:
            head = f.read(12)
            if len(head) < 8 or head[4:8] not in (b"ftyp", b"moov", b"free", b"skip", b"mdat", b"wide"):
                return meta
            flags = {"video": False, "sound": False, "audio_codec": False, "drm": False}
            _inspect_mp4_tracks(f, 0, file_size, flags)
            if flags["drm"] or not flags["audio_codec"]:
                return meta
            if flags["video"] and not flags["sound"]:
                return meta
            meta["valid"] = True
            _parse_mp4_atoms(f, 0, file_size, meta, include_cover=include_cover)
    except Exception:
        pass
    return meta


def _iter_ogg_packets(f, max_bytes: int, max_packets: int = 3):
    """Yield complete Ogg logical bitstream packets across page boundaries (stripping OggS headers)."""
    f.seek(0)
    packet_buf = bytearray()
    total_read = 0
    yielded = 0
    while total_read < max_bytes and yielded < max_packets:
        hdr = f.read(27)
        if len(hdr) < 27 or hdr[:4] != b"OggS":
            break
        n_segs = hdr[26]
        lacing = f.read(n_segs)
        if len(lacing) < n_segs:
            break
        page_body_size = sum(lacing)
        if total_read + page_body_size > max_bytes:
            break
        body = f.read(page_body_size)
        if len(body) < page_body_size:
            break
        total_read += 27 + n_segs + page_body_size
        offset = 0
        for seg_len in lacing:
            packet_buf.extend(body[offset : offset + seg_len])
            offset += seg_len
            if seg_len < 255:
                yield bytes(packet_buf)
                packet_buf.clear()
                yielded += 1
                if yielded >= max_packets:
                    return


def _parse_ogg(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        file_size = path.stat().st_size
        sample_rate = 0
        is_vorbis = False
        max_bytes = MAX_TAG_READ_BYTES if include_cover else min(file_size, 65536)
        with open(path, "rb") as f:
            for pkt in _iter_ogg_packets(f, max_bytes, max_packets=3):
                if pkt.startswith(b"\x01vorbis") and len(pkt) >= 16:
                    sample_rate = struct.unpack("<I", pkt[12:16])[0]
                    is_vorbis = sample_rate > 0
                    meta["valid"] = is_vorbis
                elif pkt.startswith(b"\x03vorbis"):
                    _parse_vorbis_comment_block(pkt[7:], meta, include_cover=include_cover)
                    break
                elif pkt.startswith(b"OpusHead") or pkt.startswith(b"\x80theora"):
                    # rodio player links vorbis only (no opus / video codecs)
                    meta["valid"] = False
                    return meta
            if is_vorbis and sample_rate > 0:
                tail_start = max(0, file_size - 65536)
                f.seek(tail_start)
                tail = f.read()
                oggs = tail.rfind(b"OggS")
                if oggs != -1 and oggs + 14 <= len(tail):
                    granule = struct.unpack("<Q", tail[oggs + 6 : oggs + 14])[0]
                    if granule > 0 and granule != 0xFFFFFFFFFFFFFFFF:
                        meta["duration"] = int(round(granule / sample_rate))
    except Exception:
        pass
    return meta


def _parse_wav(path: Path, include_cover: bool = True) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}
    try:
        with open(path, "rb") as f:
            riff = f.read(12)
            if len(riff) < 12 or riff[:4] != b"RIFF" or riff[8:12] != b"WAVE":
                return meta
            audio_format = 0
            byte_rate = 0
            data_size = 0
            while True:
                ch = f.read(8)
                if len(ch) < 8:
                    break
                cid, csize = ch[:4], struct.unpack("<I", ch[4:8])[0]
                if cid == b"fmt " and csize >= 16:
                    fmt = f.read(csize)
                    audio_format = struct.unpack("<H", fmt[0:2])[0]
                    byte_rate = struct.unpack("<I", fmt[8:12])[0]
                elif cid == b"data":
                    data_size = csize
                    f.seek(csize, os.SEEK_CUR)
                elif cid == b"LIST" and csize <= 65536:
                    payload = f.read(csize)
                    if payload[:4] == b"INFO":
                        p = 4
                        while p + 8 <= len(payload):
                            ik, ilen = (
                                payload[p : p + 4],
                                struct.unpack("<I", payload[p + 4 : p + 8])[0],
                            )
                            p += 8
                            val = (
                                payload[p : p + ilen]
                                .rstrip(b"\x00 ")
                                .decode("utf-8", errors="replace")
                                .strip()
                            )
                            p += ilen + (ilen & 1)
                            if ik == b"INAM" and not meta["name"]:
                                meta["name"] = val
                            elif ik == b"IART" and not meta["singer"]:
                                meta["singer"] = val
                            elif ik == b"IPRD" and not meta["album"]:
                                meta["album"] = val
                elif cid in (b"ID3 ", b"id3 ") and csize >= 10:
                    cap = MAX_TAG_READ_BYTES if include_cover else min(csize, 256 * 1024)
                    chunk = f.read(min(csize, cap))
                    if csize > len(chunk):
                        f.seek(csize - len(chunk), os.SEEK_CUR)
                    if chunk[:3] == b"ID3" and len(chunk) >= 10:
                        _parse_id3v2_bytes(chunk[10:], chunk[3], chunk[5], meta, include_cover)
                else:
                    f.seek(csize, os.SEEK_CUR)
                if csize & 1:
                    f.seek(1, os.SEEK_CUR)
            if audio_format in (1, 3, 0xFFFE) and byte_rate > 0 and data_size > 0:
                meta["valid"] = True
                meta["duration"] = int(round(data_size / byte_rate))
    except Exception:
        pass
    return meta


def read_audio_metadata(path: Path, include_cover: bool = True) -> dict:
    """Read title, artist, album, duration (seconds), validity, and optional inline cover art."""
    ext = path.suffix.lower()
    if ext == ".mp3":
        return _parse_mp3(path, include_cover=include_cover)
    if ext == ".flac":
        return _parse_flac(path, include_cover=include_cover)
    if ext == ".m4a":
        return _parse_mp4(path, include_cover=include_cover)
    if ext == ".aac":
        return _parse_aac(path, include_cover=include_cover)
    if ext in (".ogg", ".oga"):
        return _parse_ogg(path, include_cover=include_cover)
    if ext == ".wav":
        return _parse_wav(path, include_cover=include_cover)
    return {"name": "", "singer": "", "album": "", "duration": 0, "cover": "", "valid": False}


def _read_image_file(path: Path) -> str:
    try:
        size = path.stat().st_size
        if 0 < size <= MAX_COVER_BYTES:
            return _encode_cover(path.read_bytes())
    except OSError:
        pass
    return ""


def _find_external_cover(audio_path: Path) -> str:
    """Case-insensitive sibling cover lookup matching real-world music library layouts."""
    folder = audio_path.parent
    stem_lower = audio_path.stem.casefold()
    try:
        images: list[tuple[str, str, int, Path]] = []
        artwork_dirs: list[Path] = []
        with os.scandir(folder) as entries:
            for entry in entries:
                try:
                    if entry.is_symlink():
                        continue
                    name_cf = entry.name.casefold()
                    if entry.is_dir(follow_symlinks=False):
                        if name_cf in ARTWORK_SUBDIRS:
                            artwork_dirs.append(Path(entry.path))
                        continue
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    p = Path(entry.path)
                    ext = p.suffix.lower()
                    if ext in IMAGE_EXTS:
                        size = entry.stat(follow_symlinks=False).st_size
                        if 0 < size <= MAX_COVER_BYTES:
                            images.append((p.stem.casefold(), name_cf, size, p))
                except OSError:
                    continue

        # 1. Exact same stem (<song>.jpg/.png/...)
        for img_stem, _, _, p in images:
            if img_stem == stem_lower:
                encoded = _read_image_file(p)
                if encoded:
                    return encoded

        # 2. Standard folder cover names (case-insensitive)
        for img_stem, _, _, p in images:
            if img_stem in STANDARD_COVER_STEMS or img_stem.startswith("albumart"):
                encoded = _read_image_file(p)
                if encoded:
                    return encoded

        # 3. Artwork/ or Covers/ subdirectory
        for sub in artwork_dirs:
            try:
                with os.scandir(sub) as sub_entries:
                    for entry in sub_entries:
                        if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                            continue
                        p = Path(entry.path)
                        if p.suffix.lower() in IMAGE_EXTS and p.stem.casefold() in STANDARD_COVER_STEMS:
                            encoded = _read_image_file(p)
                            if encoded:
                                return encoded
            except OSError:
                continue

        # 4. Small album folder with 1-3 image files: pick the largest image
        if 1 <= len(images) <= 3:
            images.sort(key=lambda item: item[2], reverse=True)
            encoded = _read_image_file(images[0][3])
            if encoded:
                return encoded
    except OSError:
        pass
    return ""


def _cache_get_path(path: str) -> tuple[bool, str]:
    with _CACHE_LOCK:
        if path in _PATH_HASH_CACHE:
            _PATH_HASH_CACHE.move_to_end(path)
            return True, _PATH_HASH_CACHE[path]
        return False, ""


def _cache_get_uri(h: str) -> str | None:
    with _CACHE_LOCK:
        if h in _HASH_URI_CACHE:
            _HASH_URI_CACHE.move_to_end(h)
            return _HASH_URI_CACHE[h]
        return None


def _cache_put(path: str, uri: str) -> str:
    h = hashlib.sha1(uri.encode("ascii")).hexdigest()[:16] if uri else ""
    with _CACHE_LOCK:
        _PATH_HASH_CACHE[path] = h
        _PATH_HASH_CACHE.move_to_end(path)
        while len(_PATH_HASH_CACHE) > _MAX_PATH_CACHE:
            _PATH_HASH_CACHE.popitem(last=False)
        if h:
            _HASH_URI_CACHE[h] = uri
            _HASH_URI_CACHE.move_to_end(h)
            while len(_HASH_URI_CACHE) > _MAX_URI_CACHE:
                _HASH_URI_CACHE.popitem(last=False)
    return h


def _cover_cache_path() -> Path | None:
    try:
        import decky

        settings_dir = getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", "")
        if settings_dir:
            return Path(settings_dir) / "cover_cache.json"
    except Exception:
        pass
    return None


def _ensure_online_cache_loaded() -> OrderedDict[str, str]:
    global _ONLINE_COVER_CACHE
    with _ONLINE_CACHE_LOCK:
        if _ONLINE_COVER_CACHE is not None:
            return _ONLINE_COVER_CACHE
        cache: OrderedDict[str, str] = OrderedDict()
        p = _cover_cache_path()
        if p is not None and p.is_file():
            try:
                raw = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for k, v in raw.items():
                        if isinstance(k, str) and isinstance(v, str) and v.startswith(("http://", "https://")):
                            cache[k] = v
            except (OSError, ValueError):
                pass
        _ONLINE_COVER_CACHE = cache
        return _ONLINE_COVER_CACHE


def _save_online_cover_cache() -> None:
    p = _cover_cache_path()
    if p is None:
        return
    with _ONLINE_CACHE_LOCK:
        if not _ONLINE_COVER_CACHE:
            return
        snapshot = dict(_ONLINE_COVER_CACHE)
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(snapshot, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, p)
    except OSError:
        pass


def _norm_cmp(text: str) -> str:
    return _NORM_TEXT_RE.sub("", (text or "").casefold())


def _online_cover_key(name: str, singer: str, album: str = "") -> str:
    return f"{_norm_cmp(name)}|{_norm_cmp(singer)}|{_norm_cmp(album)}"


def _clean_search_title(title: str) -> str:
    cleaned = _PAREN_NOISE_RE.sub("", (title or "").strip()).strip()
    return cleaned or (title or "").strip()


def _ncm_pic_url(pic_url: str, size: int = 300) -> str:
    if not isinstance(pic_url, str) or not pic_url.strip():
        return ""
    u = pic_url.strip()
    if u.startswith("http://"):
        u = "https://" + u[7:]
    if not u.startswith("https://"):
        return ""
    sep = "&" if "?" in u else "?"
    if "param=" not in u:
        u = f"{u}{sep}param={size}y{size}"
    return u


def _score_song_match(
    cand_name: str, cand_artist: str, cand_album: str, target_name: str, target_singer: str, target_album: str
) -> int:
    cn, tn = _norm_cmp(cand_name), _norm_cmp(target_name)
    ca, ta = _norm_cmp(cand_artist), _norm_cmp(target_singer)
    cal, tal = _norm_cmp(cand_album), _norm_cmp(target_album)
    score = 0
    if tn and cn:
        if cn == tn:
            score += 60
        elif tn in cn or cn in tn:
            score += 32
    if ta and ca:
        if ta == ca:
            score += 50
        elif ta in ca or ca in ta:
            score += 35
    if tal and cal:
        if tal == cal:
            score += 25
        elif tal in cal or cal in tal:
            score += 12
    lower_cn = (cand_name or "").casefold()
    lower_tn = (target_name or "").casefold()
    for tag in ("remix", "dj", "伴奏", "instrumental", "live"):
        if tag in lower_cn and tag not in lower_tn:
            score -= 15
    return score


def _query_ncm_cover(query: str, target_name: str, target_singer: str, target_album: str) -> str:
    if not query:
        return ""
    try:
        body = urllib.parse.urlencode({"s": query, "type": "1", "limit": "5", "offset": "0"}).encode("utf-8")
        data = net_utils.fetch_json(
            "https://music.163.com/api/cloudsearch/pc",
            timeout=4.5,
            data=body,
            headers={
                "Referer": "https://music.163.com/",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        songs = (data.get("result") or {}).get("songs") or []
        best_url = ""
        best_score = -999
        for song in songs:
            if not isinstance(song, dict):
                continue
            al = song.get("al") or {}
            pic = _ncm_pic_url(al.get("picUrl") or "")
            if not pic:
                continue
            ar = " ".join(
                str(a.get("name") or "") for a in (song.get("ar") or []) if isinstance(a, dict)
            )
            sc = _score_song_match(
                str(song.get("name") or ""),
                ar,
                str(al.get("name") or ""),
                target_name,
                target_singer,
                target_album,
            )
            if sc > best_score:
                best_score = sc
                best_url = pic
        return best_url if best_score >= 20 or (best_url and not target_singer) else ""
    except Exception:
        return ""


def _query_itunes_cover(query: str, target_name: str, target_singer: str, target_album: str) -> str:
    if not query:
        return ""
    try:
        url = (
            "https://itunes.apple.com/search?term="
            + urllib.parse.quote(query)
            + "&entity=song&limit=3"
        )
        data = net_utils.fetch_json(url, timeout=4.5)
        results = data.get("results") or []
        best_url = ""
        best_score = -999
        for item in results:
            if not isinstance(item, dict):
                continue
            art = item.get("artworkUrl100") or ""
            if not isinstance(art, str) or not art.startswith("https://"):
                continue
            pic = art.replace("100x100bb", "300x300bb")
            sc = _score_song_match(
                str(item.get("trackName") or ""),
                str(item.get("artistName") or ""),
                str(item.get("collectionName") or ""),
                target_name,
                target_singer,
                target_album,
            )
            if sc > best_score:
                best_score = sc
                best_url = pic
        return best_url if best_score >= 20 or (best_url and not target_singer) else ""
    except Exception:
        return ""


def _fetch_online_cover_url(name: str, singer: str, album: str = "") -> tuple[str, bool]:
    """Return (cover_url, newly_cached_hit)."""
    clean_name = _clean_search_title(name)
    bare_name = _ANY_PAREN_RE.sub("", clean_name).strip() or clean_name
    eff_singer = (singer or "").strip()
    if not bare_name:
        return "", False

    cache = _ensure_online_cache_loaded()
    key = _online_cover_key(clean_name, eff_singer, album)
    now = time.monotonic()
    with _ONLINE_CACHE_LOCK:
        hit = cache.get(key)
        if hit:
            cache.move_to_end(key)
            return hit, False
        miss_at = _ONLINE_MISS_CACHE.get(key)
        if miss_at is not None and now - miss_at < _MISS_TTL_SECONDS:
            return "", False

    queries: list[str] = []
    q1 = f"{clean_name} {eff_singer}".strip()
    if q1:
        queries.append(q1)
    q2 = f"{bare_name} {eff_singer}".strip()
    if q2 and q2 not in queries:
        queries.append(q2)
    if bare_name and bare_name not in queries:
        queries.append(bare_name)

    found = ""
    for q in queries:
        found = _query_ncm_cover(q, bare_name, eff_singer, album)
        if found:
            break
    if not found:
        for q in queries[:2]:
            found = _query_itunes_cover(q, bare_name, eff_singer, album)
            if found:
                break

    with _ONLINE_CACHE_LOCK:
        if found:
            _ONLINE_MISS_CACHE.pop(key, None)
            cache[key] = found
            cache.move_to_end(key)
            while len(cache) > _MAX_ONLINE_CACHE:
                cache.popitem(last=False)
            return found, True
        _ONLINE_MISS_CACHE[key] = now
        if len(_ONLINE_MISS_CACHE) > 2048:
            cutoff = now - _MISS_TTL_SECONDS
            for k in [mk for mk, mt in _ONLINE_MISS_CACHE.items() if mt < cutoff]:
                _ONLINE_MISS_CACHE.pop(k, None)
    return "", False


def _get_local_covers_sync(paths: list[str]) -> dict:
    covers: dict[str, str] = {}
    mapping: dict[str, str] = {}
    online_pending: list[tuple[str, str, str, str]] = []

    for raw_path in paths[:MAX_COVER_BATCH]:
        if not isinstance(raw_path, str) or not raw_path:
            continue
        hit, h = _cache_get_path(raw_path)
        if hit:
            if not h:
                mapping[raw_path] = ""
                continue
            cached_uri = _cache_get_uri(h)
            if cached_uri is not None:
                mapping[raw_path] = h
                covers[h] = cached_uri
                continue

        if raw_path.startswith("nas://"):
            uri = ""
            name = ""
            singer = ""
            album = ""
            try:
                import nas_client

                uri, name, singer, album = nas_client.find_nas_cover_and_meta(raw_path)
            except Exception:
                uri = ""
            if uri:
                h = _cache_put(raw_path, uri)
                mapping[raw_path] = h
                covers[h] = uri
            elif name:
                online_pending.append((raw_path, name, singer, album))
            else:
                mapping[raw_path] = ""
            continue

        p = Path(raw_path)
        uri = ""
        name = ""
        singer = ""
        album = ""
        try:
            if p.is_file() and not p.is_symlink() and p.suffix.lower() in SUPPORTED:
                meta = read_audio_metadata(p, include_cover=True)
                uri = meta["cover"] or _find_external_cover(p)
                if not uri:
                    name, singer = infer_artist_title_from_stem(
                        p.stem, meta.get("name", ""), meta.get("singer", "")
                    )
                    album = meta.get("album", "")
        except OSError:
            uri = ""

        if uri:
            h = _cache_put(raw_path, uri)
            mapping[raw_path] = h
            covers[h] = uri
        elif name:
            online_pending.append((raw_path, name, singer, album))
        else:
            h = _cache_put(raw_path, "")
            mapping[raw_path] = h

    if online_pending:
        dirty = False
        with ThreadPoolExecutor(max_workers=min(4, len(online_pending))) as pool:
            futures = [
                (raw_path, pool.submit(_fetch_online_cover_url, name, singer, album))
                for raw_path, name, singer, album in online_pending
            ]
            for raw_path, fut in futures:
                try:
                    uri, is_new = fut.result(timeout=8.0)
                    if is_new:
                        dirty = True
                except Exception:
                    uri = ""
                h = _cache_put(raw_path, uri)
                mapping[raw_path] = h
                if h:
                    covers[h] = uri
        if dirty:
            _save_online_cover_cache()

    return {"covers": covers, "map": mapping}


async def get_local_covers(paths: list[str]) -> dict:
    """Resolve and deduplicate local album artwork on demand for visible UI items."""
    if not isinstance(paths, list):
        return {"covers": {}, "map": {}}
    return await asyncio.to_thread(_get_local_covers_sync, paths)


def _decode_id3_full_text(data: bytes, encoding: int) -> str:
    """Decode multiline ID3 text frames (USLT/TXXX) without stripping internal newlines."""
    if not data:
        return ""
    try:
        if encoding == 0:
            raw = data.rstrip(b"\x00")
            for codec in ("utf-8", "gb18030", "latin-1"):
                try:
                    return raw.decode(codec).strip()
                except UnicodeDecodeError:
                    continue
        if encoding == 1:
            return data.decode("utf-16", errors="replace").rstrip("\x00").strip()
        if encoding == 2:
            return data.decode("utf-16-be", errors="replace").rstrip("\x00").strip()
        if encoding == 3:
            return data.rstrip(b"\x00").decode("utf-8", errors="replace").strip()
    except Exception:
        return ""
    return ""


def _skip_id3_null_term(data: bytes, start: int, encoding: int) -> int:
    if encoding in (1, 2):
        p = start
        while p + 1 < len(data):
            if data[p] == 0 and data[p + 1] == 0:
                return p + 2
            p += 2
        return -1
    idx = data.find(b"\x00", start)
    return (idx + 1) if idx != -1 else -1


def _decode_uslt_frame(payload: bytes) -> str:
    if len(payload) < 5:
        return ""
    enc = payload[0]
    body_start = _skip_id3_null_term(payload, 4, enc)  # skip enc + 3-byte language + desc
    if body_start < 0 or body_start >= len(payload):
        return ""
    return _decode_id3_full_text(payload[body_start:], enc)


def _decode_sylt_frame(payload: bytes) -> str:
    if len(payload) < 7:
        return ""
    enc = payload[0]
    time_fmt = payload[4]
    if time_fmt != 2:  # 2 = milliseconds
        return ""
    pos = _skip_id3_null_term(payload, 6, enc)  # skip enc + lang + time_fmt + content_type + desc
    if pos < 0:
        return ""
    lines: list[str] = []
    while pos < len(payload):
        end = _skip_id3_null_term(payload, pos, enc)
        if end < 0 or end + 4 > len(payload):
            break
        raw_text = payload[pos : end - (2 if enc in (1, 2) else 1)]
        t_ms = struct.unpack(">I", payload[end : end + 4])[0]
        pos = end + 4
        text = _decode_id3_full_text(raw_text, enc).replace("\r", " ").replace("\n", " ").strip()
        if text:
            mins, rem = divmod(t_ms, 60000)
            secs, ms = divmod(rem, 1000)
            lines.append(f"[{mins:02d}:{secs:02d}.{ms:03d}]{text}")
    return "\n".join(lines)


def _pick_better_lyric(current: str, candidate: str) -> str:
    cand = candidate.strip()
    if not cand:
        return current
    if not current:
        return cand
    cur_synced = bool(_LRC_TIME_RE.search(current))
    cand_synced = bool(_LRC_TIME_RE.search(cand))
    if cand_synced and not cur_synced:
        return cand
    return current


def _extract_id3v2_lyric_bytes(raw_tag: bytes, ver_major: int, tag_flags: int) -> str:
    if not raw_tag:
        return ""
    if (tag_flags & 0x80) and ver_major in (2, 3):
        raw_tag = _deunsync(raw_tag)
    pos = 0
    if (tag_flags & 0x40) and ver_major in (3, 4) and len(raw_tag) >= 4:
        ext_size = (
            _synchsafe_to_int(raw_tag[:4])
            if ver_major == 4
            else struct.unpack(">I", raw_tag[:4])[0]
        )
        pos = max(4, ext_size if ver_major == 4 else ext_size + 4)

    best = ""
    total = len(raw_tag)
    if ver_major == 2:
        while pos + 6 <= total:
            fid = raw_tag[pos : pos + 3]
            if fid[0] == 0:
                break
            fsize = (raw_tag[pos + 3] << 16) | (raw_tag[pos + 4] << 8) | raw_tag[pos + 5]
            pos += 6
            if fsize <= 0 or pos + fsize > total:
                break
            payload = raw_tag[pos : pos + fsize]
            pos += fsize
            if fid == b"ULT":
                best = _pick_better_lyric(best, _decode_uslt_frame(payload))
    else:
        while pos + 10 <= total:
            fid = raw_tag[pos : pos + 4]
            if fid[0] == 0:
                break
            size_bytes = raw_tag[pos + 4 : pos + 8]
            frame_flag2 = raw_tag[pos + 9]
            fsize = (
                _synchsafe_to_int(size_bytes)
                if ver_major == 4
                else struct.unpack(">I", size_bytes)[0]
            )
            if ver_major == 4:
                raw_size = struct.unpack(">I", size_bytes)[0]
                if fsize != raw_size:
                    nxt_s = pos + 10 + fsize
                    nxt_r = pos + 10 + raw_size
                    s_ok = nxt_s == total or (
                        nxt_s + 4 <= total
                        and (raw_tag[nxt_s] == 0 or _VALID_FRAME_ID_RE.match(raw_tag[nxt_s : nxt_s + 4]))
                    )
                    r_ok = nxt_r <= total and (
                        nxt_r == total
                        or (
                            nxt_r + 4 <= total
                            and (raw_tag[nxt_r] == 0 or _VALID_FRAME_ID_RE.match(raw_tag[nxt_r : nxt_r + 4]))
                        )
                    )
                    if not s_ok and r_ok:
                        fsize = raw_size
            pos += 10
            if fsize <= 0 or pos + fsize > total:
                break
            payload = raw_tag[pos : pos + fsize]
            pos += fsize
            if fid not in (b"USLT", b"SYLT", b"TXXX"):
                continue
            if ver_major == 4:
                if frame_flag2 & 0x02:
                    payload = _deunsync(payload)
                if frame_flag2 & 0x01:
                    if len(payload) <= 4:
                        continue
                    payload = payload[4:]
            if fid == b"SYLT":
                best = _pick_better_lyric(best, _decode_sylt_frame(payload))
            elif fid == b"USLT":
                best = _pick_better_lyric(best, _decode_uslt_frame(payload))
            elif fid == b"TXXX" and len(payload) > 2:
                enc = payload[0]
                val_start = _skip_id3_null_term(payload, 1, enc)
                if val_start > 1 and val_start < len(payload):
                    desc = _decode_id3_full_text(payload[1 : val_start - (2 if enc in (1, 2) else 1)], enc).lower()
                    if desc in ("lyrics", "lyric", "unsyncedlyrics", "syncedlyrics"):
                        best = _pick_better_lyric(best, _decode_id3_full_text(payload[val_start:], enc))
    return best


def _extract_vorbis_lyric(data: bytes) -> str:
    pos = 0
    if len(data) < 8:
        return ""
    vendor_len = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4 + vendor_len
    if pos + 4 > len(data):
        return ""
    count = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4
    best = ""
    for _ in range(min(count, 512)):
        if pos + 4 > len(data):
            break
        entry_len = struct.unpack("<I", data[pos : pos + 4])[0]
        pos += 4
        if pos + entry_len > len(data):
            break
        entry = data[pos : pos + entry_len]
        pos += entry_len
        eq = entry.find(b"=")
        if eq <= 0:
            continue
        key = entry[:eq].decode("ascii", errors="ignore").upper()
        if key in ("SYNCEDLYRICS", "LYRICS", "UNSYNCEDLYRICS", "LYRIC"):
            val = entry[eq + 1 :].decode("utf-8", errors="replace").strip()
            best = _pick_better_lyric(best, val)
    return best


def _extract_mp4_lyric_atoms(f, start: int, end: int, depth: int = 0) -> str:
    if depth > 8:
        return ""
    pos = start
    containers = {b"moov", b"udta", b"ilst"}
    while pos + 8 <= end:
        f.seek(pos)
        hdr = f.read(8)
        if len(hdr) < 8:
            break
        size, atom = struct.unpack(">I4s", hdr)
        header_len = 8
        if size == 1:
            ext = f.read(8)
            if len(ext) < 8:
                break
            size = struct.unpack(">Q", ext)[0]
            header_len = 16
        elif size == 0:
            size = end - pos
        if size < header_len or pos + size > end:
            break
        body_start = pos + header_len
        body_end = pos + size
        if atom == b"meta":
            found = _extract_mp4_lyric_atoms(f, body_start + 4, body_end, depth + 1)
            if found:
                return found
        elif atom in containers:
            found = _extract_mp4_lyric_atoms(f, body_start, body_end, depth + 1)
            if found:
                return found
        elif atom == b"\xa9lyr":
            f.seek(body_start)
            sub = f.read(min(body_end - body_start, 256 * 1024))
            if len(sub) >= 16 and sub[4:8] == b"data":
                d_size = struct.unpack(">I", sub[:4])[0]
                return sub[16 : min(len(sub), d_size)].decode("utf-8", errors="replace").strip()
        pos = body_end
    return ""


def _extract_embedded_lyric(path: Path) -> str:
    ext = path.suffix.lower()
    try:
        with open(path, "rb") as f:
            if ext in (".mp3", ".aac"):
                head = f.read(10)
                if len(head) == 10 and head[:3] == b"ID3":
                    tag_size = _synchsafe_to_int(head[6:10])
                    raw_tag = f.read(min(tag_size, MAX_TAG_READ_BYTES))
                    return _extract_id3v2_lyric_bytes(raw_tag, head[3], head[5])
            elif ext == ".flac":
                best = ""
                magic = f.read(4)
                if magic[:3] == b"ID3":
                    f.seek(0)
                    head = f.read(10)
                    if len(head) == 10:
                        tag_size = _synchsafe_to_int(head[6:10])
                        raw_tag = f.read(min(tag_size, MAX_TAG_READ_BYTES))
                        best = _extract_id3v2_lyric_bytes(raw_tag, head[3], head[5])
                        audio_start = 10 + tag_size + (10 if (head[5] & 0x10) else 0)
                        f.seek(audio_start)
                        probe = f.read(4096)
                        flac_idx = probe.find(b"fLaC")
                        if flac_idx == -1:
                            return best
                        f.seek(audio_start + flac_idx + 4)
                elif magic != b"fLaC":
                    return ""
                while True:
                    hdr = f.read(4)
                    if len(hdr) < 4:
                        break
                    is_last = bool(hdr[0] & 0x80)
                    block_type = hdr[0] & 0x7F
                    length = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3]
                    if block_type == 4 and length <= MAX_TAG_READ_BYTES:
                        best = _pick_better_lyric(best, _extract_vorbis_lyric(f.read(length)))
                    else:
                        f.seek(length, os.SEEK_CUR)
                    if is_last:
                        break
                return best
            elif ext in (".m4a", ".mp4"):
                file_size = path.stat().st_size
                return _extract_mp4_lyric_atoms(f, 0, file_size)
            elif ext in (".ogg", ".oga"):
                for pkt in _iter_ogg_packets(f, MAX_TAG_READ_BYTES, max_packets=3):
                    if pkt.startswith(b"\x03vorbis"):
                        return _extract_vorbis_lyric(pkt[7:])
                    if pkt.startswith(b"OpusTags"):
                        return _extract_vorbis_lyric(pkt[8:])
            elif ext == ".wav":
                riff = f.read(12)
                if len(riff) == 12 and riff[:4] == b"RIFF" and riff[8:12] == b"WAVE":
                    while True:
                        ch = f.read(8)
                        if len(ch) < 8:
                            break
                        cid, csize = ch[:4], struct.unpack("<I", ch[4:8])[0]
                        if cid in (b"ID3 ", b"id3 ") and csize >= 10:
                            chunk = f.read(min(csize, MAX_TAG_READ_BYTES))
                            if csize > len(chunk):
                                f.seek(csize - len(chunk), os.SEEK_CUR)
                            if chunk[:3] == b"ID3" and len(chunk) >= 10:
                                found = _extract_id3v2_lyric_bytes(chunk[10:], chunk[3], chunk[5])
                                if found:
                                    return found
                        else:
                            f.seek(csize, os.SEEK_CUR)
                        if csize & 1:
                            f.seek(1, os.SEEK_CUR)
    except Exception:
        pass
    return ""


def _plain_to_timed_lines(text: str, duration: int) -> list[dict]:
    cleaned: list[str] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or _LRC_META_RE.match(line) or _PLACEHOLDER_ONLY_RE.match(line):
            continue
        cleaned.append(line)
    if not cleaned:
        return []
    total_ms = int((duration if duration and duration > 0 else 180) * 1000)
    step = total_ms / max(1, len(cleaned))
    return [
        {
            "t_ms": int(round(i * step)),
            "end_ms": int(round((i + 1) * step)),
            "text": line,
        }
        for i, line in enumerate(cleaned)
    ]


def _parse_lrc_text(text: str) -> list[dict]:
    if not text:
        return []
    offset_ms = 0
    m_off = _LRC_OFFSET_RE.search(text)
    if m_off:
        try:
            offset_ms = int(m_off.group(1))
        except ValueError:
            offset_ms = 0

    entries: list[tuple[int, str]] = []
    for raw_line in text.splitlines():
        matches = list(_LRC_TIME_RE.finditer(raw_line))
        if not matches:
            continue
        lyric_text = _LRC_TIME_RE.sub("", raw_line)
        lyric_text = _INLINE_WORD_TIME_RE.sub("", lyric_text).strip()
        if not lyric_text or _PLACEHOLDER_ONLY_RE.match(lyric_text):
            continue
        for m in matches:
            mins = int(m.group(1))
            secs = int(m.group(2))
            frac = m.group(3) or "0"
            if len(frac) == 1:
                ms = int(frac) * 100
            elif len(frac) == 2:
                ms = int(frac) * 10
            else:
                ms = int(frac[:3])
            t_ms = max(0, mins * 60000 + secs * 1000 + ms - offset_ms)
            entries.append((t_ms, lyric_text))
    entries.sort(key=lambda item: item[0])
    merged: list[dict] = []
    for t_ms, line_text in entries:
        if (
            merged
            and merged[-1]["t_ms"] == t_ms
            and not merged[-1].get("tr")
            and merged[-1]["text"] != line_text
            and ":" not in merged[-1]["text"]
            and "：" not in merged[-1]["text"]
            and ":" not in line_text
            and "：" not in line_text
        ):
            merged[-1]["tr"] = line_text
        else:
            merged.append({"t_ms": t_ms, "text": line_text})
    for i in range(len(merged) - 1):
        merged[i]["end_ms"] = merged[i + 1]["t_ms"]
    return merged


parse_lrc_text = _parse_lrc_text


def _find_external_lrc(audio_path: Path) -> Path | None:
    stem_cf = audio_path.stem.casefold()
    stripped_cf = _TRACK_PREFIX_RE.sub("", audio_path.stem).strip().casefold()
    dirs = [audio_path.parent]
    for sub_name in ("lyrics", "lrc", "Lyrics", "LRC"):
        sub = audio_path.parent / sub_name
        if sub.is_dir():
            dirs.append(sub)

    fallback_match: Path | None = None
    for d in dirs:
        try:
            with os.scandir(d) as entries:
                for entry in entries:
                    try:
                        if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                            continue
                        p = Path(entry.path)
                        if p.suffix.lower() != ".lrc":
                            continue
                        e_stem = p.stem.casefold()
                        if e_stem == stem_cf:
                            return p
                        if stripped_cf and e_stem == stripped_cf and fallback_match is None:
                            fallback_match = p
                    except OSError:
                        continue
        except OSError:
            continue
    return fallback_match


def _decode_text_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16", "gb18030", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return ""


def _read_local_lyric_sync(audio_path: str, duration: int = 0) -> dict:
    try:
        p = Path(audio_path)
        plain_fallback = ""

        # 1. External sibling .lrc (case-insensitive, including lyrics/ subfolder)
        lrc_path = _find_external_lrc(p)
        if lrc_path is not None:
            text = _decode_text_bytes(lrc_path.read_bytes()[: 256 * 1024])
            lines = _parse_lrc_text(text)
            if lines:
                return {"word_by_word": False, "synced": True, "lines": lines}
            if text.strip():
                plain_fallback = text

        # 2. Embedded lyrics (ID3v2 USLT/SYLT/TXXX, FLAC/OGG LYRICS, M4A ©lyr, WAV ID3)
        if p.is_file() and not p.is_symlink():
            embedded = _extract_embedded_lyric(p)
            if embedded:
                lines = _parse_lrc_text(embedded)
                if lines:
                    return {"word_by_word": False, "synced": True, "lines": lines}
                if not plain_fallback:
                    plain_fallback = embedded

        if plain_fallback:
            timed = _plain_to_timed_lines(plain_fallback, duration)
            if timed:
                return {"word_by_word": False, "synced": False, "lines": timed}

        return {"word_by_word": False, "synced": False, "lines": []}
    except OSError:
        return {"word_by_word": False, "synced": False, "lines": []}


async def read_local_lyric(audio_path: str, duration: int = 0) -> dict:
    if not isinstance(audio_path, str) or not audio_path:
        return {"word_by_word": False, "synced": False, "lines": []}
    return await asyncio.to_thread(_read_local_lyric_sync, audio_path, int(duration or 0))


_SKIP_DIR_NAMES = {
    "steamapps",
    "compatdata",
    "shadercache",
    "lost+found",
    "$recycle.bin",
    "system volume information",
    "__pycache__",
    "node_modules",
    "homebrew",
    "ventoy",
    "efi",
    "boot",
    "windows",
    "program files",
    "program files (x86)",
    ".trash-1000",
    "trash",
}


def _unescape_mount_path(value: str) -> str:
    return (
        value.replace("\\040", " ")
        .replace("\\011", "\t")
        .replace("\\012", "\n")
        .replace("\\134", "\\")
    )


def _disk_stats(path: str) -> tuple[int, int]:
    try:
        usage = shutil.disk_usage(path)
        return int(usage.total), int(usage.free)
    except OSError:
        return 0, 0


def _resolve_device_label(dev: str, fallback: str) -> str:
    by_label = Path("/dev/disk/by-label")
    if by_label.is_dir():
        try:
            dev_real = os.path.realpath(dev)
            for entry in os.scandir(by_label):
                try:
                    if os.path.realpath(entry.path) == dev_real:
                        return entry.name
                except OSError:
                    continue
        except OSError:
            pass
    return fallback


def _list_storage_devices_sync() -> list[dict]:
    """Discover Steam Deck internal drive, TF/microSD cards, and mounted external volumes."""
    devices: list[dict] = []
    seen_paths: set[str] = set()

    # 1. Internal storage (/home/deck so user chooses Music / Downloads / NAS subfolder manually)
    home = os.environ.get("HOME") or "/home/deck"
    if Path("/home/deck").is_dir():
        home = "/home/deck"
    total, free = _disk_stats(home)
    if Path(home).is_dir():
        devices.append(
            {
                "id": "internal",
                "kind": "internal",
                "label": "",
                "path": home,
                "total_bytes": total,
                "free_bytes": free,
                "mounted": True,
            }
        )
        seen_paths.add(os.path.realpath(home))

    # 2. Parse /proc/mounts for SteamOS microSD (/dev/mmcblk* or /run/media/*) & removable drives
    mounts_file = Path("/proc/mounts")
    if mounts_file.is_file():
        try:
            for line in mounts_file.read_text(encoding="utf-8", errors="ignore").splitlines():
                parts = line.split()
                if len(parts) < 3:
                    continue
                dev, raw_mp, fstype = parts[0], parts[1], parts[2]
                mp = _unescape_mount_path(raw_mp)
                if not mp.startswith(("/run/media/", "/var/run/media/")):
                    continue
                if fstype in ("proc", "sysfs", "devtmpfs", "tmpfs", "squashfs", "overlay", "autofs"):
                    continue
                if not os.path.isdir(mp):
                    continue
                real_mp = os.path.realpath(mp)
                if real_mp in seen_paths:
                    continue
                seen_paths.add(real_mp)
                is_sd = dev.startswith("/dev/mmcblk") or "mmcblk" in os.path.basename(mp).lower()
                raw_label = os.path.basename(mp.rstrip("/")) or "TF"
                label = _resolve_device_label(dev, raw_label) if dev.startswith("/dev/") else raw_label
                total, free = _disk_stats(mp)
                devices.append(
                    {
                        "id": f"sd:{real_mp}" if is_sd else f"ext:{real_mp}",
                        "kind": "sdcard" if is_sd else "external",
                        "label": label,
                        "path": mp,
                        "total_bytes": total,
                        "free_bytes": free,
                        "mounted": True,
                    }
                )
        except OSError:
            pass

    # 3. Fallback scan of /run/media & /run/media/deck in case /proc/mounts was filtered
    for base_str in ("/run/media", "/run/media/deck"):
        base = Path(base_str)
        if not base.is_dir():
            continue
        try:
            for entry in os.scandir(base):
                try:
                    if not entry.is_dir(follow_symlinks=False):
                        continue
                    if entry.name == "deck" and base_str == "/run/media":
                        continue
                    real_mp = os.path.realpath(entry.path)
                    if real_mp in seen_paths:
                        continue
                    # Skip empty unmounted placeholder directories unless they are real mountpoints
                    if not os.path.ismount(entry.path):
                        continue
                    seen_paths.add(real_mp)
                    is_sd = "mmcblk" in entry.name.lower() or entry.name.lower().startswith("sd")
                    total, free = _disk_stats(entry.path)
                    devices.append(
                        {
                            "id": f"sd:{real_mp}" if is_sd else f"ext:{real_mp}",
                            "kind": "sdcard" if is_sd else "external",
                            "label": entry.name,
                            "path": entry.path,
                            "total_bytes": total,
                            "free_bytes": free,
                            "mounted": True,
                        }
                    )
                except OSError:
                    continue
        except OSError:
            pass

    return devices


async def list_storage_devices() -> list[dict]:
    """List Steam Deck internal drive and mounted TF/microSD or external drives."""
    return await asyncio.to_thread(_list_storage_devices_sync)


def _scan(roots: list[str]) -> list[dict]:
    tracks: list[dict] = []
    seen: set[str] = set()
    for raw_root in roots[:MAX_ROOTS]:
        if isinstance(raw_root, str) and raw_root.startswith("nas://"):
            try:
                import nas_client

                nas_tracks = nas_client.scan_nas_root(raw_root, max(0, MAX_TRACKS - len(tracks)))
                for tr in nas_tracks:
                    tid = tr.get("id") or ""
                    if tid and tid not in seen:
                        seen.add(tid)
                        tracks.append(tr)
            except Exception:
                pass
            continue
        root = Path(raw_root).expanduser()
        try:
            root = root.resolve(strict=True)
            if not root.is_dir():
                continue
        except (OSError, RuntimeError):
            continue
        pending = [(root, 0)]
        while pending and len(tracks) < MAX_TRACKS:
            folder, depth = pending.pop()
            if depth > MAX_DEPTH:
                continue
            try:
                with os.scandir(folder) as entries:
                    for entry in entries:
                        try:
                            if entry.is_symlink():
                                continue
                            if entry.is_dir(follow_symlinks=False):
                                dname = entry.name.casefold()
                                # Skip hidden dot-dirs and Steam game folders (steamapps holds thousands of SFX files)
                                if dname.startswith(".") or dname in _SKIP_DIR_NAMES:
                                    continue
                                pending.append((Path(entry.path), depth + 1))
                            elif (
                                not entry.name.startswith(".")
                                and Path(entry.name).suffix.lower() in SUPPORTED
                                and entry.is_file(follow_symlinks=False)
                            ):
                                if entry.stat(follow_symlinks=False).st_size < MIN_AUDIO_BYTES:
                                    continue
                                resolved = Path(entry.path).resolve(strict=True)
                                path = str(resolved)
                                if path in seen:
                                    continue
                                meta = read_audio_metadata(resolved, include_cover=False)
                                if not meta.get("valid"):
                                    continue
                                seen.add(path)
                                inferred_name, inferred_singer = infer_artist_title_from_stem(
                                    resolved.stem, meta.get("name", ""), meta.get("singer", "")
                                )
                                tracks.append(
                                    {
                                        "id": path,
                                        "mid": path,
                                        "name": inferred_name,
                                        "singer": inferred_singer,
                                        "album": meta["album"],
                                        "duration": meta["duration"],
                                        "cover": f"{LOCAL_COVER_PREFIX}{path}",
                                        "vip": False,
                                        "local_path": path,
                                    }
                                )
                        except (OSError, RuntimeError):
                            continue
            except OSError:
                continue
    tracks.sort(key=lambda track: (track["name"].casefold(), track["id"].casefold()))
    return tracks


async def scan_local_library(roots: list[str]) -> list[dict]:
    """Scan user-selected SteamOS paths without following symlinks."""
    if not isinstance(roots, list) or any(not isinstance(item, str) for item in roots):
        return []
    return await asyncio.to_thread(_scan, roots)
