"""Unit tests for HandFlow Stage 6: adaptive frame scheduler, camera backoff, and stress testing."""

from __future__ import annotations

import unittest

from src.actions.shortcuts import ShortcutExecutor
from src.gestures.classifier import HandFrameInput
from src.gestures.state_machine import (
    GestureConfig,
    GestureThresholds,
    create_initial_context,
    step_gesture_machine,
)
from src.utils.performance import AdaptiveFrameScheduler, CameraHealthMonitor, SchedulerConfig


class FakeBackend:
    def __init__(self) -> None:
        self.pressed = 0
        self.released = 0

    def press(self, _key: str) -> None:
        self.pressed += 1

    def release(self, _key: str) -> None:
        self.released += 1


class Stage6OptimizationTests(unittest.TestCase):
    def test_adaptive_scheduler_ramps_down_when_idle_and_pauses_at_zero(self) -> None:
        sched = AdaptiveFrameScheduler(
            SchedulerConfig(active_fps=24.0, idle_fps=10.0, deep_idle_fps=5.0, idle_after_ms=2000, deep_idle_after_ms=15000)
        )
        self.assertEqual(sched.target_fps(100, hand_present=True), 24.0)
        self.assertEqual(sched.target_fps(3000, hand_present=False), 10.0)
        self.assertEqual(sched.target_fps(20000, hand_present=False), 5.0)
        self.assertEqual(sched.target_fps(21000, paused=True), 0.0)
        self.assertEqual(sched.recommended_sleep_ms(21000, paused=True), 100)

    def test_adaptive_scheduler_backs_off_under_slow_inference(self) -> None:
        sched = AdaptiveFrameScheduler(SchedulerConfig(active_fps=24.0, max_cpu_duty_ratio=0.5))
        # Simulate slow laptop taking 80ms per frame -> budget ~160ms -> ~6.25 FPS cap.
        for t in range(0, 1000, 100):
            sched.record_inference(80.0, hand_present=True, now_ms=t)
        fps = sched.target_fps(1100, hand_present=True)
        self.assertLess(fps, 10.0)
        self.assertGreaterEqual(fps, 3.0)

    def test_camera_health_monitor_exponential_backoff_and_reset(self) -> None:
        mon = CameraHealthMonitor(initial_backoff_ms=1000, max_backoff_ms=8000)
        self.assertFalse(mon.should_retry(0))

        d1 = mon.record_failure(0)
        d2 = mon.record_failure(1000)
        d3 = mon.record_failure(3000)
        d4 = mon.record_failure(7000)
        d5 = mon.record_failure(15000)
        self.assertEqual((d1, d2, d3, d4, d5), (1000, 2000, 4000, 8000, 8000))
        self.assertFalse(mon.should_retry(20000))
        self.assertTrue(mon.should_retry(23000))

        mon.record_success()
        self.assertEqual(mon.consecutive_failures, 0)
        self.assertFalse(mon.should_retry(99999))

    def test_long_running_2000_frame_stress_keeps_pressed_released_balanced(self) -> None:
        ctx = create_initial_context(False)
        thresholds = GestureThresholds()
        config = GestureConfig()
        backend = FakeBackend()
        executor = ShortcutExecutor(backend=backend, hold_ms=0, min_interval_ms=200)

        t = 0
        actions = 0
        for cycle in range(250):
            # 1. Idle (no hand)
            ctx = step_gesture_machine(ctx, HandFrameInput(t, False, "None", 0.0, 0.0, 0.5, 0.5, "None"), thresholds, config).next_ctx
            t += 60
            # 2. Hold open palm to arm
            ctx = step_gesture_machine(ctx, HandFrameInput(t, True, "Open_Palm", 0.9, 0.9, 0.5, 0.5, "Right"), thresholds, config).next_ctx
            t += 400
            ctx = step_gesture_machine(ctx, HandFrameInput(t, True, "Open_Palm", 0.9, 0.9, 0.5, 0.5, "Right"), thresholds, config).next_ctx
            t += 160
            # 3. One swipe (alternating right / left)
            end_x = 0.72 if cycle % 2 == 0 else 0.28
            step = step_gesture_machine(ctx, HandFrameInput(t, True, "Open_Palm", 0.9, 0.9, end_x, 0.5, "Right"), thresholds, config)
            ctx = step.next_ctx
            if step.accepted_gesture:
                res = executor.execute_gesture(step.accepted_gesture, paused=False, camera_available=True, timestamp_ms=t)
                if res.executed:
                    actions += 1
            t += 180
            # 4. Return motion + blurry frame + jitter (must NEVER fire!)
            for rx in (0.52, 0.48, 0.50, 0.50):
                noise = step_gesture_machine(ctx, HandFrameInput(t, True, "Open_Palm", 0.40 if rx == 0.48 else 0.85, 0.85, rx, 0.5, "Right"), thresholds, config)
                ctx = noise.next_ctx
                self.assertIsNone(noise.accepted_gesture)
                t += 120
            # Wait out cooldown
            t += 1000

        # Every cycle triggered exactly one action, and EVERY press matched a release!
        self.assertEqual(actions, 250)
        self.assertEqual(backend.pressed, backend.released)
        self.assertGreater(backend.pressed, 0)


if __name__ == "__main__":
    unittest.main()
