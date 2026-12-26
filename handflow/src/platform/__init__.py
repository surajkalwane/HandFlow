"""Platform helpers for Windows foreground app detection and startup integration (Stage 5)."""

from .windows_apps import (
    build_startup_command,
    get_foreground_process_name,
    is_foreground_fullscreen,
    set_windows_startup,
)

__all__ = [
    "build_startup_command",
    "get_foreground_process_name",
    "is_foreground_fullscreen",
    "set_windows_startup",
]
