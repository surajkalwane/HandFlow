"""Unit tests for HandFlow Stage 7: PyInstaller packaging specs and frozen resource paths."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

from src.utils.paths import get_base_dir, get_model_path

HANDFLOW_ROOT = Path(__file__).resolve().parents[1]


class Stage7PackagingTests(unittest.TestCase):
    def test_pyinstaller_spec_and_windows_build_script_exist(self) -> None:
        spec = HANDFLOW_ROOT / "handflow.spec"
        bat = HANDFLOW_ROOT / "build_windows.bat"
        self.assertTrue(spec.exists(), "handflow.spec must exist")
        self.assertTrue(bat.exists(), "build_windows.bat must exist")

        spec_text = spec.read_text(encoding="utf-8")
        self.assertIn("gesture_recognizer.task", spec_text)
        self.assertIn("console=False", spec_text)
        self.assertIn("COLLECT(", spec_text)
        self.assertIn("pynput.keyboard._win32", spec_text)
        self.assertIn("mediapipe.tasks.python.vision", spec_text)
        self.assertIn("src.utils.performance", spec_text)

        bat_text = bat.read_text(encoding="utf-8")
        self.assertIn("unittest discover", bat_text)
        self.assertIn("pyinstaller --noconfirm handflow.spec", bat_text)

    def test_frozen_meipass_model_path_resolution(self) -> None:
        with mock.patch.object(sys, "frozen", True, create=True), mock.patch.object(
            sys, "_MEIPASS", "/tmp/handflow_bundle", create=True
        ):
            self.assertEqual(get_base_dir(), Path("/tmp/handflow_bundle"))
            self.assertEqual(
                get_model_path(),
                Path("/tmp/handflow_bundle") / "assets" / "models" / "gesture_recognizer.task",
            )


if __name__ == "__main__":
    unittest.main()
