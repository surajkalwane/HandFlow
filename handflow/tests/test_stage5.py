"""Unit tests for HandFlow Stage 5: local settings, profiles CRUD, app rules, and Windows helpers."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from src.config.settings import (
    GestureBinding,
    SettingsStore,
    create_default_config,
    normalize_process_name,
    resolve_gesture_action,
)
from src.platform.windows_apps import build_startup_command, get_foreground_process_name, set_windows_startup


class Stage5ConfigAndAppRulesTests(unittest.TestCase):
    def test_defaults_exclude_fist_hold_and_use_1200ms_cooldown(self) -> None:
        cfg = create_default_config()
        browser = cfg.profiles[0]
        self.assertEqual(browser.name, "Browser Mode")
        self.assertEqual(browser.cooldown_ms, 1200)
        self.assertNotIn("fist_hold", browser.bindings)

    def test_settings_round_trip_and_legacy_fist_hold_stripped(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "settings.json"
            store = SettingsStore(path)
            store.config.preferred_hand = "Left"
            store.config.profiles[0].cooldown_ms = 1500
            self.assertTrue(store.save())

            reloaded = SettingsStore(path)
            loaded = reloaded.load()
            self.assertEqual(loaded.preferred_hand, "Left")
            self.assertEqual(loaded.profiles[0].cooldown_ms, 1500)

            # Corrupt file falls back cleanly to defaults without throwing.
            path.write_text("{not valid json", encoding="utf-8")
            recovered = reloaded.load()
            self.assertEqual(recovered.active_profile_id, "browser")

            # Legacy fist_hold entry inside JSON is silently ignored.
            path.write_text(
                '{"active_profile_id":"browser","profiles":[{"id":"browser","name":"Browser Mode","bindings":{"fist_hold":{"enabled":true,"label":"Pause","shortcut":"Ctrl+Alt+G"}}}]}',
                encoding="utf-8",
            )
            cleaned = reloaded.load()
            self.assertNotIn("fist_hold", cleaned.profiles[0].bindings)

    def test_profile_crud_and_safe_deletion_guards(self) -> None:
        store = SettingsStore(Path("/tmp/unused-handflow-test.json"))
        # Cannot delete built-in default profile.
        ok, _ = store.delete_profile("browser")
        self.assertFalse(ok)

        created = store.create_profile("Study Mode")
        self.assertTrue(store.rename_profile(created.id, "Deep Work"))
        self.assertEqual(store.config.profiles[-1].name, "Deep Work")

        dup = store.duplicate_profile(created.id)
        self.assertIsNotNone(dup)
        assert dup is not None
        store.set_active_profile(dup.id)

        deleted, _ = store.delete_profile(dup.id)
        self.assertTrue(deleted)
        # Deleting active profile falls back safely to first remaining profile.
        self.assertEqual(store.config.active_profile_id, "browser")

    def test_app_specific_rule_overrides_and_profile_fallback(self) -> None:
        store = SettingsStore(Path("/tmp/unused-handflow-test.json"))
        cfg = store.config

        # VS Code overrides swipe right to Ctrl + PageDown.
        vscode_action = resolve_gesture_action(cfg, r"C:\Users\Me\AppData\Local\Programs\Microsoft VS Code\Code.exe", "palm_swipe_right")
        self.assertTrue(vscode_action.enabled)
        self.assertEqual(vscode_action.shortcut, "Ctrl + PageDown")
        self.assertEqual(vscode_action.source, "Visual Studio Code rule")

        # Unknown app falls back to active Browser Mode profile.
        unknown_action = resolve_gesture_action(cfg, "notepad.exe", "palm_swipe_right")
        self.assertEqual(unknown_action.shortcut, "Ctrl + Tab")
        self.assertEqual(unknown_action.source, "Browser Mode")

        # Disabling app-specific rules forces fallback everywhere.
        cfg.app_rules_enabled = False
        fallback = resolve_gesture_action(cfg, "code.exe", "palm_swipe_right")
        self.assertEqual(fallback.shortcut, "Ctrl + Tab")
        self.assertEqual(fallback.source, "Browser Mode")

        # Custom executable rule works cleanly.
        cfg.app_rules_enabled = True
        store.add_or_update_app_rule(
            "Brave Browser",
            r"C:\Program Files\BraveSoftware\Brave.exe",
            {"palm_swipe_up": GestureBinding(True, "Tab search", "Ctrl + Shift + A")},
        )
        brave_action = resolve_gesture_action(cfg, "brave.exe", "palm_swipe_up")
        self.assertEqual(brave_action.source, "Brave Browser rule")
        self.assertEqual(brave_action.shortcut, "Ctrl + Shift + A")

    def test_normalize_process_and_platform_helpers_safe_on_non_windows(self) -> None:
        self.assertEqual(normalize_process_name(r"C:\Program Files\Google\Chrome\Application\chrome.exe"), "chrome.exe")
        self.assertEqual(normalize_process_name("  /usr/bin/Code.exe  "), "code.exe")
        cmd = build_startup_command(executable_path=r"C:\Python\python.exe", script_path=r"C:\HandFlow\app.py")
        self.assertIn("--tray", cmd)
        self.assertTrue(cmd.startswith('"C:\\Python\\python.exe"'))
        # On Linux sandbox, foreground lookup returns empty string and startup toggle fails gracefully.
        self.assertIsInstance(get_foreground_process_name(), str)
        ok, msg = set_windows_startup(True)
        self.assertFalse(ok)
        self.assertTrue(msg)


if __name__ == "__main__":
    unittest.main()
