"""Offline unit tests for HandFlow Stage 2 gesture classification & state machine."""

from __future__ import annotations

import unittest

from src.gestures.classifier import (
    HandFrameInput,
    infer_pose_from_landmarks,
    to_hand_frame_input,
)
from src.gestures.detector import HandLandmark, HandObservation
from src.gestures.state_machine import (
    GestureConfig,
    GestureState,
    GestureThresholds,
    compute_hold_progress,
    create_initial_context,
    step_gesture_machine,
)


def make_open_palm_landmarks() -> list[HandLandmark]:
    pts = [HandLandmark(0.5, 0.5, 0.0) for _ in range(21)]
    pts[0] = HandLandmark(0.5, 0.8, 0.0)
    pts[2] = HandLandmark(0.42, 0.65, 0.0)
    pts[3] = HandLandmark(0.36, 0.55, 0.0)
    pts[4] = HandLandmark(0.30, 0.45, 0.0)
    pts[5] = HandLandmark(0.44, 0.55, 0.0)
    pts[6] = HandLandmark(0.43, 0.45, 0.0)
    pts[8] = HandLandmark(0.42, 0.25, 0.0)
    pts[9] = HandLandmark(0.50, 0.52, 0.0)
    pts[10] = HandLandmark(0.50, 0.42, 0.0)
    pts[12] = HandLandmark(0.50, 0.20, 0.0)
    pts[13] = HandLandmark(0.56, 0.55, 0.0)
    pts[14] = HandLandmark(0.56, 0.45, 0.0)
    pts[16] = HandLandmark(0.57, 0.25, 0.0)
    pts[17] = HandLandmark(0.62, 0.58, 0.0)
    pts[18] = HandLandmark(0.63, 0.48, 0.0)
    pts[20] = HandLandmark(0.65, 0.30, 0.0)
    return pts


def make_closed_fist_landmarks() -> list[HandLandmark]:
    pts = [HandLandmark(0.5, 0.5, 0.0) for _ in range(21)]
    pts[0] = HandLandmark(0.5, 0.8, 0.0)
    pts[2] = HandLandmark(0.44, 0.65, 0.0)
    pts[3] = HandLandmark(0.48, 0.58, 0.0)
    pts[4] = HandLandmark(0.52, 0.58, 0.0)
    pts[5] = HandLandmark(0.44, 0.55, 0.0)
    pts[6] = HandLandmark(0.44, 0.50, 0.0)
    pts[8] = HandLandmark(0.44, 0.60, 0.0)
    pts[9] = HandLandmark(0.50, 0.53, 0.0)
    pts[10] = HandLandmark(0.50, 0.48, 0.0)
    pts[12] = HandLandmark(0.50, 0.59, 0.0)
    pts[13] = HandLandmark(0.56, 0.55, 0.0)
    pts[14] = HandLandmark(0.56, 0.50, 0.0)
    pts[16] = HandLandmark(0.56, 0.60, 0.0)
    pts[17] = HandLandmark(0.62, 0.58, 0.0)
    pts[18] = HandLandmark(0.62, 0.53, 0.0)
    pts[20] = HandLandmark(0.62, 0.62, 0.0)
    return pts


def make_frame(timestamp_ms: int = 0, **overrides) -> HandFrameInput:
    base = dict(
        timestamp_ms=timestamp_ms,
        hand_present=True,
        pose="Open_Palm",
        confidence=0.90,
        visibility=0.95,
        x=0.50,
        y=0.50,
        handedness="Right",
    )
    base.update(overrides)
    return HandFrameInput(**base)


def arm_open_palm(thresholds: GestureThresholds = GestureThresholds(), config: GestureConfig = GestureConfig()):
    ctx = create_initial_context(False)
    ctx = step_gesture_machine(ctx, make_frame(0), thresholds, config).next_ctx
    return step_gesture_machine(ctx, make_frame(thresholds.open_palm_hold_ms + 30), thresholds, config)


