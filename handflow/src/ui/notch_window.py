"""PySide6 floating MacBook-style dynamic notch overlay for Windows (Stage 4).

Technical guarantees:
- Always on top, frameless, flat black, attached flush to the top screen edge.
- Rounded bottom corners only (top edge stays flat against monitor top).
- Click-through and never takes keyboard focus (Qt flags + Win32 WS_EX_NOACTIVATE /
  WS_EX_TRANSPARENT / WS_EX_TOOLWINDOW extended styles on Windows).
- Multi-monitor & DPI-scaling aware via QGuiApplication screen geometry signals.
- Timer sleeps completely once spring animation settles for near-zero idle CPU usage.
"""

from __future__ import annotations

import logging
import sys
import time
from typing import Optional

from .notch_logic import (
    DEFAULT_NOTCH_STYLE,
    NotchAnimator,
    NotchStateSnapshot,
    NotchStyleConfig,
    ScreenGeometry,
    compute_notch_rect,
    should_hide_for_fullscreen,
)

logger = logging.getLogger("handflow.notch")

# Win32 extended style flags for click-through, non-activating overlay windows.
_GWL_EXSTYLE = -20
_WS_EX_LAYERED = 0x00080000
_WS_EX_TRANSPARENT = 0x00000020
_WS_EX_NOACTIVATE = 0x08000000
_WS_EX_TOOLWINDOW = 0x00000080


def apply_windows_clickthrough_styles(hwnd: int) -> bool:
    """Apply click-through and zero-focus-steal Win32 extended styles on Windows."""
    if sys.platform != "win32" or not hwnd:
        return False
    try:
        import ctypes

        user32 = ctypes.windll.user32
        get_long = getattr(user32, "GetWindowLongPtrW", user32.GetWindowLongW)
        set_long = getattr(user32, "SetWindowLongPtrW", user32.SetWindowLongW)
        current = get_long(hwnd, _GWL_EXSTYLE)
        desired = current | _WS_EX_LAYERED | _WS_EX_TRANSPARENT | _WS_EX_NOACTIVATE | _WS_EX_TOOLWINDOW
        set_long(hwnd, _GWL_EXSTYLE, desired)
        return True
    except Exception as exc:
        logger.warning("Could not apply Win32 click-through styles: %s", exc)
        return False


