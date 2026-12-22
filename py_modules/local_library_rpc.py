"""Decky RPC facade for local media discovery, storage devices, NAS shares, and on-demand covers."""

from local_library import get_local_covers, list_storage_devices, scan_local_library
import nas_client


class LocalLibraryRPC:
    async def scan_local_library(self, roots: list) -> dict:
        tracks = await scan_local_library(roots)
        return {"tracks": tracks, "count": len(tracks)}

    async def get_local_covers(self, paths: list) -> dict:
        return await get_local_covers(paths)

    async def get_local_storages(self) -> dict:
        return {"devices": await list_storage_devices()}

    async def test_nas_connection(self, config: dict) -> dict:
        return await nas_client.test_nas_connection(config)

    async def browse_nas_dir(self, server_id: str, subpath: str = "") -> dict:
        return await nas_client.browse_nas_dir(server_id, subpath)

    async def list_nas_servers(self) -> dict:
        return await nas_client.list_nas_servers()

    async def remove_nas_server(self, server_id: str) -> dict:
        return await nas_client.remove_nas_server(server_id)
