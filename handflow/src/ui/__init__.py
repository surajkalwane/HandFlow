"""Dynamic MacBook-style notch UI package for HandFlow (Stage 4)."""

from .notch_logic import (
    DEFAULT_NOTCH_STYLE,
    NOTCH_STATUS_SPECS,
    NotchAnimator,
    NotchMode,
    NotchStateSnapshot,
    NotchStatusSpec,
    NotchStyleConfig,
    ScreenGeometry,
    compute_notch_rect,
    get_status_spec,
    should_hide_for_fullscreen,
)

__all__ = [
    "DEFAULT_NOTCH_STYLE",
    "NOTCH_STATUS_SPECS",
    "NotchAnimator",
    "NotchMode",
    "NotchStateSnapshot",
    "NotchStatusSpec",
    "NotchStyleConfig",
    "ScreenGeometry",
    "compute_notch_rect",
    "get_status_spec",
    "should_hide_for_fullscreen",
]
