# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for HandFlow Windows desktop build (Stage 7).

Build from inside handflow/ on Windows:
    pyinstaller --noconfirm handflow.spec

Uses --onedir (COLLECT) for faster cold startup and fewer antivirus false positives.
"""

from pathlib import Path

block_cipher = None

ROOT = Path(SPECPATH)
MODEL_FILE = ROOT / "assets" / "models" / "gesture_recognizer.task"
ICON_FILE = ROOT / "assets" / "icons" / "handflow.ico"

datas = []
if MODEL_FILE.exists():
    datas.append((str(MODEL_FILE), "assets/models"))
else:
    print(
        "[WARNING] gesture_recognizer.task not found at "
        f"{MODEL_FILE}. Download it before shipping the executable."
    )

icons_dir = ROOT / "assets" / "icons"
if icons_dir.exists():
    datas.append((str(icons_dir), "assets/icons"))

hiddenimports = [
    "cv2",
    "mediapipe",
    "mediapipe.tasks",
    "mediapipe.tasks.python",
    "mediapipe.tasks.python.vision",
    "pynput.keyboard._win32",
    "pynput.mouse._win32",
    "PySide6.QtCore",
    "PySide6.QtGui",
    "PySide6.QtWidgets",
    "src.actions.shortcuts",
    "src.camera.capture",
    "src.config.settings",
    "src.gestures.classifier",
    "src.gestures.detector",
    "src.gestures.state_machine",
    "src.platform.windows_apps",
    "src.ui.notch_logic",
    "src.ui.notch_window",
    "src.ui.settings_window",
    "src.ui.tray",
    "src.utils.paths",
    "src.utils.performance",
]

a = Analysis(
    ["app.py"],
    pathex=[str(ROOT)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "pytest", "IPython"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="HandFlow",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,  # Windowed background tray app (no console popup)
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ICON_FILE) if ICON_FILE.exists() else None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="HandFlow",
)
