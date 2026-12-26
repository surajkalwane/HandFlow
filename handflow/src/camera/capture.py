"""Webcam capture controller with clean release, mirroring, and retry recovery."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Callable, Optional, Tuple


class CameraStatus(Enum):
    IDLE = "idle"
    OPEN = "open"
    PAUSED = "paused"
    UNAVAILABLE = "unavailable"
    PERMISSION_DENIED = "permission_denied"
    BUSY = "busy"


@dataclass(frozen=True)
class CameraConfig:
    device_index: int = 0
    width: int = 640
    height: int = 360
    target_fps: int = 24
    mirror: bool = True


@dataclass(frozen=True)
class CameraResult:
    ok: bool
    status: CameraStatus
    message: str = ""
    fix_hint: str = ""


def default_backend_factory(index: int) -> Any:
    """Create an OpenCV VideoCapture lazily so unit tests need no webcam."""
    import cv2  # type: ignore

    # Prefer DirectShow on Windows for faster camera release, fall back otherwise.
    cap = cv2.VideoCapture(index, getattr(cv2, "CAP_DSHOW", 0))
    if not cap.isOpened():
        cap.release()
        cap = cv2.VideoCapture(index)
    return cap


class CameraController:
    """Manages one webcam device safely outside the UI thread."""

    def __init__(
        self,
        config: Optional[CameraConfig] = None,
        backend_factory: Callable[[int], Any] = default_backend_factory,
    ) -> None:
        self.config = config or CameraConfig()
        self._backend_factory = backend_factory
        self._capture: Optional[Any] = None
        self.status: CameraStatus = CameraStatus.IDLE
        self.last_error: str = ""
        self.last_fix_hint: str = ""

    @property
    def is_open(self) -> bool:
        return self._capture is not None and bool(self._capture.isOpened())

    def open(self) -> CameraResult:
        """Open the configured webcam and apply low-overhead resolution settings."""
        if self.is_open:
            self.status = CameraStatus.OPEN
            return CameraResult(True, self.status, "Camera is ready.")

        try:
            cap = self._backend_factory(self.config.device_index)
        except Exception as exc:  # pragma: no cover - hardware-specific failure
            return self._set_error(
                CameraStatus.UNAVAILABLE,
                f"Could not access camera index {self.config.device_index}: {exc}",
                "Check that your webcam is connected, then select Retry.",
            )

        if cap is None or not cap.isOpened():
            if cap is not None:
                cap.release()
            return self._set_error(
                CameraStatus.BUSY,
                f"Camera {self.config.device_index} could not be opened.",
                "Close Zoom, Teams, or browser tabs using the webcam, verify Windows Camera privacy settings, then click Retry.",
            )

        # Configure low-latency, low-CPU capture settings.
        try:
            cap.set(3, self.config.width)   # CAP_PROP_FRAME_WIDTH
            cap.set(4, self.config.height)  # CAP_PROP_FRAME_HEIGHT
            cap.set(5, self.config.target_fps)  # CAP_PROP_FPS
        except Exception:
            pass

        self._capture = cap
        self.status = CameraStatus.OPEN
        self.last_error = ""
        self.last_fix_hint = ""
        return CameraResult(True, self.status, "Camera connected locally.")

    def read_frame(self) -> Tuple[bool, Optional[Any]]:
        """Read one frame and mirror horizontally if enabled."""
        if not self.is_open or self._capture is None:
            return False, None

        ok, frame = self._capture.read()
        if not ok or frame is None:
            self._set_error(
                CameraStatus.UNAVAILABLE,
                "Webcam stopped delivering frames.",
                "Reconnect the webcam or close other apps using it, then click Retry.",
            )
            self.release()
            return False, None

        if self.config.mirror:
            try:
                import cv2  # type: ignore

                frame = cv2.flip(frame, 1)
            except Exception:
                pass

        return True, frame

    def pause(self) -> None:
        """Completely release the webcam hardware while paused."""
        self.release()
        self.status = CameraStatus.PAUSED

    def resume(self) -> CameraResult:
        """Reopen the webcam cleanly after a pause."""
        return self.open()

    def release(self) -> None:
        """Release underlying capture handle cleanly."""
        if self._capture is not None:
            try:
                self._capture.release()
            finally:
                self._capture = None
        if self.status == CameraStatus.OPEN:
            self.status = CameraStatus.IDLE

    def _set_error(self, status: CameraStatus, message: str, fix_hint: str) -> CameraResult:
        self.status = status
        self.last_error = message
        self.last_fix_hint = fix_hint
        return CameraResult(False, status, message, fix_hint)
