@echo off
setlocal enabledelayedexpansion

echo === HandFlow Windows Executable Builder (Stage 7) ===
cd /d "%~dp0"

if exist ".venv\Scripts\activate.bat" (
    call ".venv\Scripts\activate.bat"
)

echo [1/4] Checking MediaPipe model file...
if not exist "assets\models\gesture_recognizer.task" (
    echo [INFO] Downloading gesture_recognizer.task...
    if not exist "assets\models" mkdir "assets\models"
    curl -L -o "assets\models\gesture_recognizer.task" "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task"
    if errorlevel 1 (
        echo [ERROR] Could not download gesture_recognizer.task. Place it manually in assets\models\.
        exit /b 1
    )
)

echo [2/4] Running automated unit tests (Stages 1-7)...
python -m unittest discover -s tests -v
if errorlevel 1 (
    echo [ERROR] Unit tests failed. Aborting packaging.
    exit /b 1
)

echo [3/4] Packaging HandFlow.exe with PyInstaller...
pyinstaller --noconfirm handflow.spec
if errorlevel 1 (
    echo [ERROR] PyInstaller build failed. Check pip install -r requirements.txt.
    exit /b 1
)

echo [4/4] Done!
echo Executable created at: dist\HandFlow\HandFlow.exe
echo Run dist\HandFlow\HandFlow.exe --tray to launch quietly in the system tray.
endlocal
