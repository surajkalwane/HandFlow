"""Safe Windows keyboard shortcut execution via pynput (Stage 3).

Design guarantees:
- Lazy-imports pynput so automated tests run headless without an X11/Win32 display.
- Always releases held modifier keys (Ctrl/Alt/Shift/Win) in a finally block so
  keys can never get stuck down even if an OS error occurs mid-shortcut.
- Refuses to execute unknown, empty, or modifier-only shortcuts.
- Refuses to execute while paused or when camera_available is False.
- Supports a dry_run mode for safe local testing before enabling live keystrokes.
- Includes a small secondary rate-limit guard on top of the state machine cooldown.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Callable, Dict, List, Optional, Protocol, Tuple

logger = logging.getLogger("handflow.actions")

MODIFIER_ALIASES: Dict[str, str] = {
    "ctrl": "ctrl",
    "control": "ctrl",
    "alt": "alt",
    "option": "alt",
    "shift": "shift",
    "win": "cmd",
    "windows": "cmd",
    "meta": "cmd",
    "super": "cmd",
    "cmd": "cmd",
}

MODIFIER_ORDER: Tuple[str, ...] = ("ctrl", "alt", "shift", "cmd")

SPECIAL_KEY_ALIASES: Dict[str, str] = {
    "tab": "tab",
    "enter": "enter",
    "return": "enter",
    "esc": "esc",
    "escape": "esc",
    "space": "space",
    "spacebar": "space",
    "backspace": "backspace",
    "delete": "delete",
    "del": "delete",
    "up": "up",
    "arrowup": "up",
    "down": "down",
    "arrowdown": "down",
    "left": "left",
    "arrowleft": "left",
    "right": "right",
    "arrowright": "right",
    "home": "home",
    "end": "end",
    "pageup": "page_up",
    "pgup": "page_up",
    "pagedown": "page_down",
    "pgdn": "page_down",
    "insert": "insert",
    "printscreen": "print_screen",
}

DEFAULT_GESTURE_SHORTCUTS: Dict[str, str] = {
    "palm_swipe_right": "Ctrl + Tab",
    "palm_swipe_left": "Ctrl + Shift + Tab",
    "palm_swipe_up": "Ctrl + Shift + A",
    "fist_swipe_right": "Alt + Tab",
    "fist_swipe_left": "Alt + Shift + Tab",
    "palm_swipe_down": "",
    "two_fingers": "",
    "thumb_up": "",
}

DEFAULT_ACTION_LABELS: Dict[str, str] = {
    "palm_swipe_right": "Next tab",
    "palm_swipe_left": "Previous tab",
    "palm_swipe_up": "Recent tabs",
    "fist_swipe_right": "Next application",
    "fist_swipe_left": "Previous application",
    "palm_swipe_down": "Custom action",
    "two_fingers": "Two fingers action",
    "thumb_up": "Thumb up action",
}

# Gestures handled internally by HandFlow (never emit OS keyboard shortcuts).
INTERNAL_GESTURES = frozenset({"fist_hold"})


@dataclass(frozen=True)
class ParsedShortcut:
    raw: str
    modifiers: Tuple[str, ...]
    key: str


@dataclass(frozen=True)
class ActionExecutionResult:
    executed: bool
    gesture_id: str
    label: str
    shortcut: Optional[str] = None
    dry_run: bool = False
    reason: Optional[str] = None


class KeyBackend(Protocol):
    """Minimal key press/release abstraction for OS execution and unit tests."""

    def press(self, key_name: str) -> None: ...
    def release(self, key_name: str) -> None: ...


class PynputKeyBackend:
    """Real keyboard backend using pynput (imported lazily on Windows/desktop)."""

    def __init__(self) -> None:
        from pynput.keyboard import Controller, Key  # type: ignore

        self._controller = Controller()
        self._key_enum = Key

    def _resolve(self, key_name: str):
        key_map = {
            "ctrl": self._key_enum.ctrl,
            "alt": self._key_enum.alt,
            "shift": self._key_enum.shift,
            "cmd": self._key_enum.cmd,
            "tab": self._key_enum.tab,
            "enter": self._key_enum.enter,
            "esc": self._key_enum.esc,
            "space": self._key_enum.space,
            "backspace": self._key_enum.backspace,
            "delete": self._key_enum.delete,
            "up": self._key_enum.up,
            "down": self._key_enum.down,
            "left": self._key_enum.left,
            "right": self._key_enum.right,
            "home": self._key_enum.home,
            "end": self._key_enum.end,
            "page_up": self._key_enum.page_up,
            "page_down": self._key_enum.page_down,
            "insert": self._key_enum.insert,
        }
        if key_name in key_map:
            return key_map[key_name]
        if key_name.startswith("f") and key_name[1:].isdigit():
            fn_num = int(key_name[1:])
            if 1 <= fn_num <= 24 and hasattr(self._key_enum, key_name):
                return getattr(self._key_enum, key_name)
        if key_name == "print_screen" and hasattr(self._key_enum, "print_screen"):
            return self._key_enum.print_screen
        if len(key_name) == 1:
            return key_name
        raise ValueError(f"Unsupported key token: {key_name!r}")

    def press(self, key_name: str) -> None:
        self._controller.press(self._resolve(key_name))

    def release(self, key_name: str) -> None:
        self._controller.release(self._resolve(key_name))


def parse_shortcut(raw_shortcut: str) -> Tuple[Optional[ParsedShortcut], Optional[str]]:
    """Parse a human-readable shortcut like 'Ctrl + Shift + Tab'.

    Returns (ParsedShortcut, None) on success or (None, error_message) on invalid input.
    """
    if not raw_shortcut or not raw_shortcut.strip():
        return None, "No shortcut configured."

    parts = [p.strip() for p in raw_shortcut.split("+") if p.strip()]
    if not parts:
        return None, "No shortcut configured."

    found_modifiers: List[str] = []
    main_keys: List[str] = []

    for token in parts:
        low = token.lower()
        compact = low.replace(" ", "").replace("-", "").replace("_", "")
        if low in MODIFIER_ALIASES:
            canon = MODIFIER_ALIASES[low]
            if canon not in found_modifiers:
                found_modifiers.append(canon)
        elif compact in SPECIAL_KEY_ALIASES:
            main_keys.append(SPECIAL_KEY_ALIASES[compact])
        elif len(compact) >= 2 and compact.startswith("f") and compact[1:].isdigit():
            fn_num = int(compact[1:])
            if 1 <= fn_num <= 24:
                main_keys.append(f"f{fn_num}")
            else:
                return None, f"Unsupported function key: {token}"
        elif len(token) == 1 and token.isprintable():
            main_keys.append(token.lower())
        else:
            return None, f"Unknown key token: {token}"

    if not main_keys:
        return None, "Shortcut must include a main key (not only modifiers)."
    if len(main_keys) > 1:
        return None, f"Shortcut can only have one main key (got {', '.join(main_keys)})."

    ordered_mods = tuple(m for m in MODIFIER_ORDER if m in found_modifiers)
    return ParsedShortcut(raw=raw_shortcut.strip(), modifiers=ordered_mods, key=main_keys[0]), None


class ShortcutExecutor:
    """Executes mapped Windows keyboard shortcuts safely with stuck-key protection."""

    def __init__(
        self,
        backend: Optional[KeyBackend] = None,
        bindings: Optional[Dict[str, str]] = None,
        labels: Optional[Dict[str, str]] = None,
        *,
        dry_run: bool = False,
        min_interval_ms: int = 250,
        hold_ms: int = 35,
        sleep_fn: Callable[[float], None] = time.sleep,
        clock_ms_fn: Callable[[], int] = lambda: int(time.monotonic() * 1000),
    ) -> None:
        self._backend = backend
        self._bindings: Dict[str, str] = dict(DEFAULT_GESTURE_SHORTCUTS if bindings is None else bindings)
        self._labels: Dict[str, str] = dict(DEFAULT_ACTION_LABELS if labels is None else labels)
        self.dry_run = dry_run
        self._min_interval_ms = max(0, min_interval_ms)
        self._hold_sec = max(0.0, hold_ms / 1000.0)
        self._sleep = sleep_fn
        self._clock_ms = clock_ms_fn
        self._last_executed_ms: Optional[int] = None

    def set_bindings(self, bindings: Dict[str, str]) -> None:
        self._bindings = dict(bindings)

    def get_shortcut(self, gesture_id: str) -> str:
        return self._bindings.get(gesture_id, "").strip()

    def get_label(self, gesture_id: str) -> str:
        return self._labels.get(gesture_id, gesture_id.replace("_", " ").title())

    def execute_gesture(
        self,
        gesture_id: str,
        *,
        paused: bool = False,
        camera_available: bool = True,
        timestamp_ms: Optional[int] = None,
    ) -> ActionExecutionResult:
        label = self.get_label(gesture_id)

        if gesture_id in INTERNAL_GESTURES:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label="Pause / Resume",
                reason="Handled internally (no keyboard shortcut).",
            )

        if paused:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                reason="Skipped because HandFlow is paused.",
            )

        if not camera_available:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                reason="Skipped because camera is unavailable.",
            )

        raw_shortcut = self.get_shortcut(gesture_id)
        parsed, parse_err = parse_shortcut(raw_shortcut)
        if parsed is None:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                shortcut=raw_shortcut or None,
                reason=parse_err or "No valid shortcut configured.",
            )

        now_ms = self._clock_ms() if timestamp_ms is None else timestamp_ms
        if self._last_executed_ms is not None and (now_ms - self._last_executed_ms) < self._min_interval_ms:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                shortcut=parsed.raw,
                reason="Secondary safety cooldown active.",
            )

        if self.dry_run:
            self._last_executed_ms = now_ms
            logger.info("[DRY RUN] %s -> %s", label, parsed.raw)
            return ActionExecutionResult(
                executed=True,
                gesture_id=gesture_id,
                label=label,
                shortcut=parsed.raw,
                dry_run=True,
            )

        if self._backend is None:
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                shortcut=parsed.raw,
                reason="Keyboard backend is not initialized.",
            )

        pressed_mods: List[str] = []
        main_pressed = False
        try:
            for mod in parsed.modifiers:
                self._backend.press(mod)
                pressed_mods.append(mod)

            self._backend.press(parsed.key)
            main_pressed = True

            # Brief hold helps Windows reliably register Alt + Tab / Ctrl + Tab.
            if self._hold_sec > 0:
                self._sleep(self._hold_sec)
        except Exception as exc:
            logger.error("Failed executing shortcut %s: %s", parsed.raw, exc)
            return ActionExecutionResult(
                executed=False,
                gesture_id=gesture_id,
                label=label,
                shortcut=parsed.raw,
                reason=f"Shortcut execution failed: {exc}",
            )
        finally:
            if main_pressed:
                try:
                    self._backend.release(parsed.key)
                except Exception as exc:
                    logger.warning("Failed releasing key %s: %s", parsed.key, exc)
            for mod in reversed(pressed_mods):
                try:
                    self._backend.release(mod)
                except Exception as exc:
                    logger.warning("Failed releasing modifier %s: %s", mod, exc)

        self._last_executed_ms = now_ms
        logger.info("Executed %s -> %s", label, parsed.raw)
        return ActionExecutionResult(
            executed=True,
            gesture_id=gesture_id,
            label=label,
            shortcut=parsed.raw,
            dry_run=False,
        )


class GlobalHotkeyListener:
    """Global Ctrl + Alt + G pause/resume hotkey listener using pynput."""

    def __init__(self, on_toggle_pause: Callable[[], None], hotkey: str = "<ctrl>+<alt>+g") -> None:
        self._on_toggle_pause = on_toggle_pause
        self._hotkey = hotkey
        self._listener = None

    def start(self) -> Tuple[bool, str]:
        if self._listener is not None:
            return True, "Global hotkey already active."
        try:
            from pynput import keyboard  # type: ignore

            self._listener = keyboard.GlobalHotKeys({self._hotkey: self._on_toggle_pause})
            self._listener.start()
            return True, f"Global hotkey active ({self._hotkey})."
        except Exception as exc:
            self._listener = None
            logger.warning("Could not start global hotkey %s: %s", self._hotkey, exc)
            return False, f"Global hotkey unavailable ({exc}). Use P in the preview window to pause/resume."

    def stop(self) -> None:
        if self._listener is not None:
            try:
                self._listener.stop()
            except Exception:
                pass
            self._listener = None
