"""Shared stdlib HTTP helpers, SteamOS SSL CA loading, ASCII URL normalization, and SVG covers."""

import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any
from xml.sax.saxutils import escape

USER_AGENT = "Melodeck/0.1.0 (https://github.com/zhouLife/Melodeck)"

_CA_CANDIDATES = (
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/ca-certificates/extracted/tls-ca-bundle.pem",
    "/etc/ssl/cert.pem",
    "/etc/pki/tls/certs/ca-bundle.crt",
    "/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem",
)

_verified_ctx: ssl.SSLContext | None = None
_unverified_ctx: ssl.SSLContext | None = None
_warned_ssl_fallback = False


def _warn(msg: str) -> None:
    try:
        from log import log

        log("bridge", "own", "warn", msg)
    except Exception:
        pass


def _find_ca_bundle() -> str | None:
    candidates: list[str] = []
    env_ca = os.environ.get("SSL_CERT_FILE")
    if env_ca:
        candidates.append(env_ca)
    candidates.extend(_CA_CANDIDATES)
    for path in candidates:
        try:
            if path and os.path.isfile(path) and os.path.getsize(path) > 0:
                return path
        except OSError:
            continue
    return None


def _verified_ssl_context() -> ssl.SSLContext:
    """Return a cached SSLContext loaded with SteamOS/Linux system CA roots when present."""
    global _verified_ctx
    if _verified_ctx is not None:
        return _verified_ctx
    ca_file = _find_ca_bundle()
    if ca_file:
        try:
            ctx = ssl.create_default_context(cafile=ca_file)
            try:
                ctx.load_default_certs()
            except Exception:
                pass
            _verified_ctx = ctx
            return _verified_ctx
        except Exception:
            pass
    _verified_ctx = ssl.create_default_context()
    return _verified_ctx


def _unverified_ssl_context() -> ssl.SSLContext:
    global _unverified_ctx
    if _unverified_ctx is None:
        _unverified_ctx = ssl._create_unverified_context()
    return _unverified_ctx


def _is_cert_verify_error(err: Exception) -> bool:
    if isinstance(err, ssl.SSLCertVerificationError):
        return True
    if isinstance(err, urllib.error.URLError):
        reason = err.reason
        if isinstance(reason, ssl.SSLCertVerificationError):
            return True
        text = str(reason or err)
        if "CERTIFICATE_VERIFY_FAILED" in text or "certificate verify failed" in text.lower():
            return True
    return False


def normalize_ascii_url(url: str) -> str:
    """Ensure HTTP(S) URL has a Punycode ASCII hostname and percent-encoded path/query.

    The Rust player links idna_adapter=1.0.0 without Unicode tables, so any non-ASCII
    hostname fails to connect unless converted to Punycode first.
    """
    if not isinstance(url, str):
        return ""
    raw = url.strip()
    if not raw:
        return ""
    try:
        parts = urllib.parse.urlsplit(raw)
        scheme = parts.scheme.lower()
        if scheme not in ("http", "https") or not parts.hostname:
            return ""
        host = parts.hostname.encode("idna").decode("ascii")
        if ":" in host and not host.startswith("["):
            host = f"[{host}]"
        userinfo = ""
        if parts.username is not None:
            user = urllib.parse.quote(parts.username, safe="")
            if parts.password is not None:
                pw = urllib.parse.quote(parts.password, safe="")
                userinfo = f"{user}:{pw}@"
            else:
                userinfo = f"{user}@"
        port = f":{parts.port}" if parts.port is not None else ""
        netloc = f"{userinfo}{host}{port}"
        path = urllib.parse.quote(parts.path, safe="/:@!$&'()*+,;=-._~%")
        query = urllib.parse.quote(parts.query, safe="/?:@!$&'()*+,;=-._~%=")
        fragment = urllib.parse.quote(parts.fragment, safe="/?:@!$&'()*+,;=-._~%")
        return urllib.parse.urlunsplit((scheme, netloc, path, query, fragment))
    except (ValueError, UnicodeError):
        return ""


def fetch_json(
    url: str,
    timeout: float = 8.0,
    *,
    data: bytes | None = None,
    headers: dict[str, str] | None = None,
) -> Any:
    """Perform a GET/POST request and decode JSON response using stdlib urllib + SteamOS CA roots."""
    global _warned_ssl_fallback
    req_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_verified_ssl_context()) as resp:
            raw = resp.read()
            return json.loads(raw.decode("utf-8"))
    except Exception as err:
        if _is_cert_verify_error(err):
            if not _warned_ssl_fallback:
                _warned_ssl_fallback = True
                _warn("SSL cert verification failed for public API; retrying with unverified context")
            with urllib.request.urlopen(
                req, timeout=timeout, context=_unverified_ssl_context()
            ) as resp:
                raw = resp.read()
                return json.loads(raw.decode("utf-8"))
        raise


def svg_cover_data_uri(c1: str, c2: str, title: str, subtitle: str = "") -> str:
    """Generate a compact inline SVG cover art data URI for curated charts and packs."""
    safe_title = escape(title)
    safe_sub = escape(subtitle)
    sub_el = (
        f'<text x="24" y="294" fill="rgba(255,255,255,0.78)" font-family="sans-serif" '
        f'font-size="16" font-weight="500">{safe_sub}</text>'
        if safe_sub
        else ""
    )
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">'
        "<defs>"
        '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{escape(c1)}"/>'
        f'<stop offset="100%" stop-color="{escape(c2)}"/>'
        "</linearGradient>"
        '<radialGradient id="r" cx="76%" cy="22%" r="68%">'
        '<stop offset="0%" stop-color="rgba(255,255,255,0.28)"/>'
        '<stop offset="100%" stop-color="rgba(255,255,255,0)"/>'
        "</radialGradient>"
        "</defs>"
        '<rect width="320" height="320" fill="url(#g)"/>'
        '<rect width="320" height="320" fill="url(#r)"/>'
        '<circle cx="242" cy="86" r="76" fill="rgba(255,255,255,0.12)"/>'
        '<circle cx="72" cy="252" r="88" fill="rgba(0,0,0,0.18)"/>'
        f'<text x="24" y="262" fill="#ffffff" font-family="sans-serif" font-size="30" '
        f'font-weight="700">{safe_title}</text>'
        f"{sub_el}"
        "</svg>"
    )
    return "data:image/svg+xml;charset=utf-8," + urllib.parse.quote(svg)
