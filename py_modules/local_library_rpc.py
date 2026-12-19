"""Decky RPC facade for local media discovery and on-demand cover extraction."""

from local_library import get_local_covers, scan_local_library


class LocalLibraryRPC:
    async def scan_local_library(self, roots: list) -> dict:
        tracks = await scan_local_library(roots)
        return {"tracks": tracks, "count": len(tracks)}

    async def get_local_covers(self, paths: list) -> dict:
        return await get_local_covers(paths)
