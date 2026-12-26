"""HandFlow Stage 6+7: complete local Windows hand gesture control application.

Includes:
- OpenCV webcam capture with automatic disconnect recovery (exponential backoff)
- MediaPipe Tasks API GestureRecognizer (never deprecated mp.solutions)
- 8-state gesture recognition engine (no hold-fist-to-pause; 1.2s default cooldown)
- Safe pynput keyboard shortcuts with stuck-key protection + Ctrl + Alt + G hotkey
- PySide6 frameless click-through top-edge dynamic notch (Win32 WS_EX_NOACTIVATE)
- System tray, Settings window, Browser/Desktop/Custom profiles, local app rules
- Adaptive frame scheduler for low idle CPU and battery usage
- PyInstaller packaging via build_windows.bat / handflow.spec

Usage:
    python app.py              # Live mode with floating notch, tray icon, and preview
    python app.py --tray       # Quiet background mode (system tray + notch only)
    python app.py --dry-run    # Safe preview mode (logs shortcuts without sending keys)
    python app.py --settings   # Open the Settings window on launch
    python app.py --stats      # Log adaptive FPS & avg inference time every 5 seconds
    python app.py --no-notch   # Disable the floating dynamic notch overlay
"""

from __future__ import annotations

import argparse
import sys
import threading
import time
from collections import deque
from typing import Deque, Optional, Tuple

from src.actions.shortcuts import (
    DEFAULT_ACTION_LABELS,
    DEFAULT_GESTURE_SHORTCUTS,
    GlobalHotkeyListener,
    PynputKeyBackend,
    ShortcutExecutor,
)
from src.camera.capture import CameraConfig, CameraController
from src.config.settings import SettingsStore, resolve_gesture_action
from src.gestures.classifier import to_hand_frame_input
from src.gestures.detector import (
    HAND_CONNECTIONS,
    MediaPipeGestureDetector,
    compute_palm_center,
    select_primary_hand,
)
from src.gestures.state_machine import (
    GestureConfig,
    GestureState,
    GestureThresholds,
    compute_hold_progress,
    create_initial_context,
    step_gesture_machine,
)
from src.platform.windows_apps import (
    get_foreground_process_name,
    is_foreground_fullscreen,
    set_windows_startup,
)
from src.utils.paths import configure_logging, get_model_path
from src.utils.performance import AdaptiveFrameScheduler, CameraHealthMonitor, get_process_rss_mb


def _state_color_bgr(state: GestureState) -> Tuple[int, int, int]:
    if state == GestureState.READY:
        return (94, 197, 34)       # green
    if state == GestureState.WAITING_FOR_NEUTRAL:
        return (11, 158, 245)      # amber
    if state == GestureState.PAUSED:
        return (175, 163, 156)     # muted gray
    if state == GestureState.CAMERA_UNAVAILABLE:
        return (68, 68, 239)       # red
    return (246, 130, 59)          # blue


def draw_overlay(
    frame,
    observation,
    state: GestureState,
    hold_progress: float,
    trail: Deque[Tuple[int, int, int]],
    last_event: str,
    paused: bool,
    error_text: str,
    dry_run: bool,
    profile_name: str,
) -> None:
    """Draw landmarks, motion trail, hold-to-arm ring, and recognition status."""
    import cv2  # type: ignore

    h, w = frame.shape[:2]
    color = _state_color_bgr(state)

    if len(trail) > 1:
        pts_trail = list(trail)
        for i in range(1, len(pts_trail)):
            cv2.line(
                frame,
                (pts_trail[i - 1][0], pts_trail[i - 1][1]),
                (pts_trail[i][0], pts_trail[i][1]),
                color,
                3,
            )

    if observation is not None and observation.landmarks:
        pts = [(int(lm.x * w), int(lm.y * h)) for lm in observation.landmarks]
        for start_idx, end_idx in HAND_CONNECTIONS:
            cv2.line(frame, pts[start_idx], pts[end_idx], color, 2)
        for px, py in pts:
            cv2.circle(frame, (px, py), 4, (255, 255, 255), -1)
            cv2.circle(frame, (px, py), 4, (17, 19, 24), 1)
        cx, cy = compute_palm_center(observation.landmarks)
        pc = (int(cx * w), int(cy * h))
        if state == GestureState.READY:
            cv2.circle(frame, pc, 24, (94, 197, 34), 3)
        elif hold_progress > 0.05:
            cv2.circle(frame, pc, 24, (90, 90, 90), 2)
            cv2.ellipse(frame, pc, (24, 24), -90, 0, int(360 * hold_progress), color, 3)
        mode_tag = "DRY RUN" if dry_run else "LIVE"
        label = f"[{mode_tag} · {profile_name}] {state.value} · {observation.handedness} {observation.gesture_name} ({observation.confidence:.2f})"
    elif paused:
        label = "Paused — camera released (Ctrl+Alt+G or tray to resume)"
    elif error_text:
        label = error_text
    else:
        mode_tag = "DRY RUN" if dry_run else "LIVE"
        label = f"[{mode_tag} · {profile_name}] {state.value} — show an open palm"

    cv2.rectangle(frame, (0, 0), (w, 34), (17, 19, 24), -1)
    cv2.putText(frame, label, (12, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1, cv2.LINE_AA)
    if last_event:
        cv2.rectangle(frame, (0, h - 28), (w, h), (17, 19, 24), -1)
        cv2.putText(frame, last_event, (12, h - 9), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 220, 255), 1, cv2.LINE_AA)


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="HandFlow — Local Windows Gesture Control")
    parser.add_argument("--dry-run", action="store_true", help="Log shortcuts instead of sending OS keystrokes.")
    parser.add_argument("--tray", action="store_true", help="Run quietly in the system tray without OpenCV preview.")
    parser.add_argument("--settings", action="store_true", help="Open Settings window immediately on start.")
    parser.add_argument("--stats", action="store_true", help="Log adaptive FPS and inference timing periodically.")
    parser.add_argument("--camera-index", type=int, default=0, help="Webcam device index (default: 0).")
    parser.add_argument("--no-notch", action="store_true", help="Disable the floating PySide6 dynamic notch.")
    parser.add_argument("--monitor", type=int, default=None, help="Override monitor index for the dynamic notch.")
    return parser.parse_args(argv)


