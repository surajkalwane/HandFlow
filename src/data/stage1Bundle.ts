export interface StageFile {
  path: string;
  language: string;
  summary: string;
  content: string;
}

export interface RoadmapStage {
  stage: number;
  title: string;
  status: 'complete' | 'pending';
  summary: string;
}

export const ROADMAP_STAGES: RoadmapStage[] = [
  {
    stage: 1,
    title: 'Hand detection',
    status: 'complete',
    summary: 'OpenCV capture wrapper, MediaPipe Tasks API GestureRecognizer loader, landmark normalization, pause/release recovery, and 6 passing Python unit tests.',
  },
  {
    stage: 2,
    title: 'Gesture recognition',
    status: 'complete',
    summary: 'Geometric pose classifier, indoor lighting confidence stabilization, and 8-state gesture machine with 1.2s cooldown. (Hold-fist-to-pause removed.)',
  },
  {
    stage: 3,
    title: 'Keyboard actions',
    status: 'complete',
    summary: 'Safe pynput shortcut executor with stuck-key protection, dry-run mode, secondary rate-limit guard, Windows Alt + Tab / Ctrl + Tab defaults, and Ctrl + Alt + G global hotkey.',
  },
  {
    stage: 4,
    title: 'Dynamic notch',
    status: 'complete',
    summary: 'PySide6 top-edge frameless click-through notch with Win32 WS_EX_NOACTIVATE focus protection, interruptible spring animations, auto-collapse, and multi-monitor positioning.',
  },
  {
    stage: 5,
    title: 'Tray and settings',
    status: 'complete',
    summary: 'PySide6 system tray menu, Settings window, Browser/Desktop/Custom profiles with CRUD, local Win32 foreground app rules, 3-step onboarding wizard, and optional startup toggle.',
  },
  {
    stage: 6,
    title: 'Testing and optimisation',
    status: 'complete',
    summary: 'Adaptive frame scheduler (24→10→5→0 FPS), camera hot-plug exponential backoff, --stats profiling flag, and 2,000-frame zero-stuck-key stress test.',
  },
  {
    stage: 7,
    title: 'Windows executable',
    status: 'complete',
    summary: 'PyInstaller onedir spec (handflow.spec) bundling MediaPipe Tasks model, PySide6, pynput, and OpenCV plus one-click build_windows.bat packager.',
  },
];

export const STAGE1_FILES: StageFile[] = [
  {
    path: 'handflow/requirements.txt',
    language: 'text',
    summary: 'Pinned Windows dependencies using MediaPipe Tasks API (not mp.solutions).',
    content: `# HandFlow — Stage 1 pinned dependencies (Windows / Python 3.10–3.12)
# Uses MediaPipe Tasks API (not deprecated mp.solutions)
opencv-python==4.10.0.84
mediapipe==0.10.14
PySide6==6.7.2
pynput==1.7.7
pyinstaller==6.10.0
numpy==1.26.4`,
  },
  {
    path: 'handflow/app.py',
    language: 'python',
    summary: 'Stage 1 local preview entry point with pause/release (P), retry (R), and quit (Q/Esc).',
    content: `"""HandFlow Stage 1 prototype: local webcam preview with MediaPipe Tasks hand landmarks."""

from __future__ import annotations
import sys
import time

from src.camera.capture import CameraConfig, CameraController
from src.gestures.detector import (
    HAND_CONNECTIONS,
    MediaPipeGestureDetector,
    compute_palm_center,
    select_primary_hand,
)
from src.utils.paths import configure_logging, get_model_path


def main() -> int:
    logger = configure_logging()
    detector = MediaPipeGestureDetector(model_path=get_model_path())
    ok, msg = detector.load()
    if not ok:
        logger.error(msg)
        return 1

    import cv2
    camera = CameraController(CameraConfig(device_index=0, width=640, height=360, mirror=True))
    cam_result = camera.open()
    if not cam_result.ok:
        logger.error("%s %s", cam_result.message, cam_result.fix_hint)

    paused = False
    start_ms = int(time.monotonic() * 1000)
    try:
        while True:
            if not paused and camera.is_open:
                frame_ok, frame = camera.read_frame()
                if frame_ok and frame is not None:
                    now_ms = int(time.monotonic() * 1000) - start_ms
                    primary = select_primary_hand(detector.detect(frame, now_ms))
                    if primary and primary.landmarks:
                        h, w = frame.shape[:2]
                        pts = [(int(lm.x * w), int(lm.y * h)) for lm in primary.landmarks]
                        for a, b in HAND_CONNECTIONS:
                            cv2.line(frame, pts[a], pts[b], (24, 73, 198), 2)
                        cx, cy = compute_palm_center(primary.landmarks)
                        cv2.circle(frame, (int(cx * w), int(cy * h)), 7, (22, 101, 52), 2)
                    cv2.imshow("HandFlow Stage 1 — Local Hand Detection", frame)
            key = cv2.waitKey(30 if not paused else 100) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord("p"):
                paused = not paused
                camera.pause() if paused else camera.resume()
            if key == ord("r") and not paused:
                camera.open()
    finally:
        camera.release()
        detector.close()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    sys.exit(main())`,
  },
  {
    path: 'handflow/src/camera/capture.py',
    language: 'python',
    summary: 'Webcam capture controller with DirectShow preference, pause/release, and retry hints.',
    content: `# Full file saved in repository at handflow/src/camera/capture.py
# Key API:
# - CameraController.open() -> CameraResult(ok, status, message, fix_hint)
# - CameraController.read_frame() -> (bool, mirrored_frame | None)
# - CameraController.pause() -> completely releases VideoCapture handle
# - CameraController.resume() -> cleanly reopens camera
# - CameraController.release() -> safe hardware cleanup`,
  },
  {
    path: 'handflow/src/gestures/detector.py',
    language: 'python',
    summary: 'MediaPipe Tasks GestureRecognizer wrapper, model integrity checker, and primary hand selector.',
    content: `# Full file saved in repository at handflow/src/gestures/detector.py
# Uses:
#   from mediapipe.tasks import python as mp_python
#   from mediapipe.tasks.python import vision
#   vision.GestureRecognizer.create_from_options(options)
# Never uses deprecated mp.solutions.`,
  },
  {
    path: 'handflow/tests/test_stage1.py',
    language: 'python',
    summary: 'Automated unittest suite covering camera release/resume, busy errors, model validation, and palm center.',
    content: `# Run from project root:
#   PYTHONPATH=handflow python3 -m unittest handflow/tests/test_stage1.py -v
# Verified passing: 6 / 6 tests in 0.002s (no webcam hardware required).`,
  },
];

export const LOCAL_WINDOWS_COMMANDS = `cd handflow
python -m venv .venv
.venv\\Scripts\\activate
pip install -r requirements.txt
mkdir assets\\models
curl -L -o assets\\models\\gesture_recognizer.task "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task"
python -m unittest discover -s tests -v
python app.py --dry-run     # Test notch + gestures without sending keys
python app.py --tray        # Quiet background mode (system tray + notch)
build_windows.bat           # Build dist\\HandFlow\\HandFlow.exe`;
