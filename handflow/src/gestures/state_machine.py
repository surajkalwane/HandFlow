"""Deterministic 8-state gesture recognition engine for HandFlow (Stage 2).

Guarantees:
- One gesture triggers exactly one action, then locks until stationary open palm.
- Returning the hand after a swipe never triggers another action.
- Stationary fist hold (default 950ms) toggles Pause/Resume and never switches apps.
- Moving fist triggers app switch once and never pauses.
- Low-confidence, low-visibility, and partial hands never trigger actions.
- Transient single blurry frames never disarm an already-Ready state.
- Pausing on Ready or Closed_Fist before swiping never corrupts swipe speed.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace
from enum import Enum
from typing import Dict, Optional

from .classifier import HandFrameInput


class GestureState(str, Enum):
    IDLE = "Idle"
    HAND_DETECTED = "Hand detected"
    READY = "Ready"
    GESTURE_DETECTED = "Gesture detected"
    ACTION_EXECUTING = "Action executing"
    WAITING_FOR_NEUTRAL = "Waiting for neutral pose"
    PAUSED = "Paused"
    CAMERA_UNAVAILABLE = "Camera unavailable"


@dataclass(frozen=True)
class GestureThresholds:
    open_palm_hold_ms: int = 350
    fist_hold_ms: int = 950
    min_confidence: float = 0.55
    min_visibility: float = 0.60
    require_neutral_pose_rearm: bool = True
    require_palm_activation: bool = True
    flip_swipe_direction: bool = False
    still_threshold: float = 0.07
    drift_threshold: float = 0.075
    hover_radius: float = 0.035


@dataclass(frozen=True)
class GestureConfig:
    sensitivity: float = 1.0
    min_swipe_distance: float = 0.13
    swipe_speed_threshold: float = 0.22
    cooldown_ms: int = 1200
    enabled_gestures: Optional[Dict[str, bool]] = None

    def is_enabled(self, gesture_id: str) -> bool:
        if self.enabled_gestures is None:
            return gesture_id not in ("palm_swipe_down", "two_fingers", "thumb_up")
        return bool(self.enabled_gestures.get(gesture_id, False))


@dataclass(frozen=True)
class MachineContext:
    state: GestureState = GestureState.IDLE
    pose_start_ms: Optional[int] = None
    last_pose: str = "None"
    anchor_x: Optional[float] = None
    anchor_y: Optional[float] = None
    anchor_time_ms: Optional[int] = None
    max_displacement_during_pose: float = 0.0
    cooldown_until_ms: int = 0
    locked_until_neutral: bool = False
    hold_triggered_this_pose: bool = False
    fist_swipe_consumed: bool = False
    neutral_hold_start_ms: Optional[int] = None
    last_sample_x: Optional[float] = None
    last_sample_y: Optional[float] = None
    direction_flip_count: int = 0
    last_swipe_direction: Optional[str] = None


@dataclass(frozen=True)
class MachineStepResult:
    next_ctx: MachineContext
    accepted_gesture: Optional[str] = None
    rejected_reason: Optional[str] = None
    status_message: Optional[str] = None
    swipe_direction: Optional[str] = None


def create_initial_context(paused: bool = False) -> MachineContext:
    return MachineContext(state=GestureState.PAUSED if paused else GestureState.IDLE)


def _reset_tracking(ctx: MachineContext) -> MachineContext:
    return replace(
        ctx,
        pose_start_ms=None,
        anchor_x=None,
        anchor_y=None,
        anchor_time_ms=None,
        max_displacement_during_pose=0.0,
        hold_triggered_this_pose=False,
        fist_swipe_consumed=False,
        neutral_hold_start_ms=None,
        last_sample_x=None,
        last_sample_y=None,
        direction_flip_count=0,
    )


def _apply_flip(direction: str, flip: bool) -> str:
    if not flip:
        return direction
    return "left" if direction == "right" else "right"


def compute_hold_progress(
    ctx: MachineContext,
    timestamp_ms: int,
    thresholds: GestureThresholds,
) -> float:
    """Return 0.0..1.0 hold progress for open-palm arming, re-arming, or fist hold."""
    if ctx.state == GestureState.HAND_DETECTED and ctx.last_pose == "Open_Palm" and ctx.pose_start_ms is not None:
        return max(0.0, min(1.0, (timestamp_ms - ctx.pose_start_ms) / max(100, thresholds.open_palm_hold_ms)))
    if ctx.state == GestureState.WAITING_FOR_NEUTRAL and ctx.last_pose == "Open_Palm" and ctx.neutral_hold_start_ms is not None:
        return max(0.0, min(1.0, (timestamp_ms - ctx.neutral_hold_start_ms) / max(100, thresholds.open_palm_hold_ms)))
    return 0.0


def step_gesture_machine(
    ctx: MachineContext,
    frame: HandFrameInput,
    thresholds: GestureThresholds = GestureThresholds(),
    config: GestureConfig = GestureConfig(),
    camera_available: bool = True,
) -> MachineStepResult:
    """Advance the gesture recognition state machine by one frame."""
    if not camera_available:
        return MachineStepResult(
            next_ctx=replace(_reset_tracking(ctx), state=GestureState.CAMERA_UNAVAILABLE, last_pose="None"),
            rejected_reason="Camera is unavailable. Check connections or close apps using the webcam.",
            status_message="Camera unavailable",
        )

    # Paused: stay paused until explicitly resumed (Ctrl + Alt + G / Tray / P key).
    if ctx.state == GestureState.PAUSED:
        return MachineStepResult(
            next_ctx=replace(_reset_tracking(ctx), state=GestureState.PAUSED, last_pose=frame.pose),
            status_message="Paused",
        )

    # No hand visible.
    if not frame.hand_present or frame.pose == "None":
        return MachineStepResult(
            next_ctx=replace(_reset_tracking(ctx), state=GestureState.IDLE, last_pose="None", locked_until_neutral=False),
        )

    # Preserve Ready across a single transient blurry/low-confidence frame without firing.
    fallback_state = (
        GestureState.WAITING_FOR_NEUTRAL
        if ctx.locked_until_neutral
        else (GestureState.READY if ctx.state == GestureState.READY else GestureState.HAND_DETECTED)
    )

    if frame.confidence < thresholds.min_confidence:
        return MachineStepResult(
            next_ctx=replace(ctx, state=fallback_state),
            rejected_reason=f"Confidence {round(frame.confidence * 100)}% is below the {round(thresholds.min_confidence * 100)}% threshold.",
        )

    if frame.visibility < thresholds.min_visibility:
        return MachineStepResult(
            next_ctx=replace(ctx, state=fallback_state),
            rejected_reason=f"Hand visibility {round(frame.visibility * 100)}% is below the {round(thresholds.min_visibility * 100)}% requirement.",
        )

    if frame.pose == "Partial":
        return MachineStepResult(
            next_ctx=replace(ctx, last_pose="Partial", state=fallback_state),
            rejected_reason="Partially closed hand ignored. Use a clear open palm or closed fist.",
        )

    scale = max(0.5, config.sensitivity)
    effective_min_distance = config.min_swipe_distance / scale
    effective_min_speed = config.swipe_speed_threshold / scale
    fist_swipe_distance = effective_min_distance * 0.88

    # Neutral re-arm lock after a completed swipe.
    if ctx.locked_until_neutral:
        in_cooldown = frame.timestamp_ms < ctx.cooldown_until_ms
        if frame.pose == "Open_Palm":
            if ctx.last_pose != "Open_Palm" or ctx.neutral_hold_start_ms is None:
                nxt = replace(
                    ctx,
                    state=GestureState.WAITING_FOR_NEUTRAL,
                    last_pose="Open_Palm",
                    neutral_hold_start_ms=frame.timestamp_ms,
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    max_displacement_during_pose=0.0,
                )
                return MachineStepResult(
                    next_ctx=nxt,
                    rejected_reason="Cooldown active after the previous action." if in_cooldown else "Hold open palm steady to re-arm.",
                )

            dist = math.hypot(frame.x - (ctx.anchor_x if ctx.anchor_x is not None else frame.x),
                              frame.y - (ctx.anchor_y if ctx.anchor_y is not None else frame.y))
            if dist > thresholds.drift_threshold:
                nxt = replace(
                    ctx,
                    state=GestureState.WAITING_FOR_NEUTRAL,
                    neutral_hold_start_ms=frame.timestamp_ms,
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    max_displacement_during_pose=0.0,
                )
                return MachineStepResult(
                    next_ctx=nxt,
                    rejected_reason="Return motion ignored. Hold open palm steady to re-arm.",
                )

            held_ms = frame.timestamp_ms - ctx.neutral_hold_start_ms
            if not in_cooldown and held_ms >= thresholds.open_palm_hold_ms:
                armed = replace(
                    _reset_tracking(ctx),
                    state=GestureState.READY,
                    last_pose="Open_Palm",
                    locked_until_neutral=False,
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    anchor_time_ms=frame.timestamp_ms,
                )
                return MachineStepResult(next_ctx=armed, status_message="Ready")

            return MachineStepResult(
                next_ctx=replace(ctx, state=GestureState.WAITING_FOR_NEUTRAL, max_displacement_during_pose=max(ctx.max_displacement_during_pose, dist)),
                rejected_reason="Cooldown active. Keep hand steady." if in_cooldown else "Hold open palm steady to re-arm.",
            )

        return MachineStepResult(
            next_ctx=replace(ctx, last_pose=frame.pose, neutral_hold_start_ms=None, state=GestureState.WAITING_FOR_NEUTRAL),
            rejected_reason="Return to a stationary open palm to re-arm after the previous swipe.",
        )

    if frame.timestamp_ms < ctx.cooldown_until_ms:
        return MachineStepResult(
            next_ctx=replace(ctx, state=GestureState.WAITING_FOR_NEUTRAL, last_pose=frame.pose),
            rejected_reason="Cooldown active to prevent repeated triggers.",
        )

    # CLOSED FIST: stationary hold toggles pause, quick swipe switches apps.
    if frame.pose == "Closed_Fist":
        if ctx.last_pose != "Closed_Fist" or ctx.pose_start_ms is None or ctx.anchor_x is None or ctx.anchor_y is None:
            nxt = replace(
                ctx,
                last_pose="Closed_Fist",
                pose_start_ms=frame.timestamp_ms,
                anchor_x=frame.x,
                anchor_y=frame.y,
                anchor_time_ms=frame.timestamp_ms,
                last_sample_x=frame.x,
                last_sample_y=frame.y,
                max_displacement_during_pose=0.0,
                hold_triggered_this_pose=False,
                fist_swipe_consumed=False,
                state=GestureState.HAND_DETECTED,
            )
            return MachineStepResult(next_ctx=nxt)

        dx = frame.x - ctx.anchor_x
        dy = frame.y - ctx.anchor_y
        dist = math.hypot(dx, dy)
        anchor_time = ctx.anchor_time_ms if ctx.anchor_time_ms is not None else frame.timestamp_ms
        dt_sec = max(0.016, (frame.timestamp_ms - anchor_time) / 1000.0)
        speed = dist / dt_sec
        max_disp = max(ctx.max_displacement_during_pose, dist)
        new_anchor_time = frame.timestamp_ms if dist < thresholds.hover_radius else anchor_time

        if (
            not ctx.fist_swipe_consumed
            and abs(dx) >= fist_swipe_distance
            and abs(dx) > abs(dy) * 1.25
            and speed >= effective_min_speed
        ):
            raw_dir = "right" if dx > 0 else "left"
            direction = _apply_flip(raw_dir, thresholds.flip_swipe_direction)
            gesture = "fist_swipe_right" if direction == "right" else "fist_swipe_left"
            after = replace(
                _reset_tracking(ctx),
                last_pose="Closed_Fist",
                fist_swipe_consumed=True,
                locked_until_neutral=thresholds.require_neutral_pose_rearm,
                cooldown_until_ms=frame.timestamp_ms + config.cooldown_ms,
                last_swipe_direction=direction,
                state=GestureState.WAITING_FOR_NEUTRAL if config.is_enabled(gesture) else GestureState.READY,
            )
            if not config.is_enabled(gesture):
                return MachineStepResult(next_ctx=after, rejected_reason=f"{gesture.replace('_', ' ')} is disabled.")
            return MachineStepResult(
                next_ctx=after,
                accepted_gesture=gesture,
                status_message="Next application" if direction == "right" else "Previous application",
                swipe_direction=direction,
            )

        nxt = replace(ctx, max_displacement_during_pose=max_disp, anchor_time_ms=new_anchor_time)
        return MachineStepResult(next_ctx=nxt)

    # Optional static poses: Victory / Thumb_Up (disabled by default).
    if frame.pose in ("Victory", "Thumb_Up"):
        gesture = "two_fingers" if frame.pose == "Victory" else "thumb_up"
        if not config.is_enabled(gesture):
            return MachineStepResult(
                next_ctx=replace(ctx, last_pose=frame.pose, state=GestureState.HAND_DETECTED),
                rejected_reason=f"{'Two fingers' if gesture == 'two_fingers' else 'Thumb up'} is disabled by default.",
            )
        if ctx.last_pose != frame.pose or ctx.pose_start_ms is None:
            return MachineStepResult(
                next_ctx=replace(ctx, last_pose=frame.pose, pose_start_ms=frame.timestamp_ms, hold_triggered_this_pose=False, state=GestureState.HAND_DETECTED),
            )
        if not ctx.hold_triggered_this_pose and frame.timestamp_ms - ctx.pose_start_ms >= 450:
            after = replace(
                _reset_tracking(ctx),
                last_pose=frame.pose,
                hold_triggered_this_pose=True,
                locked_until_neutral=thresholds.require_neutral_pose_rearm,
                cooldown_until_ms=frame.timestamp_ms + config.cooldown_ms,
                state=GestureState.WAITING_FOR_NEUTRAL,
            )
            return MachineStepResult(next_ctx=after, accepted_gesture=gesture, status_message=gesture.replace("_", " ").title())
        return MachineStepResult(next_ctx=ctx)

    # OPEN PALM: stationary hold arms Ready, then accept directional swipes.
    if frame.pose == "Open_Palm":
        if ctx.state != GestureState.READY:
            if thresholds.require_palm_activation:
                if ctx.last_pose != "Open_Palm" or ctx.pose_start_ms is None or ctx.anchor_x is None or ctx.anchor_y is None:
                    return MachineStepResult(
                        next_ctx=replace(
                            ctx,
                            last_pose="Open_Palm",
                            pose_start_ms=frame.timestamp_ms,
                            anchor_x=frame.x,
                            anchor_y=frame.y,
                            anchor_time_ms=frame.timestamp_ms,
                            state=GestureState.HAND_DETECTED,
                        ),
                    )
                drift = math.hypot(frame.x - ctx.anchor_x, frame.y - ctx.anchor_y)
                if drift > thresholds.drift_threshold:
                    return MachineStepResult(
                        next_ctx=replace(
                            ctx,
                            pose_start_ms=frame.timestamp_ms,
                            anchor_x=frame.x,
                            anchor_y=frame.y,
                            anchor_time_ms=frame.timestamp_ms,
                        ),
                    )
                if frame.timestamp_ms - ctx.pose_start_ms >= thresholds.open_palm_hold_ms:
                    armed = replace(
                        ctx,
                        state=GestureState.READY,
                        anchor_x=frame.x,
                        anchor_y=frame.y,
                        anchor_time_ms=frame.timestamp_ms,
                        last_sample_x=frame.x,
                        last_sample_y=frame.y,
                        direction_flip_count=0,
                    )
                    return MachineStepResult(next_ctx=armed, status_message="Ready")
                return MachineStepResult(next_ctx=ctx)

            ctx = replace(
                ctx,
                state=GestureState.READY,
                anchor_x=frame.x,
                anchor_y=frame.y,
                anchor_time_ms=frame.timestamp_ms,
                last_pose="Open_Palm",
            )

        if ctx.anchor_x is None or ctx.anchor_y is None or ctx.anchor_time_ms is None:
            return MachineStepResult(
                next_ctx=replace(
                    ctx,
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    anchor_time_ms=frame.timestamp_ms,
                    last_sample_x=frame.x,
                    last_sample_y=frame.y,
                ),
            )

        dx = frame.x - ctx.anchor_x
        dy = frame.y - ctx.anchor_y
        abs_x = abs(dx)
        abs_y = abs(dy)
        dist = math.hypot(dx, dy)
        dt_sec = max(0.016, (frame.timestamp_ms - ctx.anchor_time_ms) / 1000.0)
        speed = dist / dt_sec

        # Keep refreshing anchor_time_ms while hovering near rest so pausing on Ready
        # never penalizes the velocity of the eventual swipe.
        if dist < thresholds.hover_radius:
            return MachineStepResult(
                next_ctx=replace(
                    ctx,
                    anchor_time_ms=frame.timestamp_ms,
                    last_sample_x=frame.x,
                    last_sample_y=frame.y,
                    direction_flip_count=0,
                ),
            )

        flips = ctx.direction_flip_count
        if ctx.last_sample_x is not None:
            prev_step = frame.x - ctx.last_sample_x
            if abs(prev_step) > 0.01 and (1 if prev_step > 0 else -1) != (1 if dx > 0 else -1) and abs_x > abs_y:
                flips += 1

        nxt = replace(ctx, last_sample_x=frame.x, last_sample_y=frame.y, direction_flip_count=flips)

        if dist >= effective_min_distance:
            if flips >= 2:
                reset = replace(
                    _reset_tracking(nxt),
                    state=GestureState.READY,
                    last_pose="Open_Palm",
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    anchor_time_ms=frame.timestamp_ms,
                )
                return MachineStepResult(next_ctx=reset, rejected_reason="Inconsistent hand movement rejected. Swipe smoothly in one direction.")

            if speed < effective_min_speed:
                reset = replace(
                    _reset_tracking(nxt),
                    state=GestureState.READY,
                    last_pose="Open_Palm",
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    anchor_time_ms=frame.timestamp_ms,
                    last_sample_x=frame.x,
                    last_sample_y=frame.y,
                )
                return MachineStepResult(next_ctx=reset, rejected_reason="Swipe was too slow. Move slightly faster.")

            if abs_x >= abs_y * 1.15:
                raw_dir = "right" if dx > 0 else "left"
                swipe_dir = _apply_flip(raw_dir, thresholds.flip_swipe_direction)
                gesture = "palm_swipe_right" if swipe_dir == "right" else "palm_swipe_left"
                msg = "Next tab" if swipe_dir == "right" else "Previous tab"
            elif abs_y >= abs_x * 1.15:
                swipe_dir = "up" if dy < 0 else "down"
                gesture = "palm_swipe_up" if swipe_dir == "up" else "palm_swipe_down"
                msg = "Recent tabs" if swipe_dir == "up" else "Custom action"
            else:
                reset = replace(
                    _reset_tracking(nxt),
                    state=GestureState.READY,
                    last_pose="Open_Palm",
                    anchor_x=frame.x,
                    anchor_y=frame.y,
                    anchor_time_ms=frame.timestamp_ms,
                    last_sample_x=frame.x,
                    last_sample_y=frame.y,
                )
                return MachineStepResult(next_ctx=reset, rejected_reason="Diagonal swipe rejected. Swipe more clearly horizontally or vertically.")

            after = replace(
                _reset_tracking(nxt),
                last_pose="Open_Palm",
                last_swipe_direction=swipe_dir,
                cooldown_until_ms=frame.timestamp_ms + config.cooldown_ms,
                locked_until_neutral=thresholds.require_neutral_pose_rearm,
                state=GestureState.WAITING_FOR_NEUTRAL if thresholds.require_neutral_pose_rearm else GestureState.READY,
            )
            if not config.is_enabled(gesture):
                return MachineStepResult(next_ctx=after, rejected_reason=f"{gesture.replace('_', ' ')} is disabled.")
            return MachineStepResult(next_ctx=after, accepted_gesture=gesture, status_message=msg, swipe_direction=swipe_dir)

        return MachineStepResult(next_ctx=nxt)

    return MachineStepResult(next_ctx=replace(ctx, last_pose=frame.pose))
