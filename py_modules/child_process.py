"""Child executable installation, environment and process primitives."""

import asyncio
import hashlib
import os
import shutil
import decky
from log import DEV, log, pump_stderr
from session_env import audio_environment


def BIN(name: str) -> str:
    # Build absolute path to plugin bin/ executable; runtime dir is determined by Decky.
    return os.path.join(decky.DECKY_PLUGIN_DIR, "bin", name)


def _file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_executable(src_path: str) -> str:
    """Ensure binary has +x permission; stage to runtime dir if owned by root after ZIP install.

    Decky Loader's `Install from ZIP` runs as root and extracts files with mode 0644 owned by
    root:root. When the plugin runs as unprivileged user `deck`, chmod() fails with EPERM and
    execve() fails with EACCES. Staging a copy into DECKY_PLUGIN_RUNTIME_DIR/bin (owned by the
    plugin user) fixes launching reliably across upgrades.
    """
    try:
        os.chmod(src_path, 0o755)
    except OSError:
        pass
    if os.access(src_path, os.X_OK):
        return src_path

    runtime_dir = getattr(decky, "DECKY_PLUGIN_RUNTIME_DIR", "") or getattr(
        decky, "DECKY_PLUGIN_SETTINGS_DIR", ""
    )
    if not runtime_dir:
        return src_path

    stage_dir = os.path.join(runtime_dir, "bin")
    staged = os.path.join(stage_dir, os.path.basename(src_path))
    try:
        os.makedirs(stage_dir, exist_ok=True)
        src_size = os.path.getsize(src_path)
        needs_copy = True
        if os.path.isfile(staged) and os.path.getsize(staged) == src_size:
            needs_copy = _file_sha256(staged) != _file_sha256(src_path)
        if needs_copy:
            tmp = staged + ".tmp"
            shutil.copyfile(src_path, tmp)
            os.chmod(tmp, 0o755)
            os.replace(tmp, staged)
        else:
            os.chmod(staged, 0o755)
        if os.access(staged, os.X_OK):
            log("bridge", "own", "info", f"staged executable {os.path.basename(src_path)}")
            return staged
    except OSError as exc:
        log("bridge", "own", "warn", f"stage executable failed: {exc}")
    return src_path


def _child_env() -> dict:
    # Keep valid audio runtime env, otherwise resolve effective user's PipeWire/Pulse session.
    env = audio_environment()
    # Persist provider device profile under plugin settings directory.
    env["MELODECK_STATE_DIR"] = decky.DECKY_PLUGIN_SETTINGS_DIR
    if DEV:
        env["MELODECK_DEBUG"] = "1"
    # Cap glibc malloc arenas to limit resident memory growth in small worker processes.
    env["MALLOC_ARENA_MAX"] = "2"
    return env


def stop_child(proc, hard: bool = False):
    """Stop subprocess safely even if it has already exited."""
    if proc is None:
        return
    try:
        proc.kill() if hard else proc.terminate()
    except ProcessLookupError:
        pass


async def spawn(source: str, *args: str) -> asyncio.subprocess.Process:
    log("bridge", "own", "info", "spawning player" if source == "player" else "spawning provider")
    exe = ensure_executable(args[0]) if args else ""
    spawn_args = (exe, *args[1:]) if args else args
    proc = await asyncio.create_subprocess_exec(
        *spawn_args,
        env=_child_env(),
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.PIPE,
    )
    asyncio.create_task(pump_stderr(source, proc.stderr))
    return proc
