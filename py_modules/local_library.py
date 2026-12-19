"""Local audio library scanner with pure-Python tag, cover art, duration, and .lrc lyric support."""

import asyncio
import base64
import os
import re
import struct
from pathlib import Path

SUPPORTED = {".mp3", ".flac", ".ogg", ".m4a", ".mp4", ".wav"}
COVER_FILENAMES = ("cover.jpg", "cover.jpeg", "cover.png", "cover.webp", "folder.jpg", "folder.png", "front.jpg", "front.png")
MAX_ROOTS = 32
MAX_TRACKS = 10000
MAX_DEPTH = 32
MAX_COVER_BYTES = 384 * 1024  # Cap inline data URI covers to keep Decky IPC snappy
MAX_TAG_READ_BYTES = 2 * 1024 * 1024

_LRC_TIME_RE = re.compile(r"\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]")


def _detect_image_mime(raw: bytes) -> str | None:
    if len(raw) < 12:
        return None
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def _encode_cover(raw: bytes, mime: str | None = None) -> str:
    if not raw or len(raw) > MAX_COVER_BYTES:
        return ""
    detected = _detect_image_mime(raw) or (mime if mime in ("image/jpeg", "image/png", "image/webp") else None)
    if not detected:
        return ""
    return f"data:{detected};base64,{base64.b64encode(raw).decode('ascii')}"


def _decode_id3_text(data: bytes, encoding: int) -> str:
    if not data:
        return ""
    try:
        if encoding == 0:
            return data.split(b"\x00", 1)[0].decode("latin-1", errors="replace").strip()
        if encoding == 1:
            text = data.decode("utf-16", errors="replace")
            return text.split("\x00", 1)[0].strip()
        if encoding == 2:
            text = data.decode("utf-16-be", errors="replace")
            return text.split("\x00", 1)[0].strip()
        if encoding == 3:
            return data.split(b"\x00", 1)[0].decode("utf-8", errors="replace").strip()
    except Exception:
        return ""
    return ""


def _synchsafe_to_int(b: bytes) -> int:
    return ((b[0] & 0x7F) << 21) | ((b[1] & 0x7F) << 14) | ((b[2] & 0x7F) << 7) | (b[3] & 0x7F)


