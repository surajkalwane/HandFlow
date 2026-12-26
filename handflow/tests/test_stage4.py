"""Unit tests for HandFlow Stage 4: dynamic notch geometry, spring animation, and status specs."""

from __future__ import annotations

import unittest

from src.ui.notch_logic import (
    DEFAULT_NOTCH_STYLE,
    NotchAnimator,
    NotchMode,
    ScreenGeometry,
    compute_notch_rect,
    get_status_spec,
    should_hide_for_fullscreen,
)


class Stage4NotchTests(unittest.TestCase):
    def test_top_edge_centering_primary_ultrawide_scaled_and_secondary(self) -> None:
        # Primary 1920x1080
        primary = ScreenGeometry(x=0, y=0, width=1920, height=1080, scale_factor=1.0)
        self.assertEqual(compute_notch_rect(primary, 248, 36), (836, 0, 248, 36))

        # Ultrawide 3440x1440
        ultra = ScreenGeometry(x=0, y=0, width=3440, height=1440, scale_factor=1.0)
        self.assertEqual(compute_notch_rect(ultra, 132, 18), (1654, 0, 132, 18))

        # Scaled logical screen (150% DPI on 1920x1080 -> 1280x720)
        scaled = ScreenGeometry(x=0, y=0, width=1280, height=720, scale_factor=1.5)
        self.assertEqual(compute_notch_rect(scaled, 248, 36), (516, 0, 248, 36))

        # Secondary monitor positioned to the left of primary (negative x)
        left_mon = ScreenGeometry(x=-1920, y=0, width=1920, height=1080, scale_factor=1.0)
        self.assertEqual(compute_notch_rect(left_mon, 248, 36), (-1084, 0, 248, 36))

    def test_required_status_messages_have_icons_and_persistence_flags(self) -> None:
        required = [
            "Ready",
            "Next tab",
            "Previous tab",
            "Recent tabs",
            "Next application",
            "Previous application",
            "Paused",
            "Camera unavailable",
        ]
        for msg in required:
            spec = get_status_spec(msg)
            self.assertEqual(spec.message, msg)
            self.assertTrue(spec.icon_kind)
            self.assertTrue(spec.accent_hex.startswith("#"))

        self.assertTrue(get_status_spec("Paused").persistent)
        self.assertTrue(get_status_spec("Camera unavailable").persistent)
        self.assertFalse(get_status_spec("Next tab").persistent)
        self.assertFalse(get_status_spec("Ready").persistent)

    def test_interruptible_spring_reverses_smoothly_without_jumping(self) -> None:
        anim = NotchAnimator(DEFAULT_NOTCH_STYLE)
        anim.show_message("Next tab", now_ms=0)

        # Advance midway through expansion.
        snap = anim.tick(0.016, 16)
        for t in range(32, 96, 16):
            snap = anim.tick(0.016, t)
        self.assertGreater(snap.width, DEFAULT_NOTCH_STYLE.idle_width)
        self.assertLess(snap.width, DEFAULT_NOTCH_STYLE.expanded_width)
        mid_width = snap.width

        # Interrupt mid-flight and reverse to idle.
        anim.collapse()
        next_snap = anim.tick(0.016, 112)
        # Must move smoothly from mid_width, never jump instantaneously back to idle_width.
        self.assertLess(abs(next_snap.width - mid_width), 35.0)
        self.assertEqual(next_snap.mode, NotchMode.IDLE)

        # Let animation settle completely back to slim idle size.
        t = 128
        while not next_snap.settled and t < 4000:
            next_snap = anim.tick(0.016, t)
            t += 16
        self.assertTrue(next_snap.settled)
        self.assertAlmostEqual(next_snap.width, DEFAULT_NOTCH_STYLE.idle_width, delta=0.5)
        self.assertAlmostEqual(next_snap.height, DEFAULT_NOTCH_STYLE.idle_height, delta=0.5)
        self.assertEqual(next_snap.content_opacity, 0.0)

    def test_auto_collapse_vs_persistent_alerts(self) -> None:
        anim = NotchAnimator(DEFAULT_NOTCH_STYLE)
        anim.show_message("Next tab", now_ms=0, auto_hide_ms=1000)

        # Still expanded before auto-hide deadline.
        s1 = anim.tick(0.016, 500)
        self.assertEqual(s1.mode, NotchMode.EXPANDED)

        # Auto-collapses after deadline.
        s2 = anim.tick(0.016, 1050)
        self.assertEqual(s2.mode, NotchMode.IDLE)

        # Persistent Paused stays expanded until explicitly cleared.
        anim.show_message("Paused", now_ms=1200)
        s3 = anim.tick(0.016, 10000)
        self.assertEqual(s3.mode, NotchMode.PERSISTENT)
        self.assertEqual(s3.message, "Paused")

    def test_fullscreen_hide_rule(self) -> None:
        self.assertTrue(should_hide_for_fullscreen(True, True))
        self.assertFalse(should_hide_for_fullscreen(True, False))
        self.assertFalse(should_hide_for_fullscreen(False, True))

    def test_stale_dt_clamped_safely(self) -> None:
        anim = NotchAnimator(DEFAULT_NOTCH_STYLE)
        anim.show_message("Recent tabs", now_ms=0)
        snap = anim.tick(10.0, 10000)  # Huge stall dt must not NaN or explode
        self.assertGreaterEqual(snap.width, 48.0)
        self.assertLessEqual(snap.width, 500.0)
        self.assertGreaterEqual(snap.content_opacity, 0.0)
        self.assertLessEqual(snap.content_opacity, 1.0)


if __name__ == "__main__":
    unittest.main()
