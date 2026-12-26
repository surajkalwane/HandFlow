"""Automated unit tests for HandFlow Stage 1 (no webcam hardware required)."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from src.camera.capture import CameraConfig, CameraController, CameraStatus
from src.gestures.detector import (
    HandLandmark,
    HandObservation,
    compute_palm_center,
    select_primary_hand,
    validate_model_file,
)


class FakeCapture:
    def __init__(self, opened: bool = True, read_ok: bool = True) -> None:
        self._opened = opened
        self.read_ok = read_ok
        self.released = False
        self.props = {}

    def isOpened(self) -> bool:
        return self._opened and not self.released

    def set(self, key: int, value: float) -> bool:
        self.props[key] = value
        return True

    def read(self):
        if not self.isOpened() or not self.read_ok:
            return False, None
        return True, [[0, 0, 0]]

    def release(self) -> None:
        self.released = True
        self._opened = False


class Stage1Tests(unittest.TestCase):
    def test_camera_open_pause_releases_and_resume_reopens(self) -> None:
        created = []

        def factory(_idx: int) -> FakeCapture:
            cap = FakeCapture(opened=True)
            created.append(cap)
            return cap

        controller = CameraController(CameraConfig(mirror=False), backend_factory=factory)
        result = controller.open()
        self.assertTrue(result.ok)
        self.assertEqual(controller.status, CameraStatus.OPEN)
        self.assertTrue(controller.is_open)

        controller.pause()
        self.assertEqual(controller.status, CameraStatus.PAUSED)
        self.assertFalse(controller.is_open)
        self.assertTrue(created[0].released)

        resume = controller.resume()
        self.assertTrue(resume.ok)
        self.assertEqual(len(created), 2)
        self.assertEqual(controller.status, CameraStatus.OPEN)

    def test_camera_busy_reports_fix_hint_without_crash(self) -> None:
        controller = CameraController(backend_factory=lambda _i: FakeCapture(opened=False))
        result = controller.open()
        self.assertFalse(result.ok)
        self.assertEqual(result.status, CameraStatus.BUSY)
        self.assertIn("Close", result.fix_hint)

    def test_camera_disconnect_releases_and_recovers_on_retry(self) -> None:
        state = {"read_ok": False}

        def factory(_i: int) -> FakeCapture:
            return FakeCapture(opened=True, read_ok=state["read_ok"])

        controller = CameraController(CameraConfig(mirror=False), backend_factory=factory)
        self.assertTrue(controller.open().ok)

        ok, frame = controller.read_frame()
        self.assertFalse(ok)
        self.assertIsNone(frame)
        self.assertEqual(controller.status, CameraStatus.UNAVAILABLE)
        self.assertFalse(controller.is_open)

        state["read_ok"] = True
        self.assertTrue(controller.open().ok)
        ok, frame = controller.read_frame()
        self.assertTrue(ok)
        self.assertIsNotNone(frame)

    def test_validate_model_file_missing_and_corrupted(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            missing = Path(tmp) / "gesture_recognizer.task"
            ok, msg = validate_model_file(missing)
            self.assertFalse(ok)
            self.assertIn("not found", msg)

            corrupt = Path(tmp) / "tiny.task"
            corrupt.write_bytes(b"bad")
            ok, msg = validate_model_file(corrupt)
            self.assertFalse(ok)
            self.assertIn("corrupted", msg)

            valid = Path(tmp) / "valid.task"
            valid.write_bytes(b"x" * 2048)
            ok, _ = validate_model_file(valid)
            self.assertTrue(ok)

    def test_select_primary_hand_prefers_configured_handedness(self) -> None:
        left = HandObservation("Open_Palm", 0.91, "Left")
        right = HandObservation("Open_Palm", 0.84, "Right")
        chosen = select_primary_hand([left, right], preferred_handedness="Right")
        self.assertEqual(chosen, right)

    def test_compute_palm_center(self) -> None:
        landmarks = [HandLandmark(0.0, 0.0, 0.0) for _ in range(21)]
        for i, (x, y) in zip((0, 5, 9, 13, 17), ((0.5, 0.8), (0.4, 0.4), (0.5, 0.4), (0.6, 0.4), (0.7, 0.5))):
            landmarks[i] = HandLandmark(x, y, 0.0)
        cx, cy = compute_palm_center(landmarks)
        self.assertAlmostEqual(cx, 0.54, places=2)
        self.assertAlmostEqual(cy, 0.50, places=2)


if __name__ == "__main__":
    unittest.main()
