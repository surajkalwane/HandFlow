# HandFlow — Windows Hand Gesture Control (All 7 Stages Complete)

Local-first Windows desktop utility that controls browser tabs and switches applications with hand gestures detected via your laptop's webcam, complete with a floating MacBook-style dynamic notch, system tray, gesture profiles, foreground app-aware rules, adaptive low-CPU scheduling, and PyInstaller `.exe` packaging.

## All stages complete

1. **Stage 1 — Hand Detection:** OpenCV + MediaPipe Tasks API (`GestureRecognizer`, never `mp.solutions`), local privacy-safe capture, clean webcam release on pause.
2. **Stage 2 — Gesture Recognition:** Geometric pose classifier, indoor lighting stabilization, 8-state gesture machine with `1.2s` default post-switch cooldown (hold-fist-to-pause removed so holding a fist before swiping never accidentally pauses).
3. **Stage 3 — Keyboard Actions:** Safe `pynput` shortcut executor with stuck-key protection (`finally` reverse modifier release), secondary rate-limit guard, `--dry-run`, and global `Ctrl + Alt + G` pause/resume hotkey.
4. **Stage 4 — Dynamic Notch:** PySide6 frameless flat-black top-edge notch with rounded bottom corners, interruptible spring animation, Win32 click-through / no-activate flags, multi-monitor positioning, and fullscreen hide check.
5. **Stage 5 — Tray, Settings, Profiles & App Rules:** Local JSON settings store (`%APPDATA%\HandFlow\settings.json`), Browser/Desktop/Custom profiles with CRUD, local Win32 foreground app detection (Chrome, Edge, VS Code, custom `.exe` rules), optional Start with Windows registry helper, PySide6 system tray menu, Settings window, and 3-step Setup Wizard.
6. **Stage 6 — Testing & Optimisation:** `AdaptiveFrameScheduler` (ramps `24 → 10 → 5 FPS` when idle, `0 FPS` when paused, backs off automatically on slow laptops), `CameraHealthMonitor` (exponential backoff hot-plug reconnect), `--stats` profiling flag, and 2,000-frame zero-stuck-key stress test.
7. **Stage 7 — Windows Executable Packaging:** `handflow.spec` (windowed `--onedir` build for fast startup) and one-click `build_windows.bat` script.

## Default shortcuts (Browser Mode)

| Gesture | Action | Shortcut |
| :--- | :--- | :--- |
| Open palm hold (~0.35s) | Arm recognition (`Ready`) | — |
| Open palm swipe right | Next tab | `Ctrl + Tab` |
| Open palm swipe left | Previous tab | `Ctrl + Shift + Tab` |
| Open palm swipe up | Recent tabs / Tab search | `Ctrl + Shift + A` |
| Quick fist swipe right | Next application | `Alt + Tab` |
| Quick fist swipe left | Previous application | `Alt + Shift + Tab` |

> Tip: When finished switching, just lower your hand. Press **`Ctrl + Alt + G`** (or use the System Tray) to pause and release the webcam.

## Quick start (Windows)

```bat
cd handflow
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
mkdir assets\models
curl -L -o assets\models\gesture_recognizer.task "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task"
python -m unittest discover -s tests -v
```

Run options:

```bat
python app.py                # Live switching + floating notch + tray + preview
python app.py --tray         # Quiet background mode (system tray + notch only)
python app.py --dry-run      # Test detection without sending real keys
python app.py --settings     # Open Settings window on startup
python app.py --stats        # Log adaptive FPS / inference timing every 5s
python app.py --monitor 1    # Display the floating notch on monitor #2
```

## Build Windows `.exe` (one click)

From inside `handflow\` on Windows, run:

```bat
build_windows.bat
```

This downloads `gesture_recognizer.task` if missing, runs all automated tests (Stages 1–7), and creates **`dist\HandFlow\HandFlow.exe`**. Launch quietly in the tray with:

```bat
dist\HandFlow\HandFlow.exe --tray
```

## Privacy

All video frames and foreground app checks happen locally in memory. HandFlow never saves, uploads, transmits, or streams webcam footage.
