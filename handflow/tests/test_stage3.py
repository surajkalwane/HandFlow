"""Unit tests for HandFlow Stage 3: safe keyboard actions & state machine integration."""

from __future__ import annotations

import unittest
from typing import List, Optional, Tuple

from src.actions.shortcuts import ShortcutExecutor, parse_shortcut
from src.gestures.classifier import HandFrameInput
from src.gestures.state_machine import (
    GestureConfig,
    GestureThresholds,
    create_initial_context,
    step_gesture_machine,
)


class FakeKeyBackend:
    def __init__(self, fail_on_press: Optional[str] = None) -> None:
        self.events: List[Tuple[str, str]] = []
        self.fail_on_press = fail_on_press

    def press(self, key_name: str) -> None:
        if self.fail_on_press == key_name:
            raise RuntimeError(f"Simulated OS error pressing {key_name}")
        self.events.append(("press", key_name))

    def release(self, key_name: str) -> None:
        self.events.append(("release", key_name))


def _frame(
    t_ms: int,
    pose: str = "Open_Palm",
    x: float = 0.5,
    y: float = 0.5,
    conf: float = 0.9,
    vis: float = 0.9,
) -> HandFrameInput:
    return HandFrameInput(
        timestamp_ms=t_ms,
        hand_present=pose != "None",
        pose=pose,
        confidence=conf,
        visibility=vis,
        x=x,
        y=y,
        handedness="Right",
    )


