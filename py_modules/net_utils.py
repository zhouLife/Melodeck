"""Shared stdlib HTTP helpers, ASCII URL normalization, and SVG cover generators."""

import json
import urllib.parse
import urllib.request
from typing import Any
from xml.sax.saxutils import escape

USER_AGENT = "Melodeck/0.1.0 (https://github.com/zhouLife/Melodeck)"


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


def fetch_json(url: str, timeout: float = 8.0) -> Any:
    """Perform a GET request and decode JSON response using stdlib urllib."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        return json.loads(raw.decode("utf-8"))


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
