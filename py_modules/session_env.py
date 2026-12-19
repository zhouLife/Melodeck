"""Resolve the current user's audio runtime without assuming a device or login name."""

import os
import stat
import decky


def _private_runtime(path: str, uid: int) -> bool:
    if not os.path.isabs(path):
        return False
    try:
        info = os.stat(path)
    except (OSError, ValueError):
        return False
    return stat.S_ISDIR(info.st_mode) and info.st_uid == uid and stat.S_IMODE(info.st_mode) == 0o700


def _target_user_uid(effective_uid: int) -> int | None:
    if effective_uid != 0:
        return None
    home = getattr(decky, "DECKY_USER_HOME", "/home/deck") or "/home/deck"
    try:
        uid = os.stat(home).st_uid
        return uid if uid > 0 else None
    except (OSError, ValueError):
        return None


def audio_environment() -> dict[str, str]:
    """Keep a valid inherited runtime, otherwise resolve the active desktop user's session.

    Handles both unprivileged `deck` plugins and root-run plugins on SteamOS so PipeWire /
    PulseAudio audio output always connects when available.
    """
    env = dict(os.environ)
    uid = os.geteuid()
    inherited = env.get("XDG_RUNTIME_DIR", "")
    if _private_runtime(inherited, uid):
        return env

    fallback = f"/run/user/{uid}"
    if _private_runtime(fallback, uid):
        env["XDG_RUNTIME_DIR"] = fallback
        return env

    user_uid = _target_user_uid(uid)
    if user_uid is not None:
        user_runtime = f"/run/user/{user_uid}"
        if _private_runtime(user_runtime, user_uid):
            env["XDG_RUNTIME_DIR"] = user_runtime
            pulse_sock = f"{user_runtime}/pulse/native"
            if os.path.exists(pulse_sock) and not env.get("PULSE_SERVER"):
                env["PULSE_SERVER"] = f"unix:{pulse_sock}"
            return env

    env.pop("XDG_RUNTIME_DIR", None)
    return env