_MP3_BITRATES_V1_L3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
_MP3_BITRATES_V2_L3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
_MP3_SAMPLERATES = {
    3: (44100, 48000, 32000),  # MPEG 1
    2: (22050, 24000, 16000),  # MPEG 2
    0: (11025, 12000, 8000),   # MPEG 2.5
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
                    # Check Xing / Info VBR header for exact frame count
                    channel_mode = (hdr >> 6) & 0x3
                    side_len = (17 if channel_mode == 3 else 32) if ver == 3 else (9 if channel_mode == 3 else 17)
                    xing_pos = idx + 4 + side_len
                    if xing_pos + 12 <= len(chunk) and chunk[xing_pos : xing_pos + 4] in (b"Xing", b"Info"):
                        flags = struct.unpack(">I", chunk[xing_pos + 4 : xing_pos + 8])[0]
                        if flags & 0x1:
                            frames = struct.unpack(">I", chunk[xing_pos + 8 : xing_pos + 12])[0]
                            if frames > 0 and sr > 0:
                                return int(round(frames * spf / sr))
                    # Fallback to CBR bitrate estimation
                    br_kbps = (_MP3_BITRATES_V1_L3 if ver == 3 else _MP3_BITRATES_V2_L3)[br_idx]
                    audio_bytes = max(0, file_size - (audio_start + idx))
                    if br_kbps > 0:
                        return int(round((audio_bytes * 8) / (br_kbps * 1000)))
            idx += 1
    except Exception:
        pass
    return 0


def _parse_mp3(path: Path) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
    try:
        file_size = path.stat().st_size
        with open(path, "rb") as f:
            head = f.read(10)
            audio_start = 0
            if len(head) == 10 and head[:3] == b"ID3":
                ver_major = head[3]
                flags = head[5]
                tag_size = _synchsafe_to_int(head[6:10])
                audio_start = 10 + tag_size + (10 if (flags & 0x10) else 0)
                raw_tag = f.read(min(tag_size, MAX_TAG_READ_BYTES))
                pos = 0
                if flags & 0x40 and len(raw_tag) >= 4:
                    ext_size = _synchsafe_to_int(raw_tag[:4]) if ver_major == 4 else struct.unpack(">I", raw_tag[:4])[0]
                    pos = max(4, ext_size)
                while pos + 10 <= len(raw_tag):
                    fid = raw_tag[pos : pos + 4]
                    if fid[0] == 0:
                        break
                    fsize = (
                        _synchsafe_to_int(raw_tag[pos + 4 : pos + 8])
                        if ver_major == 4
                        else struct.unpack(">I", raw_tag[pos + 4 : pos + 8])[0]
                    )
                    pos += 10
                    if fsize <= 0 or pos + fsize > len(raw_tag):
                        break
                    payload = raw_tag[pos : pos + fsize]
                    pos += fsize
                    if fid == b"TIT2" and len(payload) > 1:
                        meta["name"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TPE1" and len(payload) > 1:
                        meta["singer"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TALB" and len(payload) > 1:
                        meta["album"] = _decode_id3_text(payload[1:], payload[0])
                    elif fid == b"TLEN" and len(payload) > 1:
                        val = _decode_id3_text(payload[1:], payload[0])
                        if val.isdigit():
                            meta["duration"] = int(round(int(val) / 1000))
                    elif fid == b"APIC" and not meta["cover"] and len(payload) > 4:
                        enc = payload[0]
                        mime_end = payload.find(b"\x00", 1)
                        if mime_end != -1:
                            mime = payload[1:mime_end].decode("latin-1", errors="ignore").lower()
                            desc_start = mime_end + 2  # skip null + picture type byte
                            if enc in (1, 2):
                                desc_end = payload.find(b"\x00\x00", desc_start)
                                img_start = (desc_end + 2) if desc_end != -1 else -1
                                if img_start != -1 and img_start < len(payload) and payload[img_start] == 0:
                                    img_start += 1
                            else:
                                desc_end = payload.find(b"\x00", desc_start)
                                img_start = (desc_end + 1) if desc_end != -1 else -1
                            if img_start != -1 and img_start < len(payload):
                                meta["cover"] = _encode_cover(payload[img_start:], mime)

            # ID3v1 fallback for missing text fields
            if (not meta["name"] or not meta["singer"] or not meta["album"]) and file_size >= 128:
                f.seek(file_size - 128)
                v1 = f.read(128)
                if len(v1) == 128 and v1[:3] == b"TAG":
                    if not meta["name"]:
                        meta["name"] = v1[3:33].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()
                    if not meta["singer"]:
                        meta["singer"] = v1[33:63].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()
                    if not meta["album"]:
                        meta["album"] = v1[63:93].rstrip(b"\x00 ").decode("gb18030", errors="replace").strip()

            if meta["duration"] <= 0:
                meta["duration"] = _estimate_mp3_duration(f, audio_start, file_size)
    except Exception:
        pass
    return meta


def _parse_vorbis_comment_block(data: bytes, meta: dict):
    pos = 0
    if len(data) < 8:
        return
    vendor_len = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4 + vendor_len
    if pos + 4 > len(data):
        return
    count = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4
    for _ in range(min(count, 256)):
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
        if key == "METADATA_BLOCK_PICTURE" and not meta["cover"]:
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
        elif key in ("ARTIST", "ALBUMARTIST") and not meta["singer"]:
            meta["singer"] = val
        elif key == "ALBUM" and not meta["album"]:
            meta["album"] = val


def _parse_flac_picture(data: bytes) -> str:
    try:
        pos = 4  # picture type
        if pos + 4 > len(data):
            return ""
        mime_len = struct.unpack(">I", data[pos : pos + 4])[0]
        pos += 4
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


def _parse_flac(path: Path) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
    try:
        with open(path, "rb") as f:
            if f.read(4) != b"fLaC":
                return meta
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
                        val = struct.unpack(">Q", b"\x00\x00" + data[10:18])[0]
                        sample_rate = (val >> 44) & 0xFFFFF
                        total_samples = val & 0xFFFFFFFFF
                        if sample_rate > 0 and total_samples > 0:
                            meta["duration"] = int(round(total_samples / sample_rate))
                elif block_type == 4 and length <= MAX_TAG_READ_BYTES:  # VORBIS_COMMENT
                    _parse_vorbis_comment_block(f.read(length), meta)
                elif block_type == 6 and not meta["cover"] and length <= MAX_COVER_BYTES + 2048:  # PICTURE
                    meta["cover"] = _parse_flac_picture(f.read(length))
                else:
                    f.seek(length, os.SEEK_CUR)
                if is_last:
                    break
    except Exception:
        pass
    return meta


def _parse_mp4_atoms(f, start: int, end: int, meta: dict, depth: int = 0):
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
            _parse_mp4_atoms(f, body_start + 4, body_end, meta, depth + 1)
        elif atom in containers:
            _parse_mp4_atoms(f, body_start, body_end, meta, depth + 1)
        elif atom in (b"\xa9nam", b"\xa9ART", b"\xa9alb", b"covr"):
            f.seek(body_start)
            # Expect child 'data' atom
            sub_size = min(body_end - body_start, MAX_COVER_BYTES + 256)
            sub = f.read(sub_size)
            if len(sub) >= 16 and sub[4:8] == b"data":
                d_size = struct.unpack(">I", sub[:4])[0]
                d_type = struct.unpack(">I", sub[8:12])[0]
                payload = sub[16 : min(len(sub), d_size)]
                if atom == b"covr" and not meta["cover"]:
                    mime = "image/png" if d_type == 14 else "image/jpeg"
                    meta["cover"] = _encode_cover(payload, mime)
                else:
                    text = payload.decode("utf-8", errors="replace").strip()
                    if atom == b"\xa9nam" and not meta["name"]:
                        meta["name"] = text
                    elif atom == b"\xa9ART" and not meta["singer"]:
                        meta["singer"] = text
                    elif atom == b"\xa9alb" and not meta["album"]:
                        meta["album"] = text
        pos = body_end


def _parse_mp4(path: Path) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
    try:
        file_size = path.stat().st_size
        with open(path, "rb") as f:
            _parse_mp4_atoms(f, 0, file_size, meta)
    except Exception:
        pass
    return meta


def _parse_ogg(path: Path) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
    try:
        file_size = path.stat().st_size
        sample_rate = 0
        with open(path, "rb") as f:
            head = f.read(min(file_size, 65536))
            v_idx = head.find(b"\x01vorbis")
            if v_idx != -1 and v_idx + 16 <= len(head):
                sample_rate = struct.unpack("<I", head[v_idx + 12 : v_idx + 16])[0]
            c_idx = head.find(b"\x03vorbis")
            if c_idx != -1:
                _parse_vorbis_comment_block(head[c_idx + 7 :], meta)
            elif head.find(b"OpusHead") != -1:
                sample_rate = 48000
                t_idx = head.find(b"OpusTags")
                if t_idx != -1:
                    _parse_vorbis_comment_block(head[t_idx + 8 :], meta)
            if sample_rate > 0:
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


def _parse_wav(path: Path) -> dict:
    meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
    try:
        with open(path, "rb") as f:
            riff = f.read(12)
            if len(riff) < 12 or riff[:4] != b"RIFF" or riff[8:12] != b"WAVE":
                return meta
            byte_rate = 0
            data_size = 0
            while True:
                ch = f.read(8)
                if len(ch) < 8:
                    break
                cid, csize = ch[:4], struct.unpack("<I", ch[4:8])[0]
                if cid == b"fmt " and csize >= 16:
                    fmt = f.read(csize)
                    byte_rate = struct.unpack("<I", fmt[8:12])[0]
                elif cid == b"data":
                    data_size = csize
                    f.seek(csize, os.SEEK_CUR)
                elif cid == b"LIST" and csize <= 65536:
                    payload = f.read(csize)
                    if payload[:4] == b"INFO":
                        p = 4
                        while p + 8 <= len(payload):
                            ik, ilen = payload[p : p + 4], struct.unpack("<I", payload[p + 4 : p + 8])[0]
                            p += 8
                            val = payload[p : p + ilen].rstrip(b"\x00 ").decode("utf-8", errors="replace").strip()
                            p += ilen + (ilen & 1)
                            if ik == b"INAM" and not meta["name"]:
                                meta["name"] = val
                            elif ik == b"IART" and not meta["singer"]:
                                meta["singer"] = val
                            elif ik == b"IPRD" and not meta["album"]:
                                meta["album"] = val
                else:
                    f.seek(csize, os.SEEK_CUR)
                if csize & 1:
                    f.seek(1, os.SEEK_CUR)
            if byte_rate > 0 and data_size > 0:
                meta["duration"] = int(round(data_size / byte_rate))
    except Exception:
        pass
    return meta


def read_audio_metadata(path: Path) -> dict:
    """Read title, artist, album, duration (seconds), and inline cover art without third-party libs."""
    ext = path.suffix.lower()
    if ext == ".mp3":
        return _parse_mp3(path)
    if ext == ".flac":
        return _parse_flac(path)
    if ext in (".m4a", ".mp4"):
        return _parse_mp4(path)
    if ext == ".ogg":
        return _parse_ogg(path)
    if ext == ".wav":
        return _parse_wav(path)
    return {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}


def _folder_cover(folder: Path, cache: dict[Path, str]) -> str:
    if folder in cache:
        return cache[folder]
    cover = ""
    try:
        for name in COVER_FILENAMES:
            candidate = folder / name
            if candidate.is_file() and not candidate.is_symlink():
                size = candidate.stat().st_size
                if 0 < size <= MAX_COVER_BYTES:
                    cover = _encode_cover(candidate.read_bytes())
                    if cover:
                        break
    except OSError:
        cover = ""
    cache[folder] = cover
    return cover


def _parse_lrc_text(text: str) -> list[dict]:
    entries: list[tuple[int, str]] = []
    for raw_line in text.splitlines():
        matches = list(_LRC_TIME_RE.finditer(raw_line))
        if not matches:
            continue
        lyric_text = _LRC_TIME_RE.sub("", raw_line).strip()
        if not lyric_text:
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
            entries.append((mins * 60000 + secs * 1000 + ms, lyric_text))
    entries.sort(key=lambda item: item[0])
    # Merge identical timestamps as original + translation
    merged: list[dict] = []
    for t_ms, line_text in entries:
        if merged and merged[-1]["t_ms"] == t_ms and not merged[-1].get("tr"):
            merged[-1]["tr"] = line_text
        else:
            merged.append({"t_ms": t_ms, "text": line_text})
    for i in range(len(merged) - 1):
        merged[i]["end_ms"] = merged[i + 1]["t_ms"]
    return merged


parse_lrc_text = _parse_lrc_text


def _read_local_lyric_sync(audio_path: str) -> dict:
    try:
        p = Path(audio_path)
        lrc_path = p.with_suffix(".lrc")
        if not lrc_path.is_file() or lrc_path.is_symlink():
            return {"word_by_word": False, "lines": []}
        raw = lrc_path.read_bytes()[:256 * 1024]
        for enc in ("utf-8-sig", "utf-16", "gb18030", "latin-1"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            return {"word_by_word": False, "lines": []}
        return {"word_by_word": False, "lines": _parse_lrc_text(text)}
    except OSError:
        return {"word_by_word": False, "lines": []}


async def read_local_lyric(audio_path: str) -> dict:
    if not isinstance(audio_path, str) or not audio_path:
        return {"word_by_word": False, "lines": []}
    return await asyncio.to_thread(_read_local_lyric_sync, audio_path)


def _scan(roots: list[str]) -> list[dict]:
    tracks: list[dict] = []
    seen: set[str] = set()
    folder_covers: dict[Path, str] = {}
    for raw_root in roots[:MAX_ROOTS]:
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
                                pending.append((Path(entry.path), depth + 1))
                            elif Path(entry.name).suffix.lower() in SUPPORTED and entry.is_file(follow_symlinks=False):
                                resolved = Path(entry.path).resolve(strict=True)
                                path = str(resolved)
                                if path in seen:
                                    continue
                                seen.add(path)
                                meta = read_audio_metadata(resolved)
                                cover = meta["cover"] or _folder_cover(resolved.parent, folder_covers)
                                tracks.append({
                                    "id": path,
                                    "mid": path,
                                    "name": meta["name"] or resolved.stem,
                                    "singer": meta["singer"],
                                    "album": meta["album"],
                                    "duration": meta["duration"],
                                    "cover": cover,
                                    "vip": False,
                                    "local_path": path,
                                })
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
