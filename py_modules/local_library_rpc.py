"""Decky RPC facade for local media discovery, storage devices, NAS shares, and on-demand covers."""

from local_library import get_local_covers, list_storage_devices, scan_local_library
from log import log


class LocalLibraryRPC:
    async def scan_local_library(self, roots: list) -> dict:
        tracks = await scan_local_library(roots)
        return {"tracks": tracks, "count": len(tracks)}

    async def get_local_covers(self, paths: list) -> dict:
        return await get_local_covers(paths)

    async def get_local_storages(self) -> dict:
        return {"devices": await list_storage_devices()}

    async def test_nas_connection(self, config: dict) -> dict:
        try:
            import nas_client

            return await nas_client.test_nas_connection(config)
        except Exception as err:
            log("bridge", "own", "error", f"test_nas_connection failed: {type(err).__name__}")
            return {"ok": False, "error": "connect_failed"}

    async def browse_nas_dir(self, server_id: str, subpath: str = "") -> dict:
        try:
            import nas_client

            return await nas_client.browse_nas_dir(server_id, subpath)
        except Exception as err:
            log("bridge", "own", "error", f"browse_nas_dir failed: {type(err).__name__}")
            return {"ok": False, "error": "connect_failed"}

    async def list_nas_servers(self) -> dict:
        try:
            import nas_client

            return await nas_client.list_nas_servers()
        except Exception as err:
            log("bridge", "own", "error", f"list_nas_servers failed: {type(err).__name__}")
            return {"servers": []}

    async def remove_nas_server(self, server_id: str) -> dict:
        try:
            import nas_client

            return await nas_client.remove_nas_server(server_id)
        except Exception as err:
            log("bridge", "own", "error", f"remove_nas_server failed: {type(err).__name__}")
            return {"ok": False, "servers": []}
