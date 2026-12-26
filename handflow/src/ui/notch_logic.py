"""Pure geometry, styling, and interruptible spring animation logic for the HandFlow notch.

Kept free of Qt/Win32 imports so it runs identically in headless unit tests and on Windows.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Dict, Tuple


class NotchMode(str, Enum):
    IDLE = "idle"
    EXPANDED = "expanded"
    PERSISTENT = "persistent"


@dataclass(frozen=True)
class ScreenGeometry:
    """Logical monitor rectangle (in device-independent pixels)."""

    x: int
    y: int
    width: int
    height: int
    scale_factor: float = 1.0


@dataclass(frozen=True)
class NotchStyleConfig:
    idle_width: int = 132
    idle_height: int = 18
    idle_corner_radius: int = 10
    expanded_width: int = 248
    expanded_height: int = 36
    expanded_corner_radius: int = 14
    auto_hide_ms: int = 1600
    spring_stiffness: float = 240.0
    spring_damping: float = 26.0
    hide_in_fullscreen: bool = True
    background_hex: str = "#000000"


DEFAULT_NOTCH_STYLE = NotchStyleConfig()


@dataclass(frozen=True)
class NotchStatusSpec:
    message: str
    icon_kind: str
    accent_hex: str
    persistent: bool = False


NOTCH_STATUS_SPECS: Dict[str, NotchStatusSpec] = {
    "Ready": NotchStatusSpec("Ready", "ready", "#22C55E", persistent=False),
    "Next tab": NotchStatusSpec("Next tab", "next_tab", "#3B82F6", persistent=False),
    "Previous tab": NotchStatusSpec("Previous tab", "prev_tab", "#3B82F6", persistent=False),
    "Recent tabs": NotchStatusSpec("Recent tabs", "recent_tabs", "#3B82F6", persistent=False),
    "Next application": NotchStatusSpec("Next application", "next_app", "#3B82F6", persistent=False),
    "Previous application": NotchStatusSpec("Previous application", "prev_app", "#3B82F6", persistent=False),
    "Paused": NotchStatusSpec("Paused", "paused", "#F59E0B", persistent=True),
    "Camera unavailable": NotchStatusSpec("Camera unavailable", "error", "#EF4444", persistent=True),
}


def get_status_spec(message: str) -> NotchStatusSpec:
    """Look up icon/accent metadata for a notch message, falling back cleanly."""
    clean = (message or "").strip()
    if clean in NOTCH_STATUS_SPECS:
        return NOTCH_STATUS_SPECS[clean]
    if "unavailable" in clean.lower():
        return NOTCH_STATUS_SPECS["Camera unavailable"]
    if "pause" in clean.lower():
        return NOTCH_STATUS_SPECS["Paused"]
    if not clean:
        return NotchStatusSpec("", "idle", "#6B7280", persistent=False)
    return NotchStatusSpec(clean, "action", "#3B82F6", persistent=False)


def compute_notch_rect(
    screen: ScreenGeometry,
    notch_width: float,
    notch_height: float,
) -> Tuple[int, int, int, int]:
    """Compute top-edge horizontally centered (x, y, width, height) on a monitor."""
    w = max(1, int(round(notch_width)))
    h = max(1, int(round(notch_height)))
    # Clamp inside narrow displays without ever drifting off the top edge.
    clamped_w = min(w, max(1, screen.width))
    x = int(round(screen.x + (screen.width - clamped_w) / 2.0))
    y = int(screen.y)
    return (x, y, clamped_w, h)


def should_hide_for_fullscreen(foreground_covers_monitor: bool, hide_in_fullscreen: bool = True) -> bool:
    """Return True when the notch should step aside for a fullscreen application."""
    return bool(hide_in_fullscreen and foreground_covers_monitor)


@dataclass(frozen=True)
class NotchStateSnapshot:
    width: float
    height: float
    corner_radius: float
    content_opacity: float
    mode: NotchMode
    message: str
    icon_kind: str
    accent_hex: str
    settled: bool


class NotchAnimator:
    """Interruptible spring-interpolated controller for notch size, radius, and content fade.

    Reversing from expanding -> collapsing (or switching messages) mid-flight preserves
    current position and velocity so there is never a jump or flicker.
    """

    def __init__(self, config: NotchStyleConfig = DEFAULT_NOTCH_STYLE) -> None:
        self._config = config
        self._mode = NotchMode.IDLE
        self._message = ""
        self._spec = get_status_spec("")
        self._collapse_at_ms: int | None = None

        self._w = float(config.idle_width)
        self._h = float(config.idle_height)
        self._r = float(config.idle_corner_radius)
        self._opacity = 0.0

        self._vw = 0.0
        self._vh = 0.0
        self._vr = 0.0
        self._vop = 0.0

    def _targets(self) -> Tuple[float, float, float, float]:
        if self._mode == NotchMode.IDLE:
            return (
                float(self._config.idle_width),
                float(self._config.idle_height),
                float(self._config.idle_corner_radius),
                0.0,
            )
        return (
            float(self._config.expanded_width),
            float(self._config.expanded_height),
            float(self._config.expanded_corner_radius),
            1.0,
        )

    def show_message(
        self,
        message: str,
        now_ms: int,
        *,
        persistent: bool | None = None,
        auto_hide_ms: int | None = None,
    ) -> None:
        spec = get_status_spec(message)
        is_persistent = spec.persistent if persistent is None else persistent
        self._spec = spec
        self._message = spec.message
        if not spec.message:
            self.collapse()
            return
        self._mode = NotchMode.PERSISTENT if is_persistent else NotchMode.EXPANDED
        if is_persistent:
            self._collapse_at_ms = None
        else:
            delay = self._config.auto_hide_ms if auto_hide_ms is None else max(250, auto_hide_ms)
            self._collapse_at_ms = now_ms + delay

    def collapse(self) -> None:
        self._mode = NotchMode.IDLE
        self._collapse_at_ms = None

    def _spring_step(self, value: float, velocity: float, target: float, dt: float) -> Tuple[float, float]:
        k = self._config.spring_stiffness
        c = self._config.spring_damping
        accel = (target - value) * k - velocity * c
        new_vel = velocity + accel * dt
        new_val = value + new_vel * dt
        if abs(target - new_val) < 0.08 and abs(new_vel) < 0.4:
            return target, 0.0
        return new_val, new_vel

    def tick(self, dt_sec: float, now_ms: int) -> NotchStateSnapshot:
        # Auto-collapse after transient action/ready messages finish breathing.
        if self._mode == NotchMode.EXPANDED and self._collapse_at_ms is not None and now_ms >= self._collapse_at_ms:
            self.collapse()

        # Clamp dt so a brief OS stall never explodes spring integration.
        dt = max(0.001, min(0.05, dt_sec))
        tw, th, tr, top = self._targets()

        self._w, self._vw = self._spring_step(self._w, self._vw, tw, dt)
        self._h, self._vh = self._spring_step(self._h, self._vh, th, dt)
        self._r, self._vr = self._spring_step(self._r, self._vr, tr, dt)

        # Opacity uses a crisp clamped spring so it never overshoots outside [0, 1].
        self._opacity, self._vop = self._spring_step(self._opacity, self._vop, top, dt)
        if abs(top - self._opacity) < 0.015 and abs(self._vop) < 0.08:
            self._opacity = top
            self._vop = 0.0
        clamped_op = max(0.0, min(1.0, self._opacity))

        settled = (
            self._vw == 0.0
            and self._vh == 0.0
            and self._vr == 0.0
            and self._vop == 0.0
            and self._w == tw
            and self._h == th
            and self._r == tr
            and clamped_op == top
        )

        # Clamp minimum positive dimensions while preserving smooth spring feel.
        return NotchStateSnapshot(
            width=max(48.0, self._w),
            height=max(10.0, self._h),
            corner_radius=max(4.0, self._r),
            content_opacity=clamped_op,
            mode=self._mode,
            message=self._message,
            icon_kind=self._spec.icon_kind,
            accent_hex=self._spec.accent_hex,
            settled=settled,
        )

    def snapshot(self) -> NotchStateSnapshot:
        return self.tick(0.001, 0 if self._collapse_at_ms is None else self._collapse_at_ms - 1)