def _build_runtime_params(store: SettingsStore) -> Tuple[GestureThresholds, GestureConfig]:
    cfg = store.config
    prof = store.get_active_profile()
    thresholds = GestureThresholds(
        open_palm_hold_ms=cfg.open_palm_hold_ms,
        min_confidence=cfg.min_confidence,
        min_visibility=cfg.min_visibility,
    )
    enabled = {gid: binding.enabled for gid, binding in prof.bindings.items()}
    gconfig = GestureConfig(
        sensitivity=prof.sensitivity,
        min_swipe_distance=prof.min_swipe_distance,
        swipe_speed_threshold=prof.swipe_speed_threshold,
        cooldown_ms=prof.cooldown_ms,
        enabled_gestures=enabled,
    )
    return thresholds, gconfig


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    logger = configure_logging()

    store = SettingsStore()
    store.load()
    if args.monitor is not None:
        store.config.monitor_index = max(0, args.monitor)

    model_path = get_model_path()
    detector = MediaPipeGestureDetector(model_path=model_path, min_confidence=store.config.min_confidence)
    ok, msg = detector.load()
    if not ok:
        logger.error(msg)
        return 1

    backend = None
    dry_run = bool(args.dry_run)
    if not dry_run:
        try:
            backend = PynputKeyBackend()
        except Exception as exc:
            logger.error("Could not initialize pynput backend (%s). Falling back to --dry-run.", exc)
            dry_run = True

    executor = ShortcutExecutor(
        backend=backend,
        bindings=DEFAULT_GESTURE_SHORTCUTS,
        labels=DEFAULT_ACTION_LABELS,
        dry_run=dry_run,
    )

    qt_app = None
    notch = None
    tray = None
    should_quit = False
    paused = False
    settings_dialog = None
    wizard_dialog = None

    toggle_pause_event = threading.Event()
    scheduler = AdaptiveFrameScheduler()
    health = CameraHealthMonitor()

    def notify_notch(message: str, *, persistent: Optional[bool] = None) -> None:
        if notch is not None and store.config.show_notch:
            notch.show_status(message, persistent=persistent, auto_hide_ms=store.config.auto_hide_ms)

    def refresh_tray() -> None:
        if tray is not None:
            items = [(p.id, p.name) for p in store.config.profiles]
            tray.refresh_state(paused, items, store.config.active_profile_id)

    def apply_settings_updated() -> None:
        nonlocal thresholds, config
        thresholds, config = _build_runtime_params(store)
        if notch is not None:
            notch.set_monitor_index(store.config.monitor_index)
            notch.setVisible(store.config.show_notch)
        refresh_tray()

    def open_settings_dialog() -> None:
        nonlocal settings_dialog
        if qt_app is None:
            return
        from src.ui.settings_window import create_settings_window

        if settings_dialog is None:
            settings_dialog = create_settings_window(
                store=store,
                on_saved=apply_settings_updated,
                on_toggle_startup=set_windows_startup,
            )
        settings_dialog.show()
        settings_dialog.raise_()
        settings_dialog.activateWindow()

    def open_wizard_dialog() -> None:
        nonlocal wizard_dialog
        if qt_app is None:
            return
        from src.ui.settings_window import create_setup_wizard

        if wizard_dialog is None:
            wizard_dialog = create_setup_wizard(store=store, on_complete=apply_settings_updated)
        wizard_dialog.show()
        wizard_dialog.raise_()
        wizard_dialog.activateWindow()

    def select_profile(profile_id: str) -> None:
        if store.set_active_profile(profile_id):
            store.save()
            apply_settings_updated()
            notify_notch("Ready", persistent=False)

    def request_quit() -> None:
        nonlocal should_quit
        should_quit = True

    try:
        from PySide6.QtWidgets import QApplication  # type: ignore

        from src.ui.notch_window import create_dynamic_notch
        from src.ui.tray import create_system_tray

        qt_app = QApplication.instance() or QApplication(sys.argv[:1])
        qt_app.setQuitOnLastWindowClosed(False)

        if not args.no_notch and store.config.show_notch:
            notch = create_dynamic_notch(monitor_index=store.config.monitor_index)
            notch.show()

        tray = create_system_tray(
            profiles=[(p.id, p.name) for p in store.config.profiles],
            active_profile_id=store.config.active_profile_id,
            paused=paused,
            on_toggle_pause=toggle_pause_event.set,
            on_select_profile=select_profile,
            on_open_settings=open_settings_dialog,
            on_open_wizard=open_wizard_dialog,
            on_quit=request_quit,
        )
        tray.show()

        if args.settings:
            open_settings_dialog()
        elif not store.config.onboarding_completed and not args.tray:
            open_wizard_dialog()
    except Exception as exc:
        logger.warning("PySide6 UI unavailable (%s). Continuing in console/preview mode.", exc)

    hotkey = GlobalHotkeyListener(on_toggle_pause=toggle_pause_event.set)
    hk_ok, hk_msg = hotkey.start()
    logger.info(hk_msg) if hk_ok else logger.warning(hk_msg)

    import cv2  # type: ignore

    camera = CameraController(
        CameraConfig(device_index=args.camera_index, width=640, height=360, mirror=store.config.mirror_preview)
    )
    start_ms = int(time.monotonic() * 1000)
    cam_result = camera.open()
    if cam_result.ok:
        health.record_success()
    else:
        health.record_failure(0)
        logger.error("%s %s", cam_result.message, cam_result.fix_hint)
        notify_notch("Camera unavailable", persistent=True)

    thresholds, config = _build_runtime_params(store)
    ctx = create_initial_context(paused=False)
    trail: Deque[Tuple[int, int, int]] = deque(maxlen=24)
    mode_label = "DRY RUN" if dry_run else "LIVE"
    last_event = f"HandFlow active ({mode_label}) · Profile: {store.get_active_profile().name} · Ctrl + Alt + G to pause"
    prev_state = ctx.state
    last_fullscreen_check_ms = 0
    last_stats_log_ms = 0
    hand_present = False
    window_name = "HandFlow — Local Gesture Control"

    def apply_pause_toggle(source: str) -> None:
        nonlocal paused, ctx, prev_state, last_event, hand_present
        paused = not paused
        ctx = create_initial_context(paused=paused)
        prev_state = ctx.state
        hand_present = False
        trail.clear()
        if paused:
            camera.pause()
            notify_notch("Paused", persistent=True)
            last_event = f"Paused ({source}) — webcam released. Ctrl+Alt+G or tray to resume."
        else:
            res = camera.resume()
            if res.ok:
                health.record_success()
                notify_notch("Ready", persistent=False)
                last_event = f"Resumed ({source}) — show an open palm to arm."
            else:
                health.record_failure(int(time.monotonic() * 1000) - start_ms)
                notify_notch("Camera unavailable", persistent=True)
                last_event = f"Camera error: {res.message} {res.fix_hint}"
        refresh_tray()
        logger.info(last_event)

    try:
        while not should_quit:
            if toggle_pause_event.is_set():
                toggle_pause_event.clear()
                apply_pause_toggle("Ctrl+Alt+G / Tray")

            now_ms = int(time.monotonic() * 1000) - start_ms

            if notch is not None and now_ms - last_fullscreen_check_ms >= 500:
                last_fullscreen_check_ms = now_ms
                if store.config.show_notch:
                    notch.set_fullscreen_state(is_foreground_fullscreen())

            if not paused and not camera.is_open and health.should_retry(now_ms):
                retry_res = camera.open()
                if retry_res.ok:
                    health.record_success()
                    notify_notch("Ready", persistent=False)
                    logger.info("Webcam reconnected successfully.")
                else:
                    delay_ms = health.record_failure(now_ms)
                    logger.warning("Webcam retry failed (%s). Next retry in %dms.", retry_res.message, delay_ms)

            if not paused and camera.is_open:
                frame_ok, frame = camera.read_frame()
                if frame_ok and frame is not None:
                    health.record_success()
                    t0 = time.monotonic()
                    observations = detector.detect(frame, now_ms)
                    primary = select_primary_hand(observations)
                    hand_present = primary is not None
                    hand_input = to_hand_frame_input(primary, timestamp_ms=now_ms, already_mirrored=True)
                    result = step_gesture_machine(ctx, hand_input, thresholds, config, camera_available=True)
                    scheduler.record_inference((time.monotonic() - t0) * 1000.0, hand_present, now_ms)
                    ctx = result.next_ctx

                    if result.accepted_gesture:
                        active_proc = get_foreground_process_name()
                        resolved = resolve_gesture_action(store.config, active_proc, result.accepted_gesture)
                        if resolved.enabled:
                            executor.set_bindings({result.accepted_gesture: resolved.shortcut})
                            exec_res = executor.execute_gesture(
                                result.accepted_gesture,
                                paused=paused,
                                camera_available=camera.is_open,
                                timestamp_ms=now_ms,
                            )
                            if exec_res.executed:
                                tag = "[DRY RUN] " if exec_res.dry_run else ""
                                last_event = f"{tag}{resolved.label} -> {exec_res.shortcut} ({resolved.source})"
                                notify_notch(resolved.label, persistent=False)
                            else:
                                last_event = f"Skipped {resolved.label}: {exec_res.reason}"
                        else:
                            last_event = f"Disabled in {resolved.source}: {result.accepted_gesture}"
                        logger.info(last_event)
                    elif ctx.state == GestureState.READY and prev_state != GestureState.READY:
                        notify_notch("Ready", persistent=False)
                    elif result.rejected_reason:
                        last_event = f"Waiting: {result.rejected_reason}"

                    prev_state = ctx.state

                    if not args.tray:
                        if primary is not None and primary.landmarks and not paused:
                            h, w = frame.shape[:2]
                            cx, cy = compute_palm_center(primary.landmarks)
                            trail.append((int(cx * w), int(cy * h), now_ms))
                            while trail and now_ms - trail[0][2] > 550:
                                trail.popleft()
                        else:
                            trail.clear()

                        progress = compute_hold_progress(ctx, now_ms, thresholds)
                        draw_overlay(
                            frame,
                            primary,
                            ctx.state,
                            progress,
                            trail,
                            last_event,
                            paused=paused,
                            error_text="",
                            dry_run=dry_run,
                            profile_name=store.get_active_profile().name,
                        )
                        cv2.imshow(window_name, frame)
                else:
                    hand_present = False
                    delay_ms = health.record_failure(now_ms)
                    notify_notch("Camera unavailable", persistent=True)
                    logger.warning("%s %s (retrying in %dms)", camera.last_error, camera.last_fix_hint, delay_ms)

            if args.stats and now_ms - last_stats_log_ms >= 5000:
                last_stats_log_ms = now_ms
                target = scheduler.target_fps(now_ms, paused=paused, hand_present=hand_present)
                rss = get_process_rss_mb()
                logger.info(
                    "Perf: target=%.1f FPS · avg_inference=%.1f ms · rss=%.1f MB · state=%s",
                    target,
                    scheduler.avg_inference_ms,
                    rss,
                    ctx.state.value,
                )

            if qt_app is not None:
                qt_app.processEvents()

            sleep_ms = scheduler.recommended_sleep_ms(now_ms, paused=paused, hand_present=hand_present)
            if args.tray:
                time.sleep(sleep_ms / 1000.0)
            else:
                key = cv2.waitKey(sleep_ms) & 0xFF
                if key in (ord("q"), 27):
                    break
                if key == ord("p"):
                    apply_pause_toggle("P key")
                if key == ord("r") and not paused:
                    res = camera.open()
                    if res.ok:
                        health.record_success()
                    else:
                        health.record_failure(now_ms)
                    notify_notch("Ready" if res.ok else "Camera unavailable", persistent=not res.ok)
                    logger.info(res.message if res.ok else f"{res.message} {res.fix_hint}")
    finally:
        hotkey.stop()
        if tray is not None:
            tray.hide()
        if notch is not None:
            notch.close()
        camera.release()
        detector.close()
        if not args.tray:
            cv2.destroyAllWindows()

    return 0


if __name__ == "__main__":
    sys.exit(main())
