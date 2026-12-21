"""Decky RPC facade for local media discovery, storage devices, and on-demand covers."""

from local_library import get_local_covers, list_storage_devices, scan_local_library


class LocalLibraryRPC:
    async def scan_local_library(self, roots: list) -> dict:
        tracks = await scan_local_library(roots)
        return {"tracks": tracks, "count": len(tracks)}

    async def get_local_covers(self, paths: list) -> dict:
        return await get_local_covers(paths)

    async def get_local_storages(self) -> dict:
        return {"devices": await list_storage_devices()}
