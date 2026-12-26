"""MediaPipe Tasks API hand & gesture detection wrapper (no mp.solutions)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Sequence, Tuple


HAND_CONNECTIONS: Tuple[Tuple[int, int], ...] = (
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
)


@dataclass(frozen=True)
class HandLandmark:
    x: float
    y: float
    z: float
    visibility: float = 1.0


@dataclass(frozen=True)
class HandObservation:
    gesture_name: str
    confidence: float
    handedness: str
    landmarks: List[HandLandmark] = field(default_factory=list)
    timestamp_ms: int = 0


def validate_model_file(model_path: Path) -> Tuple[bool, str]:
    """Validate that a local MediaPipe Gesture Recognizer .task model exists."""
    if not model_path.exists():
        return (
            False,
            f"Model file not found at {model_path}. Download gesture_recognizer.task "
            "from Google AI Edge MediaPipe Tasks and place it in assets/models/.",
        )
    size_bytes = model_path.stat().st_size
    if size_bytes < 1024:
        return (
            False,
            f"Model file at {model_path} appears empty or corrupted ({size_bytes} bytes). "
            "Re-download gesture_recognizer.task into assets/models/.",
        )
    return True, "Model file ready."


def select_primary_hand(
    observations: Sequence[HandObservation],
    preferred_handedness: str = "Right",
) -> Optional[HandObservation]:
    """Pick one consistent primary hand when multiple hands appear."""
    if not observations:
        return None
    if len(observations) == 1:
        return observations[0]

    preferred = preferred_handedness.strip().lower()
    matching = [obs for obs in observations if obs.handedness.lower() == preferred]
    candidates = matching if matching else list(observations)
    return max(candidates, key=lambda obs: obs.confidence)


def compute_palm_center(landmarks: Sequence[HandLandmark]) -> Tuple[float, float]:
    """Compute a stable palm center from wrist and MCP knuckles (0, 5, 9, 13, 17)."""
    if len(landmarks) < 18:
        return (0.0, 0.0)
    indices = (0, 5, 9, 13, 17)
    cx = sum(landmarks[i].x for i in indices) / len(indices)
    cy = sum(landmarks[i].y for i in indices) / len(indices)
    return (cx, cy)


class MediaPipeGestureDetector:
    """Thin wrapper over mediapipe.tasks.python.vision.GestureRecognizer."""

    def __init__(
        self,
        model_path: Path,
        min_confidence: float = 0.55,
        max_hands: int = 2,
    ) -> None:
        self.model_path = model_path
        self.min_confidence = min_confidence
        self.max_hands = max_hands
        self._recognizer = None

    def load(self) -> Tuple[bool, str]:
        """Initialize the MediaPipe Tasks GestureRecognizer locally."""
        valid, message = validate_model_file(self.model_path)
        if not valid:
            return False, message

        try:
            import mediapipe as mp  # type: ignore
            from mediapipe.tasks import python as mp_python  # type: ignore
            from mediapipe.tasks.python import vision  # type: ignore
        except ImportError:
            return (
                False,
                "MediaPipe is not installed. Run: pip install -r requirements.txt",
            )

        base_options = mp_python.BaseOptions(model_asset_path=str(self.model_path))
        options = vision.GestureRecognizerOptions(
            base_options=base_options,
            running_mode=vision.RunningMode.VIDEO,
            num_hands=self.max_hands,
            min_hand_detection_confidence=self.min_confidence,
            min_hand_presence_confidence=self.min_confidence,
            min_tracking_confidence=self.min_confidence,
        )
        self._recognizer = vision.GestureRecognizer.create_from_options(options)
        self._mp = mp
        return True, "MediaPipe Tasks GestureRecognizer loaded."

    def detect(self, bgr_frame, timestamp_ms: int) -> List[HandObservation]:
        """Run local landmark & gesture inference on a single BGR OpenCV frame."""
        if self._recognizer is None:
            raise RuntimeError("Detector not loaded. Call load() first.")

        import cv2  # type: ignore

        rgb_frame = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        mp_image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb_frame)
        result = self._recognizer.recognize_for_video(mp_image, timestamp_ms)

        observations: List[HandObservation] = []
        for idx, hand_landmarks in enumerate(result.hand_landmarks or []):
            gesture_name = "None"
            confidence = 0.0
            if result.gestures and idx < len(result.gestures) and result.gestures[idx]:
                top = result.gestures[idx][0]
                gesture_name = top.category_name
                confidence = float(top.score)

            handedness = "Unknown"
            if result.handedness and idx < len(result.handedness) and result.handedness[idx]:
                handedness = result.handedness[idx][0].category_name

            landmarks = [
                HandLandmark(
                    x=float(lm.x),
                    y=float(lm.y),
                    z=float(lm.z),
                    visibility=float(getattr(lm, "visibility", 1.0) or 1.0),
                )
                for lm in hand_landmarks
            ]
            observations.append(
                HandObservation(
                    gesture_name=gesture_name,
                    confidence=confidence,
                    handedness=handedness,
                    landmarks=landmarks,
                    timestamp_ms=timestamp_ms,
                )
            )

        return observations

    def close(self) -> None:
        """Release MediaPipe Tasks resources cleanly."""
        if self._recognizer is not None:
            try:
                self._recognizer.close()
            finally:
                self._recognizer = None