class Stage2GestureTests(unittest.TestCase):
    def test_classifier_geometry_and_lighting_stabilization(self) -> None:
        palm = make_open_palm_landmarks()
        fist = make_closed_fist_landmarks()
        self.assertEqual(infer_pose_from_landmarks(palm), "Open_Palm")
        self.assertEqual(infer_pose_from_landmarks(fist), "Closed_Fist")

        dipped = to_hand_frame_input(
            HandObservation("Open_Palm", 0.50, "Right", palm, 100),
            timestamp_ms=100,
            already_mirrored=True,
        )
        self.assertGreaterEqual(dipped.confidence, 0.65)

        weak = to_hand_frame_input(
            HandObservation("Open_Palm", 0.32, "Right", palm, 100),
            timestamp_ms=100,
            already_mirrored=True,
        )
        self.assertAlmostEqual(weak.confidence, 0.32, places=3)

    def test_open_palm_arms_at_65_percent_confidence(self) -> None:
        ctx = create_initial_context(False)
        first = step_gesture_machine(ctx, make_frame(0, confidence=0.65))
        self.assertIsNone(first.rejected_reason)
        self.assertGreater(compute_hold_progress(first.next_ctx, 175, GestureThresholds()), 0.4)
        armed = step_gesture_machine(first.next_ctx, make_frame(380, confidence=0.65))
        self.assertEqual(armed.next_ctx.state, GestureState.READY)
        self.assertEqual(armed.status_message, "Ready")

    def test_single_swipe_right_triggers_once_and_ignores_return(self) -> None:
        armed = arm_open_palm()
        self.assertEqual(armed.next_ctx.state, GestureState.READY)

        swipe = step_gesture_machine(armed.next_ctx, make_frame(600, x=0.72))
        self.assertEqual(swipe.accepted_gesture, "palm_swipe_right")
        self.assertEqual(swipe.status_message, "Next tab")
        self.assertEqual(swipe.next_ctx.state, GestureState.WAITING_FOR_NEUTRAL)

        second = step_gesture_machine(swipe.next_ctx, make_frame(700, x=0.90))
        self.assertIsNone(second.accepted_gesture)

        returning = step_gesture_machine(swipe.next_ctx, make_frame(1400, x=0.45))
        self.assertIsNone(returning.accepted_gesture)
        self.assertEqual(returning.next_ctx.state, GestureState.WAITING_FOR_NEUTRAL)

    def test_waiting_before_swipe_still_triggers(self) -> None:
        armed = arm_open_palm()
        hovered = step_gesture_machine(armed.next_ctx, make_frame(2500, x=0.51))
        self.assertEqual(hovered.next_ctx.state, GestureState.READY)
        swiped = step_gesture_machine(hovered.next_ctx, make_frame(2720, x=0.72))
        self.assertEqual(swiped.accepted_gesture, "palm_swipe_right")

    def test_upward_swipe_triggers_recent_tabs(self) -> None:
        armed = arm_open_palm()
        up = step_gesture_machine(armed.next_ctx, make_frame(600, x=0.50, y=0.25))
        self.assertEqual(up.accepted_gesture, "palm_swipe_up")
        self.assertEqual(up.status_message, "Recent tabs")

    def test_stationary_fist_hold_does_not_pause(self) -> None:
        ctx = create_initial_context(False)
        ctx = step_gesture_machine(ctx, make_frame(0, pose="Closed_Fist")).next_ctx
        held = step_gesture_machine(ctx, make_frame(1200, pose="Closed_Fist", x=0.51))
        self.assertIsNone(held.accepted_gesture)
        self.assertNotEqual(held.next_ctx.state, GestureState.PAUSED)

        paused_ctx = create_initial_context(True)
        ctx2 = step_gesture_machine(paused_ctx, make_frame(1800, pose="Closed_Fist")).next_ctx
        still_paused = step_gesture_machine(ctx2, make_frame(3000, pose="Closed_Fist", x=0.51))
        self.assertIsNone(still_paused.accepted_gesture)
        self.assertEqual(still_paused.next_ctx.state, GestureState.PAUSED)

    def test_fist_swipe_after_brief_pause_switches_app_not_pause(self) -> None:
        ctx = create_initial_context(False)
        ctx = step_gesture_machine(ctx, make_frame(0, pose="Closed_Fist", x=0.48)).next_ctx
        ctx = step_gesture_machine(ctx, make_frame(600, pose="Closed_Fist", x=0.49)).next_ctx
        swiped = step_gesture_machine(ctx, make_frame(820, pose="Closed_Fist", x=0.68))
        self.assertEqual(swiped.accepted_gesture, "fist_swipe_right")
        self.assertEqual(swiped.status_message, "Next application")
        self.assertNotEqual(swiped.next_ctx.state, GestureState.PAUSED)

    def test_transient_blur_preserves_ready_without_firing(self) -> None:
        armed = arm_open_palm()
        blurry = step_gesture_machine(armed.next_ctx, make_frame(500, confidence=0.35, x=0.65))
        self.assertIsNone(blurry.accepted_gesture)
        self.assertEqual(blurry.next_ctx.state, GestureState.READY)

        partial = step_gesture_machine(armed.next_ctx, make_frame(500, pose="Partial", x=0.65))
        self.assertIsNone(partial.accepted_gesture)
        self.assertEqual(partial.next_ctx.state, GestureState.READY)

    def test_camera_unavailable_fails_safe(self) -> None:
        res = step_gesture_machine(create_initial_context(False), make_frame(0), camera_available=False)
        self.assertEqual(res.next_ctx.state, GestureState.CAMERA_UNAVAILABLE)
        self.assertIsNone(res.accepted_gesture)


if __name__ == "__main__":
    unittest.main()
