"""Pure landmark geometry classifier and MediaPipe observation adapter for HandFlow."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional, Sequence, Tuple

from .detector import HandLandmark, HandObservation, compute_palm_center

CORE_POSES = ("Open_Palm", "Closed_Fist")


@dataclass(frozen=True)
class HandFrameInput:
    timestamp_ms: int
    hand_present: bool
    pose: str
    confidence: float
    visibility: float
    x: float
    y: float
    handedness: str = "Right"


def _dist(a: HandLandmark, b: HandLandmark) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def infer_pose_from_landmarks(landmarks: Sequence[HandLandmark]) -> str:
    """Geometric fallback classifier when MediaPipe returns 'None' or an ambiguous label."""
    if len(landmarks) < 21:
        return "Partial"

    wrist = landmarks[0]
    finger_pairs: Tuple[Tuple[int, int], ...] = (
        (8, 6),    # index tip vs PIP
        (12, 10),  # middle tip vs PIP
        (16, 14),  # ring tip vs PIP
        (20, 18),  # pinky tip vs PIP
    )

    extended_count = 0
    curled_count = 0
    for tip_idx, pip_idx in finger_pairs:
        tip_dist = _dist(landmarks[tip_idx], wrist)
        pip_dist = _dist(landmarks[pip_idx], wrist)
        if tip_dist > pip_dist * 1.15:
            extended_count += 1
        elif tip_dist < pip_dist * 1.03:
            curled_count += 1

    thumb_extended = _dist(landmarks[4], landmarks[17]) > _dist(landmarks[3], landmarks[17]) * 1.12
    index_extended = _dist(landmarks[8], wrist) > _dist(landmarks[6], wrist) * 1.15
    middle_extended = _dist(landmarks[12], wrist) > _dist(landmarks[10], wrist) * 1.15
    ring_curled = _dist(landmarks[16], wrist) < _dist(landmarks[14], wrist) * 1.06
    pinky_curled = _dist(landmarks[20], wrist) < _dist(landmarks[18], wrist) * 1.06

    if extended_count >= 4:
        return "Open_Palm"
    if curled_count >= 4:
        return "Closed_Fist"
    if index_extended and middle_extended and ring_curled and pinky_curled:
        return "Victory"
    if thumb_extended and curled_count >= 3 and landmarks[4].y < landmarks[2].y:
        return "Thumb_Up"
    return "Partial"


def map_mediapipe_gesture(category_name: str, landmarks: Sequence[HandLandmark]) -> str:
    """Prefer official MediaPipe Tasks gesture label and fall back to landmark geometry."""
    if category_name in ("Open_Palm", "Closed_Fist", "Victory", "Thumb_Up"):
        return category_name
    return infer_pose_from_landmarks(landmarks)


def compute_hand_visibility(landmarks: Sequence[HandLandmark]) -> float:
    """Estimate visibility using both in-frame ratio and average landmark visibility."""
    if not landmarks:
        return 0.0
    inside_count = 0
    vis_sum = 0.0
    for lm in landmarks:
        if 0.0 <= lm.x <= 1.0 and 0.0 <= lm.y <= 1.0:
            inside_count += 1
        vis_sum += lm.visibility if lm.visibility > 0.0 else 1.0
    in_frame_ratio = inside_count / len(landmarks)
    avg_vis = vis_sum / len(landmarks)
    return max(0.0, min(1.0, min(in_frame_ratio, avg_vis)))


def to_hand_frame_input(
    observation: Optional[HandObservation],
    timestamp_ms: int,
    already_mirrored: bool = True,
) -> HandFrameInput:
    """Convert a MediaPipe HandObservation into a normalized state-machine frame.

    Set already_mirrored=True when OpenCV already flipped the BGR frame horizontally
    so palm x coordinates match the user's mirrored perspective without double-flipping.
    """
    if observation is None or not observation.landmarks:
        return HandFrameInput(
            timestamp_ms=timestamp_ms,
            hand_present=False,
            pose="None",
            confidence=0.0,
            visibility=0.0,
            x=0.5,
            y=0.5,
            handedness="Right",
        )

    cx, cy = compute_palm_center(observation.landmarks)
    geo_pose = infer_pose_from_landmarks(observation.landmarks)
    mapped_pose = map_mediapipe_gesture(observation.gesture_name, observation.landmarks)
    is_core = mapped_pose in CORE_POSES
    geometry_agrees = is_core and geo_pose == mapped_pose

    if observation.gesture_name == "None":
        confidence = 0.78 if is_core else 0.45
    elif observation.confidence > 0.0:
        # Stabilize indoor lighting dips when all 21 landmarks confirm Open Palm / Closed Fist.
        if geometry_agrees and observation.confidence >= 0.45:
            confidence = max(observation.confidence, 0.65)
        else:
            confidence = observation.confidence
    else:
        confidence = 0.78 if is_core else 0.45

    return HandFrameInput(
        timestamp_ms=timestamp_ms,
        hand_present=True,
        pose=mapped_pose,
        confidence=confidence,
        visibility=compute_hand_visibility(observation.landmarks),
        x=cx if already_mirrored else 1.0 - cx,
        y=cy,
        handedness=observation.handedness or "Right",
    )
