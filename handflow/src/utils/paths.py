"""HandFlow local-only logging and resource path helpers."""

from __future__ import annotations

import logging
import sys
from pathlib import Path


def get_base_dir() -> Path:
    """Resolve the application root in both dev and PyInstaller builds."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parents[2]


def get_model_path(filename: str = "gesture_recognizer.task") -> Path:
    """Return the expected path to the local MediaPipe Tasks model."""
    return get_base_dir() / "assets" / "models" / filename


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    """Configure concise console logging that never records image frames."""
    logger = logging.getLogger("handflow")
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = logging.Formatter(
            fmt="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
            datefmt="%H:%M:%S",
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    logger.setLevel(level)
    return logger