def create_dynamic_notch(
    *,
    monitor_index: int = 0,
    style: NotchStyleConfig = DEFAULT_NOTCH_STYLE,
):
    """Instantiate the PySide6 DynamicNotchWindow (lazy Qt import)."""
    from PySide6.QtCore import QRectF, Qt, QTimer  # type: ignore
    from PySide6.QtGui import QColor, QFont, QGuiApplication, QPainter, QPainterPath, QPen  # type: ignore
    from PySide6.QtWidgets import QWidget  # type: ignore

    class DynamicNotchWindow(QWidget):
        def __init__(self) -> None:
            super().__init__(None)
            self._style = style
            self._monitor_index = monitor_index
            self._animator = NotchAnimator(style)
            self._last_tick_ms = int(time.monotonic() * 1000)
            self._current: NotchStateSnapshot = self._animator.snapshot()
            self._fullscreen_hidden = False

            self.setWindowFlags(
                Qt.WindowType.FramelessWindowHint
                | Qt.WindowType.WindowStaysOnTopHint
                | Qt.WindowType.Tool
                | Qt.WindowType.WindowTransparentForInput
                | Qt.WindowType.WindowDoesNotAcceptFocus
            )
            self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
            self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivation, True)
            self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
            self.setFocusPolicy(Qt.FocusPolicy.NoFocus)

            self._font = QFont("Segoe UI", 9, QFont.Weight.DemiBold)
            self._timer = QTimer(self)
            self._timer.setInterval(16)  # ~60 FPS only while animating
            self._timer.timeout.connect(self._on_tick)

            self._collapse_timer = QTimer(self)
            self._collapse_timer.setSingleShot(True)
            self._collapse_timer.timeout.connect(self._on_auto_collapse)

            app = QGuiApplication.instance()
            if app is not None:
                app.screenAdded.connect(lambda _s: self._reposition())
                app.screenRemoved.connect(lambda _s: self._reposition())
                for scr in app.screens():
                    scr.geometryChanged.connect(lambda _g: self._reposition())

            self._reposition()

        def _active_screen_geometry(self) -> ScreenGeometry:
            app = QGuiApplication.instance()
            screens = app.screens() if app is not None else []
            if not screens:
                return ScreenGeometry(0, 0, 1920, 1080, 1.0)
            idx = max(0, min(self._monitor_index, len(screens) - 1))
            scr = screens[idx]
            geo = scr.geometry()
            return ScreenGeometry(
                x=int(geo.x()),
                y=int(geo.y()),
                width=int(geo.width()),
                height=int(geo.height()),
                scale_factor=float(scr.devicePixelRatio() or 1.0),
            )

        def set_monitor_index(self, index: int) -> None:
            self._monitor_index = max(0, index)
            self._reposition()

        def set_fullscreen_state(self, foreground_covers_monitor: bool) -> None:
            hide = should_hide_for_fullscreen(foreground_covers_monitor, self._style.hide_in_fullscreen)
            if hide == self._fullscreen_hidden:
                return
            self._fullscreen_hidden = hide
            self.setVisible(not hide)

        def showEvent(self, event) -> None:  # noqa: N802
            super().showEvent(event)
            apply_windows_clickthrough_styles(int(self.winId()))

        def show_status(
            self,
            message: str,
            *,
            persistent: Optional[bool] = None,
            auto_hide_ms: Optional[int] = None,
        ) -> None:
            now_ms = int(time.monotonic() * 1000)
            self._animator.show_message(
                message,
                now_ms,
                persistent=persistent,
                auto_hide_ms=auto_hide_ms,
            )
            self._last_tick_ms = now_ms
            self._collapse_timer.stop()
            if message:
                is_pers = persistent if persistent is not None else message in ("Paused", "Camera unavailable")
                if not is_pers:
                    delay = self._style.auto_hide_ms if auto_hide_ms is None else max(250, auto_hide_ms)
                    self._collapse_timer.start(delay)
            if not self._timer.isActive():
                self._timer.start()

        def collapse(self) -> None:
            self._collapse_timer.stop()
            self._animator.collapse()
            self._last_tick_ms = int(time.monotonic() * 1000)
            if not self._timer.isActive():
                self._timer.start()

        def _on_auto_collapse(self) -> None:
            self._animator.collapse()
            if not self._timer.isActive():
                self._timer.start()

        def _reposition(self) -> None:
            screen = self._active_screen_geometry()
            x, y, w, h = compute_notch_rect(screen, self._current.width, self._current.height)
            self.setGeometry(x, y, w, h)

        def _on_tick(self) -> None:
            now_ms = int(time.monotonic() * 1000)
            dt_sec = max(0.001, (now_ms - self._last_tick_ms) / 1000.0)
            self._last_tick_ms = now_ms
            self._current = self._animator.tick(dt_sec, now_ms)
            self._reposition()
            self.update()
            if self._current.settled:
                self._timer.stop()

        def _draw_icon(self, painter: QPainter, cx: float, cy: float, kind: str, color: QColor) -> None:
            painter.save()
            pen = QPen(color, 1.8)
            pen.setCapStyle(Qt.PenCapStyle.RoundCap)
            pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
            painter.setPen(pen)
            painter.setBrush(Qt.BrushStyle.NoBrush)

            if kind == "ready":
                painter.setBrush(color)
                painter.setPen(Qt.PenStyle.NoPen)
                painter.drawEllipse(QRectF(cx - 4.0, cy - 4.0, 8.0, 8.0))
            elif kind in ("next_tab", "next_app"):
                painter.drawLine(int(cx - 5), int(cy), int(cx + 5), int(cy))
                painter.drawLine(int(cx + 1), int(cy - 4), int(cx + 5), int(cy))
                painter.drawLine(int(cx + 1), int(cy + 4), int(cx + 5), int(cy))
            elif kind in ("prev_tab", "prev_app"):
                painter.drawLine(int(cx + 5), int(cy), int(cx - 5), int(cy))
                painter.drawLine(int(cx - 1), int(cy - 4), int(cx - 5), int(cy))
                painter.drawLine(int(cx - 1), int(cy + 4), int(cx - 5), int(cy))
            elif kind == "recent_tabs":
                painter.drawLine(int(cx), int(cy + 5), int(cx), int(cy - 5))
                painter.drawLine(int(cx - 4), int(cy - 1), int(cx), int(cy - 5))
                painter.drawLine(int(cx + 4), int(cy - 1), int(cx), int(cy - 5))
            elif kind == "paused":
                painter.setBrush(color)
                painter.setPen(Qt.PenStyle.NoPen)
                painter.drawRect(QRectF(cx - 4.0, cy - 4.5, 2.8, 9.0))
                painter.drawRect(QRectF(cx + 1.2, cy - 4.5, 2.8, 9.0))
            elif kind == "error":
                painter.drawLine(int(cx - 4), int(cy - 4), int(cx + 4), int(cy + 4))
                painter.drawLine(int(cx + 4), int(cy - 4), int(cx - 4), int(cy + 4))
            else:
                painter.setBrush(color)
                painter.setPen(Qt.PenStyle.NoPen)
                painter.drawEllipse(QRectF(cx - 3.5, cy - 3.5, 7.0, 7.0))

            painter.restore()

        def paintEvent(self, _event) -> None:  # noqa: N802
            painter = QPainter(self)
            painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)

            w = float(self.width())
            h = float(self.height())
            r = min(self._current.corner_radius, h, w / 2.0)

            # Flat top edge attached to monitor top, rounded bottom corners only.
            path = QPainterPath()
            path.moveTo(0.0, 0.0)
            path.lineTo(w, 0.0)
            path.lineTo(w, h - r)
            path.quadTo(w, h, w - r, h)
            path.lineTo(r, h)
            path.quadTo(0.0, h, 0.0, h - r)
            path.closeSubpath()

            painter.fillPath(path, QColor(self._style.background_hex))

            op = self._current.content_opacity
            if op > 0.04 and self._current.message:
                painter.setOpacity(op)
                accent = QColor(self._current.accent_hex)
                self._draw_icon(painter, 18.0, h / 2.0, self._current.icon_kind, accent)

                painter.setFont(self._font)
                painter.setPen(QColor("#F3F4F6"))
                text_rect = QRectF(32.0, 0.0, max(10.0, w - 44.0), h)
                painter.drawText(
                    text_rect,
                    Qt.AlignmentFlag.AlignVCenter | Qt.AlignmentFlag.AlignLeft,
                    self._current.message,
                )

    return DynamicNotchWindow()