class Stage3ActionTests(unittest.TestCase):
    def test_parse_shortcut_valid_and_invalid(self) -> None:
        parsed, err = parse_shortcut("Ctrl + Shift + Tab")
        self.assertIsNone(err)
        self.assertIsNotNone(parsed)
        assert parsed is not None
        self.assertEqual(parsed.modifiers, ("ctrl", "shift"))
        self.assertEqual(parsed.key, "tab")

        parsed_alt, err_alt = parse_shortcut("alt + arrowleft")
        self.assertIsNone(err_alt)
        assert parsed_alt is not None
        self.assertEqual(parsed_alt.modifiers, ("alt",))
        self.assertEqual(parsed_alt.key, "left")

        parsed_win, err_win = parse_shortcut("Win + D")
        self.assertIsNone(err_win)
        assert parsed_win is not None
        self.assertEqual(parsed_win.modifiers, ("cmd",))
        self.assertEqual(parsed_win.key, "d")

        parsed_fn, err_fn = parse_shortcut("Ctrl + F5")
        self.assertIsNone(err_fn)
        assert parsed_fn is not None
        self.assertEqual(parsed_fn.key, "f5")

        # Empty and modifier-only must be rejected.
        self.assertIsNone(parse_shortcut("")[0])
        self.assertIsNone(parse_shortcut("Ctrl + Shift")[0])
        self.assertIsNone(parse_shortcut("Ctrl + A + B")[0])

    def test_executor_presses_and_releases_in_reverse_order(self) -> None:
        backend = FakeKeyBackend()
        executor = ShortcutExecutor(backend=backend, hold_ms=0, min_interval_ms=250)

        res = executor.execute_gesture("palm_swipe_left", timestamp_ms=1000)
        self.assertTrue(res.executed)
        self.assertEqual(res.shortcut, "Ctrl + Shift + Tab")
        self.assertEqual(res.label, "Previous tab")
        self.assertEqual(
            backend.events,
            [
                ("press", "ctrl"),
                ("press", "shift"),
                ("press", "tab"),
                ("release", "tab"),
                ("release", "shift"),
                ("release", "ctrl"),
            ],
        )

    def test_stuck_key_protection_releases_modifiers_on_error(self) -> None:
        backend = FakeKeyBackend(fail_on_press="tab")
        executor = ShortcutExecutor(backend=backend, hold_ms=0)

        res = executor.execute_gesture("fist_swipe_left", timestamp_ms=2000)
        self.assertFalse(res.executed)
        self.assertIn("failed", (res.reason or "").lower())
        # Alt and Shift were pressed before tab failed; both MUST be released.
        self.assertEqual(
            backend.events,
            [
                ("press", "alt"),
                ("press", "shift"),
                ("release", "shift"),
                ("release", "alt"),
            ],
        )

    def test_guards_block_paused_camera_off_unbound_and_internal(self) -> None:
        backend = FakeKeyBackend()
        executor = ShortcutExecutor(backend=backend, hold_ms=0)

        self.assertFalse(executor.execute_gesture("palm_swipe_right", paused=True, timestamp_ms=100).executed)
        self.assertFalse(executor.execute_gesture("palm_swipe_right", camera_available=False, timestamp_ms=200).executed)
        self.assertFalse(executor.execute_gesture("two_fingers", timestamp_ms=300).executed)
        self.assertFalse(executor.execute_gesture("fist_hold", timestamp_ms=400).executed)
        self.assertFalse(executor.execute_gesture("unknown_gesture", timestamp_ms=500).executed)
        self.assertEqual(backend.events, [])

    def test_dry_run_records_without_touching_backend(self) -> None:
        backend = FakeKeyBackend()
        executor = ShortcutExecutor(backend=backend, dry_run=True, hold_ms=0)

        res = executor.execute_gesture("palm_swipe_up", timestamp_ms=1000)
        self.assertTrue(res.executed)
        self.assertTrue(res.dry_run)
        self.assertEqual(res.shortcut, "Ctrl + Shift + A")
        self.assertEqual(backend.events, [])

    def test_secondary_rate_limit_blocks_rapid_double_fire(self) -> None:
        backend = FakeKeyBackend()
        executor = ShortcutExecutor(backend=backend, hold_ms=0, min_interval_ms=300)

        first = executor.execute_gesture("palm_swipe_right", timestamp_ms=1000)
        second = executor.execute_gesture("palm_swipe_right", timestamp_ms=1150)
        third = executor.execute_gesture("palm_swipe_right", timestamp_ms=1400)

        self.assertTrue(first.executed)
        self.assertFalse(second.executed)
        self.assertTrue(third.executed)

    def test_end_to_end_state_machine_triggers_exact_shortcuts_once(self) -> None:
        backend = FakeKeyBackend()
        executor = ShortcutExecutor(backend=backend, hold_ms=0, min_interval_ms=200)
        thresholds = GestureThresholds()
        config = GestureConfig()

        # 1. Arm Open Palm -> swipe right -> return hand back (must fire Ctrl+Tab ONCE)
        ctx = create_initial_context()
        ctx = step_gesture_machine(ctx, _frame(0, "Open_Palm", 0.50, 0.50), thresholds, config).next_ctx
        ctx = step_gesture_machine(ctx, _frame(400, "Open_Palm", 0.50, 0.50), thresholds, config).next_ctx
        res = step_gesture_machine(ctx, _frame(600, "Open_Palm", 0.70, 0.50), thresholds, config)
        ctx = res.next_ctx
        self.assertEqual(res.accepted_gesture, "palm_swipe_right")
        exec_res = executor.execute_gesture(res.accepted_gesture, timestamp_ms=600)
        self.assertTrue(exec_res.executed)
        self.assertEqual(exec_res.shortcut, "Ctrl + Tab")

        # Return motion must not trigger a second shortcut
        ret = step_gesture_machine(ctx, _frame(900, "Open_Palm", 0.45, 0.50), thresholds, config)
        self.assertIsNone(ret.accepted_gesture)

        # 2. Fist swipe left after neutral drop -> fires Alt + Shift + Tab once
        ctx = step_gesture_machine(ret.next_ctx, _frame(2200, "None"), thresholds, config).next_ctx
        ctx = step_gesture_machine(ctx, _frame(2300, "Closed_Fist", 0.60, 0.50), thresholds, config).next_ctx
        fist_res = step_gesture_machine(ctx, _frame(2500, "Closed_Fist", 0.40, 0.50), thresholds, config)
        self.assertEqual(fist_res.accepted_gesture, "fist_swipe_left")
        exec_fist = executor.execute_gesture(fist_res.accepted_gesture, timestamp_ms=2500)
        self.assertTrue(exec_fist.executed)
        self.assertEqual(exec_fist.shortcut, "Alt + Shift + Tab")

        # Confirm exact event count: 2 shortcuts total (Ctrl+Tab + Alt+Shift+Tab)
        press_tabs = [ev for ev in backend.events if ev == ("press", "tab")]
        self.assertEqual(len(press_tabs), 2)


if __name__ == "__main__":
    unittest.main()
