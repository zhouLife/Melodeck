"""Direct in-app NAS client (WebDAV + SMB/CIFS) with folder browsing, scanning, and
loopback HTTP Range streaming proxy for bin/player.

Zero external pip dependencies and zero sudo required in Steam Deck Game Mode.
"""

import asyncio
import base64
from collections import OrderedDict
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

SUPPORTED_AUDIO = {".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".oga"}
_AUDIO_MIMES = {
    ".mp3": "audio/mpeg",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
STANDARD_COVER_STEMS = {"cover", "folder", "front", "album", "artwork", "thumb"}
MAX_SCAN_DEPTH = 8
MAX_SERVERS = 16
MAX_SMB_CACHE_FILES = 3
MAX_COVER_BYTES = 8 * 1024 * 1024
MAX_LRC_BYTES = 256 * 1024
STREAM_CHUNK = 64 * 1024
USER_AGENT = "Melodeck/0.2.0"

_SESSION_SECRET = os.urandom(16).hex()
_STORE_LOCK = threading.Lock()
_SERVERS: dict[str, dict] | None = None

_DIR_CACHE_LOCK = threading.Lock()
_DIR_CACHE: OrderedDict[tuple[str, str], tuple[float, list[dict]]] = OrderedDict()
_DIR_CACHE_TTL = 45.0

_SMB_CACHE_LOCK = threading.Lock()
_SMB_CACHE: OrderedDict[str, Path] = OrderedDict()

_STREAM_LOCK: asyncio.Lock | None = None
_STREAM_SERVER: asyncio.AbstractServer | None = None
_STREAM_PORT: int = 0

_LAN_UNVERIFIED_CTX = ssl._create_unverified_context()
_VERIFIED_CTX: ssl.SSLContext | None = None

_IPV4_RE = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$")
_XML_RESP_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?response\b[^>]*>([\s\S]*?)</(?:[A-Za-z0-9_.-]+:)?response>", re.IGNORECASE)
_XML_HREF_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?href\b[^>]*>([\s\S]*?)</(?:[A-Za-z0-9_.-]+:)?href>", re.IGNORECASE)
_XML_PROPSTAT_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?propstat\b[^>]*>([\s\S]*?)</(?:[A-Za-z0-9_.-]+:)?propstat>", re.IGNORECASE)
_XML_STATUS_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?status\b[^>]*>([\s\S]*?)</(?:[A-Za-z0-9_.-]+:)?status>", re.IGNORECASE)
_XML_COLL_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?collection\b", re.IGNORECASE)
_XML_LEN_RE = re.compile(r"<(?:[A-Za-z0-9_.-]+:)?getcontentlength\b[^>]*>\s*(\d+)\s*</", re.IGNORECASE)
_XML_CHAR_REF_RE = re.compile(r"&#(x[0-9a-fA-F]+|\d+);")


def _get_settings_dir() -> Path:
    try:
        import decky

        d = getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", "")
        if d:
            return Path(d)
    except Exception:
        pass
    return Path(os.environ.get("TEMP") or "/tmp") / "melodeck-settings"


def _get_runtime_dir() -> Path:
    try:
        import decky

        d = getattr(decky, "DECKY_PLUGIN_RUNTIME_DIR", "")
        if d:
            return Path(d)
    except Exception:
        pass
    return Path(os.environ.get("TEMP") or "/tmp") / "melodeck-runtime"


def _servers_path() -> Path:
    return _get_settings_dir() / "nas_servers.json"


def _load_servers() -> dict[str, dict]:
    global _SERVERS
    with _STORE_LOCK:
        if _SERVERS is not None:
            return _SERVERS
        loaded: dict[str, dict] = {}
        p = _servers_path()
        if p.is_file():
            try:
                raw = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(raw, list):
                    for entry in raw:
                        if isinstance(entry, dict) and isinstance(entry.get("id"), str) and entry["id"]:
                            loaded[entry["id"]] = entry
                elif isinstance(raw, dict):
                    for k, entry in raw.items():
                        if isinstance(k, str) and isinstance(entry, dict):
                            loaded[k] = {**entry, "id": k}
            except (OSError, ValueError):
                pass
        _SERVERS = loaded
        return _SERVERS


def _save_servers(servers: dict[str, dict]) -> None:
    p = _servers_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".json.tmp")
    payload = json.dumps(list(servers.values()), ensure_ascii=False)
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        if hasattr(os, "fchmod"):
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            fd = None
            stream.write(payload)
        os.replace(tmp, p)
        try:
            os.chmod(p, 0o600)
        except OSError:
            pass
    except Exception:
        if fd is not None:
            os.close(fd)
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _public_server(server: dict) -> dict:
    return {
        "id": server.get("id", ""),
        "protocol": server.get("protocol", "webdav"),
        "url": server.get("url", ""),
        "host": server.get("host", ""),
        "share": server.get("share", ""),
        "username": server.get("username", ""),
        "label": server.get("label", ""),
        "has_password": bool(server.get("password")),
    }


def _is_private_host(host: str) -> bool:
    h = (host or "").strip().strip("[]").lower()
    if not h:
        return False
    if h == "localhost" or h.endswith((".local", ".lan", ".internal", ".home", ".localdomain")):
        return True
    m = _IPV4_RE.match(h)
    if m:
        a, b, c, d = (int(m.group(i)) for i in range(1, 5))
        if all(0 <= x <= 255 for x in (a, b, c, d)):
            if a == 10 or a == 127:
                return True
            if a == 192 and b == 168:
                return True
            if a == 169 and b == 254:
                return True
            if a == 172 and 16 <= b <= 31:
                return True
        return False
    if h == "::1" or h.startswith(("fe80:", "fc", "fd")):
        return True
    return False


def _ssl_context_for_host(host: str) -> ssl.SSLContext:
    global _VERIFIED_CTX
    if _is_private_host(host):
        return _LAN_UNVERIFIED_CTX
    if _VERIFIED_CTX is None:
        try:
            import net_utils

            _VERIFIED_CTX = net_utils._verified_ssl_context()
        except Exception:
            _VERIFIED_CTX = ssl.create_default_context()
    return _VERIFIED_CTX


def _norm_subpath(subpath: str) -> str:
    raw = urllib.parse.unquote(str(subpath or "")).replace("\\", "/")
    parts = [p for p in raw.split("/") if p and p not in (".", "..")]
    return "/".join(parts)


def _parent_subpath(subpath: str) -> str:
    norm = _norm_subpath(subpath)
    if not norm:
        return ""
    if "/" not in norm:
        return ""
    return norm.rsplit("/", 1)[0]


def make_nas_uri(server_id: str, subpath: str = "") -> str:
    norm = _norm_subpath(subpath)
    if not norm:
        return f"nas://{server_id}"
    enc = urllib.parse.quote(norm, safe="/")
    return f"nas://{server_id}/{enc}"


def parse_nas_uri(uri: str) -> tuple[str, str]:
    raw = str(uri or "").strip()
    if not raw.startswith("nas://"):
        return "", ""
    rest = raw[6:]
    if "/" in rest:
        server_id, subpath = rest.split("/", 1)
    else:
        server_id, subpath = rest, ""
    return server_id.strip(), _norm_subpath(subpath)


def _normalize_webdav_input(raw_url: str) -> tuple[str, str, str]:
    """Return (base_url_without_trailing_slash, host, initial_subpath)."""
    s = (raw_url or "").strip()
    if not s:
        return "", "", ""
    if not s.lower().startswith(("http://", "https://")):
        # Auto-pick https for standard TLS WebDAV ports (443, 5006)
        if ":5006" in s or ":443" in s:
            s = "https://" + s
        else:
            s = "http://" + s
    parts = urllib.parse.urlsplit(s)
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https") or not parts.hostname:
        return "", "", ""
    host = parts.hostname
    netloc = f"[{host}]" if ":" in host else host
    if parts.port:
        netloc = f"{netloc}:{parts.port}"
    path = urllib.parse.unquote(parts.path or "").rstrip("/")
    base = urllib.parse.urlunsplit((scheme, netloc, path, "", ""))
    return base.rstrip("/"), host, ""


def _normalize_smb_input(raw_addr: str) -> tuple[str, str, str]:
    """Return (host[:port], share, initial_subpath)."""
    s = (raw_addr or "").strip()
    if not s:
        return "", "", ""
    if s.lower().startswith("smb://"):
        s = s[6:]
    s = s.replace("\\", "/").lstrip("/")
    if not s:
        return "", "", ""
    parts = [p for p in s.split("/") if p]
    host = parts[0]
    share = parts[1] if len(parts) >= 2 else ""
    sub = _norm_subpath("/".join(parts[2:])) if len(parts) >= 3 else ""
    return host, share, sub


def _build_webdav_url(base_url: str, subpath: str = "", is_dir: bool = False) -> str:
    base = base_url.rstrip("/")
    norm = _norm_subpath(subpath)
    if not norm:
        return base + ("/" if is_dir else "")
    enc = urllib.parse.quote(norm, safe="/")
    return f"{base}/{enc}" + ("/" if is_dir else "")


def _basic_auth_header(username: str, password: str) -> str:
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return f"Basic {token}"


def _build_webdav_opener(url: str, host: str, username: str, password: str) -> urllib.request.OpenerDirector:
    handlers: list = []
    if _is_private_host(host):
        handlers.append(urllib.request.ProxyHandler({}))
    if url.lower().startswith("https://"):
        handlers.append(urllib.request.HTTPSHandler(context=_ssl_context_for_host(host)))
    if username or password:
        pm = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        pm.add_password(None, url, username, password)
        handlers.append(urllib.request.HTTPDigestAuthHandler(pm))
    return urllib.request.build_opener(*handlers)


class _PropfindRequest(urllib.request.Request):
    def get_method(self) -> str:
        return "PROPFIND"


_PROPFIND_BODY = (
    b'<?xml version="1.0" encoding="utf-8"?>'
    b'<d:propfind xmlns:d="DAV:"><d:prop>'
    b"<d:resourcetype/><d:getcontentlength/><d:displayname/>"
    b"</d:prop></d:propfind>"
)


def _xml_unescape(text: str) -> str:
    if "&" not in text:
        return text

    def _repl(match: re.Match) -> str:
        code = match.group(1)
        try:
            return chr(int(code[1:], 16) if code.startswith(("x", "X")) else int(code))
        except (ValueError, OverflowError):
            return match.group(0)

    out = _XML_CHAR_REF_RE.sub(_repl, text)
    return (
        out.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&apos;", "'")
        .replace("&amp;", "&")
    )


def _parse_propfind_xml(xml_bytes: bytes, req_url: str, base_url: str) -> list[dict]:
    xml_text = xml_bytes.decode("utf-8", errors="replace")
    req_path = urllib.parse.unquote(urllib.parse.urlsplit(req_url).path).rstrip("/")
    base_path = urllib.parse.unquote(urllib.parse.urlsplit(base_url).path).rstrip("/")

    entries: list[dict] = []
    seen: set[str] = set()
    for resp_match in _XML_RESP_RE.finditer(xml_text):
        block = resp_match.group(1)
        href_match = _XML_HREF_RE.search(block)
        if not href_match:
            continue
        href = _xml_unescape(href_match.group(1).strip())
        if not href:
            continue

        is_dir = False
        size = 0
        propstats = list(_XML_PROPSTAT_RE.finditer(block))
        if propstats:
            for ps_match in propstats:
                ps_body = ps_match.group(1)
                st_match = _XML_STATUS_RE.search(ps_body)
                if st_match:
                    st_text = st_match.group(1)
                    if " 4" in st_text or " 5" in st_text:
                        continue
                if _XML_COLL_RE.search(ps_body):
                    is_dir = True
                len_match = _XML_LEN_RE.search(ps_body)
                if len_match:
                    size = int(len_match.group(1))
        else:
            if _XML_COLL_RE.search(block):
                is_dir = True
            len_match = _XML_LEN_RE.search(block)
            if len_match:
                size = int(len_match.group(1))

        raw_path = urllib.parse.unquote(urllib.parse.urlsplit(href).path).rstrip("/")
        if raw_path == req_path:
            continue
        if href.endswith("/"):
            is_dir = True
        rel = raw_path
        if base_path and rel.startswith(base_path + "/"):
            rel = rel[len(base_path) + 1 :]
        elif base_path and rel == base_path:
            continue
        else:
            rel = rel.lstrip("/")
        rel = _norm_subpath(rel)
        if not rel or rel in seen:
            continue
        seen.add(rel)
        name = rel.rsplit("/", 1)[-1]
        if name.startswith("."):
            continue
        entries.append({"name": name, "subpath": rel, "is_dir": is_dir, "size": size})
    entries.sort(key=lambda e: (0 if e["is_dir"] else 1, e["name"].casefold()))
    return entries


def _webdav_propfind_sync(server: dict, subpath: str = "", timeout: float = 8.0) -> list[dict]:
    base_url = server["url"].rstrip("/")
    host = server.get("host") or urllib.parse.urlsplit(base_url).hostname or ""
    username = server.get("username") or ""
    password = server.get("password") or ""
    req_url = _build_webdav_url(base_url, subpath, is_dir=True)
    headers = {
        "User-Agent": USER_AGENT,
        "Depth": "1",
        "Content-Type": "application/xml; charset=utf-8",
    }
    if username or password:
        headers["Authorization"] = _basic_auth_header(username, password)
    req = _PropfindRequest(req_url, data=_PROPFIND_BODY, headers=headers)
    opener = _build_webdav_opener(req_url, host, username, password)
    try:
        with opener.open(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read()
            if status not in (200, 207):
                raise RuntimeError(f"http_{status}")
            return _parse_propfind_xml(body, req_url, base_url)
    except urllib.error.HTTPError as err:
        if err.code in (401, 403):
            raise PermissionError("auth_failed") from err
        if err.code == 404:
            raise FileNotFoundError("not_found") from err
        if err.code == 405:
            raise ValueError("not_webdav") from err
        raise RuntimeError(f"http_{err.code}") from err
    except urllib.error.URLError as err:
        reason = err.reason
        if isinstance(reason, TimeoutError) or "timed out" in str(reason or err).lower():
            raise TimeoutError("timeout") from err
        raise ConnectionError("connect_failed") from err


def _find_smbclient() -> str | None:
    found = shutil.which("smbclient")
    if found:
        return found
    for cand in ("/usr/bin/smbclient", "/usr/local/bin/smbclient"):
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _run_smbclient(
    smb_bin: str, args: list[str], username: str, password: str, timeout: float = 10.0
):
    import subprocess

    auth_file: str | None = None
    try:
        cmd = [smb_bin]
        if username or password:
            rt_dir = _get_runtime_dir()
            rt_dir.mkdir(parents=True, exist_ok=True)
            auth_file = str(rt_dir / f"md-smb-{os.urandom(8).hex()}")
            fd = os.open(auth_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            if hasattr(os, "fchmod"):
                os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(f"username={username}\npassword={password}\n")
            cmd.extend(["-A", auth_file])
        else:
            cmd.append("-N")
        cmd.extend(args)
        return subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
    finally:
        if auth_file:
            try:
                os.unlink(auth_file)
            except OSError:
                pass


_SMB_LS_RE = re.compile(r"^\s{2}(.+?)\s+([DAHSRN]*)\s+(\d+)\s+[A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d+")


def _smb_list_sync(server: dict, subpath: str = "", timeout: float = 10.0) -> list[dict]:
    smb_bin = _find_smbclient()
    if not smb_bin:
        raise RuntimeError("smb_unavailable")
    host = server.get("host") or ""
    share = server.get("share") or ""
    username = server.get("username") or ""
    password = server.get("password") or ""

    if not share:
        # Enumerate disk shares on the SMB host
        norm = _norm_subpath(subpath)
        if norm:
            parts = norm.split("/", 1)
            share_name = parts[0]
            inner = parts[1] if len(parts) > 1 else ""
            temp_srv = {**server, "share": share_name}
            items = _smb_list_sync(temp_srv, inner, timeout=timeout)
            return [
                {**it, "subpath": f"{share_name}/{it['subpath']}"}
                for it in items
            ]
        proc = _run_smbclient(smb_bin, ["-g", "-L", f"//{host}"], username, password, timeout=timeout)
        out = (proc.stdout or "") + "\n" + (proc.stderr or "")
        if proc.returncode != 0:
            if "LOGON_FAILURE" in out or "ACCESS_DENIED" in out:
                raise PermissionError("auth_failed")
            if "TIMEOUT" in out or "TIMED_OUT" in out:
                raise TimeoutError("timeout")
            raise ConnectionError("connect_failed")
        entries: list[dict] = []
        for line in (proc.stdout or "").splitlines():
            if line.startswith("Disk|"):
                parts = line.split("|")
                if len(parts) >= 2:
                    sname = parts[1].strip()
                    if sname and not sname.endswith("$"):
                        entries.append({"name": sname, "subpath": sname, "is_dir": True, "size": 0})
        entries.sort(key=lambda e: e["name"].casefold())
        return entries

    norm = _norm_subpath(subpath)
    args = [f"//{host}/{share}"]
    if norm:
        args.extend(["-D", norm.replace("/", "\\")])
    args.extend(["-c", "ls"])
    proc = _run_smbclient(smb_bin, args, username, password, timeout=timeout)
    out = (proc.stdout or "") + "\n" + (proc.stderr or "")
    if proc.returncode != 0:
        if "LOGON_FAILURE" in out or "ACCESS_DENIED" in out:
            raise PermissionError("auth_failed")
        if "OBJECT_NAME_NOT_FOUND" in out or "OBJECT_PATH_NOT_FOUND" in out or "BAD_NETWORK_NAME" in out:
            raise FileNotFoundError("not_found")
        if "TIMEOUT" in out or "TIMED_OUT" in out:
            raise TimeoutError("timeout")
        raise ConnectionError("connect_failed")

    entries = []
    for line in (proc.stdout or "").splitlines():
        m = _SMB_LS_RE.match(line)
        if not m:
            continue
        name = m.group(1).strip()
        flags = m.group(2)
        size = int(m.group(3))
        if not name or name in (".", "..") or name.startswith("."):
            continue
        is_dir = "D" in flags
        rel = f"{norm}/{name}" if norm else name
        entries.append({"name": name, "subpath": rel, "is_dir": is_dir, "size": size})
    entries.sort(key=lambda e: (0 if e["is_dir"] else 1, e["name"].casefold()))
    return entries


def _list_dir_cached(server: dict, subpath: str = "", force: bool = False) -> list[dict]:
    norm = _norm_subpath(subpath)
    key = (server["id"], norm)
    now = time.monotonic()
    if not force:
        with _DIR_CACHE_LOCK:
            hit = _DIR_CACHE.get(key)
            if hit and now - hit[0] < _DIR_CACHE_TTL:
                _DIR_CACHE.move_to_end(key)
                return hit[1]
    if server.get("protocol") == "smb":
        entries = _smb_list_sync(server, norm)
    else:
        entries = _webdav_propfind_sync(server, norm)
    with _DIR_CACHE_LOCK:
        _DIR_CACHE[key] = (now, entries)
        _DIR_CACHE.move_to_end(key)
        while len(_DIR_CACHE) > 256:
            _DIR_CACHE.popitem(last=False)
    return entries


def _map_nas_error(err: Exception) -> str:
    msg = str(err)
    if msg in ("smb_unavailable", "auth_failed", "not_found", "timeout", "connect_failed", "invalid_url"):
        return msg
    if isinstance(err, PermissionError):
        return "auth_failed"
    if isinstance(err, FileNotFoundError):
        return "not_found"
    if isinstance(err, TimeoutError):
        return "timeout"
    if isinstance(err, ConnectionError):
        return "connect_failed"
    return "connect_failed"


def _summarize_dir(server: dict, entries: list[dict], subpath: str) -> dict:
    dirs = [{"name": e["name"], "subpath": e["subpath"]} for e in entries if e["is_dir"]]
    audio_count = sum(
        1
        for e in entries
        if not e["is_dir"] and Path(e["name"]).suffix.lower() in SUPPORTED_AUDIO
    )
    norm = _norm_subpath(subpath)
    return {
        "ok": True,
        "subpath": norm,
        "parent": _parent_subpath(norm),
        "root_uri": make_nas_uri(server["id"], norm),
        "dirs": dirs,
        "audio_count": audio_count,
    }


def _test_nas_connection_sync(config: dict) -> dict:
    if not isinstance(config, dict):
        return {"ok": False, "error": "invalid_url"}
    protocol = str(config.get("protocol") or "webdav").strip().lower()
    if protocol not in ("webdav", "smb"):
        protocol = "webdav"
    raw_addr = str(config.get("url") or config.get("address") or "").strip()
    username = str(config.get("username") or "").strip()
    password = str(config.get("password") or "")
    label = str(config.get("label") or "").strip()

    if protocol == "webdav":
        base_url, host, initial_sub = _normalize_webdav_input(raw_addr)
        if not base_url or not host:
            return {"ok": False, "error": "invalid_url"}
        sid_seed = f"webdav|{base_url}|{username}"
        server_id = "nas_" + hashlib.sha1(sid_seed.encode("utf-8")).hexdigest()[:8]
        share = ""
    else:
        host, share, initial_sub = _normalize_smb_input(raw_addr)
        if not host:
            return {"ok": False, "error": "invalid_url"}
        base_url = f"smb://{host}/{share}".rstrip("/")
        sid_seed = f"smb|{base_url}|{username}"
        server_id = "nas_" + hashlib.sha1(sid_seed.encode("utf-8")).hexdigest()[:8]

    servers = _load_servers()
    if not password and server_id in servers and servers[server_id].get("password"):
        password = servers[server_id]["password"]

    candidate = {
        "id": server_id,
        "protocol": protocol,
        "url": base_url,
        "host": host,
        "share": share,
        "username": username,
        "password": password,
        "label": label or (f"{host}/{share}" if share else host),
    }

    t0 = time.monotonic()
    try:
        entries = _list_dir_cached(candidate, initial_sub, force=True)
    except Exception as err:
        # Auto-try Alist /dav suffix when user enters e.g. http://192.168.1.10:5244
        if protocol == "webdav" and not urllib.parse.urlsplit(base_url).path.rstrip("/"):
            alt = {**candidate, "url": base_url + "/dav"}
            try:
                entries = _list_dir_cached(alt, initial_sub, force=True)
                candidate = alt
            except Exception as err2:
                return {"ok": False, "error": _map_nas_error(err2)}
        else:
            return {"ok": False, "error": _map_nas_error(err)}

    latency_ms = max(1, int(round((time.monotonic() - t0) * 1000)))
    with _STORE_LOCK:
        if len(servers) >= MAX_SERVERS and server_id not in servers:
            oldest = next(iter(servers))
            servers.pop(oldest, None)
        servers[server_id] = candidate
        _save_servers(servers)

    summary = _summarize_dir(candidate, entries, initial_sub)
    return {
        **summary,
        "server": _public_server(candidate),
        "latency_ms": latency_ms,
    }


def _browse_nas_dir_sync(server_id: str, subpath: str = "") -> dict:
    servers = _load_servers()
    server = servers.get(server_id)
    if not server:
        return {"ok": False, "error": "not_found"}
    try:
        entries = _list_dir_cached(server, subpath, force=True)
        return {**_summarize_dir(server, entries, subpath), "server": _public_server(server)}
    except Exception as err:
        return {"ok": False, "error": _map_nas_error(err)}


async def test_nas_connection(config: dict) -> dict:
    return await asyncio.to_thread(_test_nas_connection_sync, config)


async def browse_nas_dir(server_id: str, subpath: str = "") -> dict:
    return await asyncio.to_thread(_browse_nas_dir_sync, str(server_id or ""), str(subpath or ""))


async def list_nas_servers() -> dict:
    servers = _load_servers()
    return {"servers": [_public_server(s) for s in servers.values()]}


async def remove_nas_server(server_id: str) -> dict:
    servers = _load_servers()
    with _STORE_LOCK:
        removed = servers.pop(str(server_id or ""), None) is not None
        if removed:
            _save_servers(servers)
    with _DIR_CACHE_LOCK:
        for k in [key for key in _DIR_CACHE if key[0] == server_id]:
            _DIR_CACHE.pop(k, None)
    return {"ok": removed, "servers": [_public_server(s) for s in servers.values()]}


def scan_nas_root(nas_uri: str, limit: int = 2000) -> list[dict]:
    """Recursively scan a nas://<server_id>/<subpath> root into Song dicts."""
    if limit <= 0:
        return []
    server_id, start_sub = parse_nas_uri(nas_uri)
    server = _load_servers().get(server_id)
    if not server:
        return []

    from local_library import infer_artist_title_from_stem

    tracks: list[dict] = []
    seen: set[str] = set()
    pending: list[tuple[str, int]] = [(start_sub, 0)]
    while pending and len(tracks) < limit:
        cur_sub, depth = pending.pop()
        if depth > MAX_SCAN_DEPTH:
            continue
        try:
            entries = _list_dir_cached(server, cur_sub, force=False)
        except Exception:
            continue
        album_hint = cur_sub.rsplit("/", 1)[-1] if cur_sub else (server.get("label") or server.get("host") or "NAS")
        for entry in entries:
            if len(tracks) >= limit:
                break
            if entry["is_dir"]:
                pending.append((entry["subpath"], depth + 1))
                continue
            name = entry["name"]
            if name.startswith(".") or Path(name).suffix.lower() not in SUPPORTED_AUDIO:
                continue
            if entry.get("size", 0) and entry["size"] < 1024:
                continue
            uri = make_nas_uri(server_id, entry["subpath"])
            if uri in seen:
                continue
            seen.add(uri)
            stem = Path(name).stem
            title, singer = infer_artist_title_from_stem(stem)
            tracks.append(
                {
                    "id": uri,
                    "mid": uri,
                    "name": title,
                    "singer": singer,
                    "album": album_hint,
                    "duration": 0,
                    "cover": f"local-cover:{uri}",
                    "vip": False,
                    "local_path": "",
                    "provider": "local",
                }
            )
    return tracks


def _webdav_get_bytes(server: dict, subpath: str, byte_range: str | None = None, max_bytes: int = MAX_COVER_BYTES) -> bytes:
    base_url = server["url"].rstrip("/")
    host = server.get("host") or ""
    username = server.get("username") or ""
    password = server.get("password") or ""
    url = _build_webdav_url(base_url, subpath, is_dir=False)
    headers = {"User-Agent": USER_AGENT}
    if username or password:
        headers["Authorization"] = _basic_auth_header(username, password)
    if byte_range:
        headers["Range"] = byte_range
    req = urllib.request.Request(url, headers=headers)
    opener = _build_webdav_opener(url, host, username, password)
    with opener.open(req, timeout=6.0) as resp:
        return resp.read(max_bytes)


def _smb_fetch_to_cache(server: dict, subpath: str) -> Path | None:
    smb_bin = _find_smbclient()
    if not smb_bin:
        return None
    cache_key = f"{server['id']}:{subpath}"
    with _SMB_CACHE_LOCK:
        cached = _SMB_CACHE.get(cache_key)
        if cached and cached.is_file():
            _SMB_CACHE.move_to_end(cache_key)
            return cached

    host = server.get("host") or ""
    share = server.get("share") or ""
    rel_in_share = _norm_subpath(subpath)
    if not share:
        if "/" not in rel_in_share:
            return None
        share, rel_in_share = rel_in_share.split("/", 1)

    cache_dir = _get_runtime_dir() / "nas_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    ext = Path(rel_in_share).suffix.lower() or ".bin"
    dest = cache_dir / (hashlib.sha1(cache_key.encode("utf-8")).hexdigest()[:16] + ext)
    tmp_dest = dest.with_suffix(ext + ".part")
    win_path = rel_in_share.replace("/", "\\")
    proc = _run_smbclient(
        smb_bin,
        [f"//{host}/{share}", "-c", f'get "{win_path}" "{tmp_dest}"'],
        server.get("username") or "",
        server.get("password") or "",
        timeout=60.0,
    )
    if proc.returncode != 0 or not tmp_dest.is_file():
        try:
            tmp_dest.unlink(missing_ok=True)
        except OSError:
            pass
        return None
    os.replace(tmp_dest, dest)
    with _SMB_CACHE_LOCK:
        _SMB_CACHE[cache_key] = dest
        _SMB_CACHE.move_to_end(cache_key)
        while len(_SMB_CACHE) > MAX_SMB_CACHE_FILES:
            _, old_path = _SMB_CACHE.popitem(last=False)
            try:
                old_path.unlink(missing_ok=True)
            except OSError:
                pass
    return dest


def _peek_webdav_tags(server: dict, subpath: str) -> tuple[str, str, str]:
    """Peek first 32 KB of a WebDAV MP3/FLAC/M4A file to read title/artist/album tags."""
    try:
        head = _webdav_get_bytes(server, subpath, byte_range="bytes=0-32767", max_bytes=32768)
        if not head:
            return "", "", ""
        from local_library import _parse_id3v2_bytes, _synchsafe_to_int

        meta = {"name": "", "singer": "", "album": "", "duration": 0, "cover": ""}
        if len(head) >= 10 and head[:3] == b"ID3":
            tag_size = _synchsafe_to_int(head[6:10])
            _parse_id3v2_bytes(head[10 : 10 + min(tag_size, len(head) - 10)], head[3], head[5], meta, False)
            return meta["name"], meta["singer"], meta["album"]
    except Exception:
        pass
    return "", "", ""


def find_nas_cover_and_meta(nas_uri: str) -> tuple[str, str, str, str]:
    """Return (cover_data_uri, title, artist, album) for a nas:// track."""
    server_id, subpath = parse_nas_uri(nas_uri)
    server = _load_servers().get(server_id)
    if not server or not subpath:
        return "", "", "", ""

    from local_library import _encode_cover, infer_artist_title_from_stem

    parent = _parent_subpath(subpath)
    filename = subpath.rsplit("/", 1)[-1]
    stem = Path(filename).stem
    stem_cf = stem.casefold()
    cover_uri = ""

    try:
        entries = _list_dir_cached(server, parent, force=False)
        img_target = None
        std_target = None
        for entry in entries:
            if entry["is_dir"]:
                continue
            ep = Path(entry["name"])
            if ep.suffix.lower() not in IMAGE_EXTS:
                continue
            if entry.get("size", 0) > MAX_COVER_BYTES:
                continue
            estem = ep.stem.casefold()
            if estem == stem_cf:
                img_target = entry["subpath"]
                break
            if estem in STANDARD_COVER_STEMS and std_target is None:
                std_target = entry["subpath"]
        chosen = img_target or std_target
        if chosen and server.get("protocol") == "webdav":
            raw = _webdav_get_bytes(server, chosen, max_bytes=MAX_COVER_BYTES)
            cover_uri = _encode_cover(raw)
        elif chosen and server.get("protocol") == "smb":
            local_img = _smb_fetch_to_cache(server, chosen)
            if local_img and local_img.is_file():
                cover_uri = _encode_cover(local_img.read_bytes())
    except Exception:
        cover_uri = ""

    title, singer = infer_artist_title_from_stem(stem)
    album = parent.rsplit("/", 1)[-1] if parent else ""
    if not cover_uri and not singer and server.get("protocol") == "webdav":
        t, s, a = _peek_webdav_tags(server, subpath)
        if t:
            title = t
        if s:
            singer = s
        if a:
            album = a
    return cover_uri, title, singer, album


def _read_nas_lyric_sync(nas_uri: str, duration: int = 0) -> dict:
    empty = {"word_by_word": False, "synced": False, "lines": []}
    server_id, subpath = parse_nas_uri(nas_uri)
    server = _load_servers().get(server_id)
    if not server or not subpath:
        return empty
    parent = _parent_subpath(subpath)
    stem_cf = Path(subpath.rsplit("/", 1)[-1]).stem.casefold()
    try:
        entries = _list_dir_cached(server, parent, force=False)
        lrc_sub = ""
        for entry in entries:
            if entry["is_dir"]:
                continue
            ep = Path(entry["name"])
            if ep.suffix.lower() == ".lrc" and ep.stem.casefold() == stem_cf:
                lrc_sub = entry["subpath"]
                break
        if not lrc_sub:
            return empty
        if server.get("protocol") == "webdav":
            raw = _webdav_get_bytes(server, lrc_sub, max_bytes=MAX_LRC_BYTES)
        else:
            local_lrc = _smb_fetch_to_cache(server, lrc_sub)
            raw = local_lrc.read_bytes()[:MAX_LRC_BYTES] if (local_lrc and local_lrc.is_file()) else b""
        if not raw:
            return empty
        from local_library import _decode_text_bytes, parse_lrc_text, _plain_to_timed_lines

        text = _decode_text_bytes(raw)
        lines = parse_lrc_text(text)
        if lines:
            return {"word_by_word": False, "synced": True, "lines": lines}
        timed = _plain_to_timed_lines(text, duration)
        if timed:
            return {"word_by_word": False, "synced": False, "lines": timed}
    except Exception:
        pass
    return empty


async def read_nas_lyric(nas_uri: str, duration: int = 0) -> dict:
    return await asyncio.to_thread(_read_nas_lyric_sync, nas_uri, int(duration or 0))


def _parse_range_header(header_val: str, total: int) -> tuple[int, int] | None:
    if not header_val or total <= 0:
        return None
    m = re.match(r"bytes=(\d*)-(\d*)", header_val.strip(), re.IGNORECASE)
    if not m:
        return None
    s_raw, e_raw = m.group(1), m.group(2)
    if not s_raw and not e_raw:
        return None
    if not s_raw:
        suffix = int(e_raw)
        if suffix <= 0:
            return None
        return max(0, total - suffix), total - 1
    start = int(s_raw)
    end = int(e_raw) if e_raw else total - 1
    if start >= total or start > end:
        return None
    return start, min(end, total - 1)


async def _send_http_error(writer: asyncio.StreamWriter, code: int, msg: str) -> None:
    body = msg.encode("utf-8")
    head = (
        f"HTTP/1.1 {code} {msg}\r\n"
        f"Content-Length: {len(body)}\r\n"
        "Content-Type: text/plain; charset=utf-8\r\n"
        "Connection: close\r\n\r\n"
    ).encode("ascii")
    writer.write(head + body)
    await writer.drain()


def _open_webdav_stream(server: dict, subpath: str, range_hdr: str | None):
    base_url = server["url"].rstrip("/")
    host = server.get("host") or ""
    username = server.get("username") or ""
    password = server.get("password") or ""
    url = _build_webdav_url(base_url, subpath, is_dir=False)
    headers = {"User-Agent": USER_AGENT}
    if username or password:
        headers["Authorization"] = _basic_auth_header(username, password)
    if range_hdr:
        headers["Range"] = range_hdr
    req = urllib.request.Request(url, headers=headers)
    opener = _build_webdav_opener(url, host, username, password)
    return opener.open(req, timeout=12.0)


async def _handle_stream_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10.0)
    except Exception:
        writer.close()
        return
    try:
        lines = raw_head.decode("latin-1").split("\r\n")
        req_line = lines[0].split()
        if len(req_line) < 2 or req_line[0] not in ("GET", "HEAD"):
            await _send_http_error(writer, 405, "Method Not Allowed")
            return
        method, target = req_line[0], req_line[1]
        prefix = f"/s/{_SESSION_SECRET}/"
        if not target.startswith(prefix):
            await _send_http_error(writer, 403, "Forbidden")
            return
        rest = target[len(prefix) :]
        if "/" not in rest:
            await _send_http_error(writer, 400, "Bad Request")
            return
        server_id, enc_sub = rest.split("/", 1)
        subpath = _norm_subpath(enc_sub)
        server = _load_servers().get(server_id)
        if not server or not subpath:
            await _send_http_error(writer, 404, "Not Found")
            return

        headers: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        range_hdr = headers.get("range")
        ctype = _AUDIO_MIMES.get(Path(subpath).suffix.lower(), "application/octet-stream")

        if server.get("protocol") == "smb":
            local_file = await asyncio.to_thread(_smb_fetch_to_cache, server, subpath)
            if not local_file or not local_file.is_file():
                await _send_http_error(writer, 502, "Bad Gateway")
                return
            total = local_file.stat().st_size
            rng = _parse_range_header(range_hdr or "", total) if range_hdr else None
            if rng:
                start, end = rng
                length = end - start + 1
                resp_head = (
                    "HTTP/1.1 206 Partial Content\r\n"
                    f"Content-Type: {ctype}\r\n"
                    "Accept-Ranges: bytes\r\n"
                    f"Content-Range: bytes {start}-{end}/{total}\r\n"
                    f"Content-Length: {length}\r\n"
                    "Connection: close\r\n\r\n"
                ).encode("ascii")
            else:
                start, length = 0, total
                resp_head = (
                    "HTTP/1.1 200 OK\r\n"
                    f"Content-Type: {ctype}\r\n"
                    "Accept-Ranges: bytes\r\n"
                    f"Content-Length: {length}\r\n"
                    "Connection: close\r\n\r\n"
                ).encode("ascii")
            writer.write(resp_head)
            await writer.drain()
            if method == "HEAD":
                return
            with open(local_file, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(STREAM_CHUNK, remaining))
                    if not chunk:
                        break
                    writer.write(chunk)
                    await writer.drain()
                    remaining -= len(chunk)
            return

        # WebDAV streaming relay
        try:
            upstream = await asyncio.to_thread(_open_webdav_stream, server, subpath, range_hdr)
        except urllib.error.HTTPError as err:
            await _send_http_error(writer, err.code, "Upstream Error")
            return
        except Exception:
            await _send_http_error(writer, 502, "Bad Gateway")
            return

        try:
            status = getattr(upstream, "status", 200)
            up_hdrs = upstream.headers
            clen = up_hdrs.get("Content-Length")
            crng = up_hdrs.get("Content-Range")
            up_ctype = up_hdrs.get("Content-Type") or ctype
            status_text = "Partial Content" if status == 206 else "OK"
            out_lines = [
                f"HTTP/1.1 {status} {status_text}",
                f"Content-Type: {up_ctype}",
                "Accept-Ranges: bytes",
            ]
            if crng:
                out_lines.append(f"Content-Range: {crng}")
            if clen:
                out_lines.append(f"Content-Length: {clen}")
            out_lines.append("Connection: close")
            writer.write(("\r\n".join(out_lines) + "\r\n\r\n").encode("latin-1"))
            await writer.drain()
            if method == "HEAD":
                return
            while True:
                chunk = await asyncio.to_thread(upstream.read, STREAM_CHUNK)
                if not chunk:
                    break
                writer.write(chunk)
                await writer.drain()
        finally:
            try:
                upstream.close()
            except Exception:
                pass
    except (ConnectionResetError, BrokenPipeError, OSError):
        pass
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


def _get_stream_lock() -> asyncio.Lock:
    global _STREAM_LOCK
    if _STREAM_LOCK is None:
        _STREAM_LOCK = asyncio.Lock()
    return _STREAM_LOCK


async def ensure_stream_server() -> int:
    global _STREAM_SERVER, _STREAM_PORT
    async with _get_stream_lock():
        if _STREAM_SERVER is not None and _STREAM_PORT > 0:
            return _STREAM_PORT
        server = await asyncio.start_server(_handle_stream_client, "127.0.0.1", 0)
        sock = server.sockets[0]
        _STREAM_SERVER = server
        _STREAM_PORT = int(sock.getsockname()[1])
        return _STREAM_PORT


async def stop_stream_server() -> None:
    global _STREAM_SERVER, _STREAM_PORT
    async with _get_stream_lock():
        srv = _STREAM_SERVER
        _STREAM_SERVER = None
        _STREAM_PORT = 0
    if srv is not None:
        srv.close()
        try:
            await srv.wait_closed()
        except Exception:
            pass


async def resolve_stream_url(nas_uri: str) -> str:
    server_id, subpath = parse_nas_uri(nas_uri)
    if not server_id or not subpath:
        return ""
    if server_id not in _load_servers():
        return ""
    port = await ensure_stream_server()
    enc = urllib.parse.quote(subpath, safe="/")
    return f"http://127.0.0.1:{port}/s/{_SESSION_SECRET}/{server_id}/{enc}"
