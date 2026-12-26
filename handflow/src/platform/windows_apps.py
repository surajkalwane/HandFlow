"""Local Windows foreground application detection, fullscreen check, and startup toggle.

Runs 100% locally via Win32 ctypes / winreg on Windows, and returns safe neutral
values on Linux/macOS so automated tests and previews run without errors.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path
from typing import Optional, Tuple

logger = logging.getLogger("handflow.platform")

_STARTUP_REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
_STARTUP_VALUE_NAME = "HandFlow"


def get_foreground_process_name() -> str:
    """Return lowercase executable name of the active Windows app (e.g. 'chrome.exe')."""
    if sys.platform != "win32":
        return ""
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ""
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == 0:
            return ""

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
        if not handle:
            return ""
        try:
            buf_size = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(buf_size.value)
            if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(buf_size)):
                return Path(buf.value).name.lower()
            return ""
        finally:
            kernel32.CloseHandle(handle)
    except Exception as exc:
        logger.debug("Foreground app lookup failed: %s", exc)
        return ""


def is_foreground_fullscreen() -> bool:
    """Return True if the active Windows window covers its monitor completely."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return False

        class RECT(ctypes.Structure):
            _fields_ = [("left", wintypes.LONG), ("top", wintypes.LONG), ("right", wintypes.LONG), ("bottom", wintypes.LONG)]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", RECT), ("rcWork", RECT), ("dwFlags", wintypes.DWORD)]

        win_rect = RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(win_rect)):
            return False

        MONITOR_DEFAULTTONEAREST = 2
        hmon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
        if not hmon:
            return False

        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if not user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            return False

        mr = mi.rcMonitor
        return (
            win_rect.left <= mr.left
            and win_rect.top <= mr.top
            and win_rect.right >= mr.right
            and win_rect.bottom >= mr.bottom
        )
    except Exception:
        return False


def build_startup_command(executable_path: Optional[str] = None, script_path: Optional[str] = None) -> str:
    """Build the quoted HKCU Run command string for launching HandFlow at sign-in."""
    if getattr(sys, "frozen", False):
        exe = executable_path or sys.executable
        return f'"{exe}" --tray'
    python_exe = executable_path or sys.executable
    target_script = script_path or str(Path(__file__).resolve().parents[2] / "app.py")
    return f'"{python_exe}" "{target_script}" --tray'


def set_windows_startup(enabled: bool, command: Optional[str] = None) -> Tuple[bool, str]:
    """Enable or disable launching HandFlow automatically when Windows signs in."""
    if sys.platform != "win32":
        return False, "Start with Windows is only available on Windows."
    try:
        import winreg  # type: ignore

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _STARTUP_REG_PATH, 0, winreg.KEY_SET_VALUE) as key:
            if enabled:
                cmd = command or build_startup_command()
                winreg.SetValueEx(key, _STARTUP_VALUE_NAME, 0, winreg.REG_SZ, cmd)
                return True, "Enabled start with Windows."
            try:
                winreg.DeleteValue(key, _STARTUP_VALUE_NAME)
            except FileNotFoundError:
                pass
            return True, "Disabled start with Windows."
    except Exception as exc:
        logger.error("Could not update Windows startup entry: %s", exc)
        return False, f"Failed updating Windows startup setting: {exc}"
