"""PySide6 Settings window and 3-step Setup Wizard for HandFlow (Stage 5).

Flat dark native styling matching the HandFlow web dashboard.
Lazy-imports PySide6 so headless automated tests run cleanly without a display server.
"""

from __future__ import annotations

from typing import Callable

from ..config.settings import GESTURE_LABELS, SettingsStore


def create_settings_window(
    *,
    store: SettingsStore,
    on_saved: Callable[[], None],
    on_toggle_startup: Callable[[bool], tuple[bool, str]],
):
    """Create the native PySide6 HandFlow Settings dialog."""
    from PySide6.QtCore import Qt  # type: ignore
    from PySide6.QtWidgets import (  # type: ignore
        QCheckBox,
        QComboBox,
        QDialog,
        QDoubleSpinBox,
        QFormLayout,
        QHBoxLayout,
        QInputDialog,
        QLabel,
        QLineEdit,
        QListWidget,
        QMessageBox,
        QPushButton,
        QSpinBox,
        QTabWidget,
        QVBoxLayout,
        QWidget,
    )

    dialog = QDialog()
    dialog.setWindowTitle("HandFlow — Settings")
    dialog.resize(680, 500)

    root = QVBoxLayout(dialog)
    tabs = QTabWidget(dialog)
    root.addWidget(tabs)

    cfg = store.config

    # --- General Tab ---
    general_tab = QWidget()
    gen_form = QFormLayout(general_tab)
    hand_combo = QComboBox()
    hand_combo.addItems(["Right", "Left", "Either"])
    hand_combo.setCurrentText(cfg.preferred_hand)
    gen_form.addRow("Preferred hand", hand_combo)

    startup_check = QCheckBox("Launch HandFlow quietly in the system tray at sign-in")
    startup_check.setChecked(cfg.start_with_windows)
    gen_form.addRow("Start with Windows", startup_check)

    mirror_check = QCheckBox("Mirror webcam preview so swipe directions match your view")
    mirror_check.setChecked(cfg.mirror_preview)
    gen_form.addRow("Camera preview", mirror_check)

    app_rules_check = QCheckBox("Automatically apply app-specific shortcuts (Chrome, Edge, VS Code)")
    app_rules_check.setChecked(cfg.app_rules_enabled)
    gen_form.addRow("App-aware rules", app_rules_check)

    hotkey_label = QLabel("Ctrl + Alt + G  (pauses/resumes and releases the webcam)")
    hotkey_label.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
    gen_form.addRow("Global pause hotkey", hotkey_label)
    tabs.addTab(general_tab, "General")

    # --- Thresholds & Cooldown Tab ---
    tuning_tab = QWidget()
    tune_form = QFormLayout(tuning_tab)

    conf_spin = QDoubleSpinBox()
    conf_spin.setRange(0.35, 0.95)
    conf_spin.setSingleStep(0.05)
    conf_spin.setValue(cfg.min_confidence)
    tune_form.addRow("Minimum confidence", conf_spin)

    vis_spin = QDoubleSpinBox()
    vis_spin.setRange(0.35, 0.95)
    vis_spin.setSingleStep(0.05)
    vis_spin.setValue(cfg.min_visibility)
    tune_form.addRow("Minimum visibility", vis_spin)

    palm_hold_spin = QSpinBox()
    palm_hold_spin.setRange(150, 1500)
    palm_hold_spin.setSingleStep(50)
    palm_hold_spin.setSuffix(" ms")
    palm_hold_spin.setValue(cfg.open_palm_hold_ms)
    tune_form.addRow("Open-palm hold to arm", palm_hold_spin)

    active_prof = store.get_active_profile()
    cooldown_spin = QSpinBox()
    cooldown_spin.setRange(250, 3000)
    cooldown_spin.setSingleStep(100)
    cooldown_spin.setSuffix(" ms")
    cooldown_spin.setValue(active_prof.cooldown_ms)
    tune_form.addRow("Pause after switch (cooldown)", cooldown_spin)

    dist_spin = QDoubleSpinBox()
    dist_spin.setRange(0.06, 0.40)
    dist_spin.setSingleStep(0.01)
    dist_spin.setValue(active_prof.min_swipe_distance)
    tune_form.addRow("Minimum swipe distance", dist_spin)

    speed_spin = QDoubleSpinBox()
    speed_spin.setRange(0.10, 1.50)
    speed_spin.setSingleStep(0.02)
    speed_spin.setValue(active_prof.swipe_speed_threshold)
    tune_form.addRow("Minimum swipe speed", speed_spin)
    tabs.addTab(tuning_tab, "Gestures")

    # --- Profiles Tab ---
    profiles_tab = QWidget()
    prof_layout = QVBoxLayout(profiles_tab)
    prof_list = QListWidget()
    prof_layout.addWidget(prof_list)

    def refresh_profiles_list() -> None:
        prof_list.clear()
        for p in store.config.profiles:
            mark = "✓ " if p.id == store.config.active_profile_id else "   "
            prof_list.addItem(f"{mark}{p.name} — cooldown {p.cooldown_ms} ms")

    refresh_profiles_list()

    prof_btns = QHBoxLayout()
    btn_activate = QPushButton("Set active")
    btn_new = QPushButton("New profile")
    btn_dup = QPushButton("Duplicate")
    btn_del = QPushButton("Delete")
    prof_btns.addWidget(btn_activate)
    prof_btns.addWidget(btn_new)
    prof_btns.addWidget(btn_dup)
    prof_btns.addStretch()
    prof_btns.addWidget(btn_del)
    prof_layout.addLayout(prof_btns)

    def selected_profile():
        row = prof_list.currentRow()
        if 0 <= row < len(store.config.profiles):
            return store.config.profiles[row]
        return None

    def handle_activate():
        p = selected_profile()
        if p:
            store.set_active_profile(p.id)
            cooldown_spin.setValue(p.cooldown_ms)
            dist_spin.setValue(p.min_swipe_distance)
            speed_spin.setValue(p.swipe_speed_threshold)
            refresh_profiles_list()

    def handle_new():
        name, ok = QInputDialog.getText(dialog, "New profile", "Profile name:")
        if ok and name.strip():
            created = store.create_profile(name.strip())
            store.set_active_profile(created.id)
            refresh_profiles_list()

    def handle_dup():
        p = selected_profile()
        if p:
            created = store.duplicate_profile(p.id)
            if created:
                store.set_active_profile(created.id)
                refresh_profiles_list()

    def handle_del():
        p = selected_profile()
        if not p:
            return
        ok, msg = store.delete_profile(p.id)
        if not ok:
            QMessageBox.information(dialog, "Cannot delete profile", msg)
        refresh_profiles_list()

    btn_activate.clicked.connect(handle_activate)
    btn_new.clicked.connect(handle_new)
    btn_dup.clicked.connect(handle_dup)
    btn_del.clicked.connect(handle_del)
    tabs.addTab(profiles_tab, "Profiles")

    # --- App Rules Tab ---
    rules_tab = QWidget()
    rules_layout = QVBoxLayout(rules_tab)
    rules_list = QListWidget()
    rules_layout.addWidget(rules_list)

    def refresh_rules_list() -> None:
        rules_list.clear()
        for r in store.config.app_rules:
            status = "Enabled" if r.enabled else "Disabled"
            rules_list.addItem(f"{r.app_name} ({r.process_name}) — {status}")

    refresh_rules_list()

    add_row = QHBoxLayout()
    app_name_edit = QLineEdit()
    app_name_edit.setPlaceholderText("App name (e.g. Brave)")
    proc_edit = QLineEdit()
    proc_edit.setPlaceholderText("Process or .exe (e.g. brave.exe)")
    btn_add_rule = QPushButton("Add rule")
    btn_remove_rule = QPushButton("Remove selected")
    add_row.addWidget(app_name_edit)
    add_row.addWidget(proc_edit)
    add_row.addWidget(btn_add_rule)
    add_row.addWidget(btn_remove_rule)
    rules_layout.addLayout(add_row)

    def handle_add_rule():
        if not proc_edit.text().strip():
            return
        store.add_or_update_app_rule(
            app_name_edit.text().strip() or proc_edit.text().strip(),
            proc_edit.text().strip(),
            overrides=store.get_active_profile().bindings,
            enabled=True,
        )
        app_name_edit.clear()
        proc_edit.clear()
        refresh_rules_list()

    def handle_remove_rule():
        row = rules_list.currentRow()
        if 0 <= row < len(store.config.app_rules):
            store.remove_app_rule(store.config.app_rules[row].id)
            refresh_rules_list()

    btn_add_rule.clicked.connect(handle_add_rule)
    btn_remove_rule.clicked.connect(handle_remove_rule)
    tabs.addTab(rules_tab, "App rules")

    # --- Dynamic Notch Tab ---
    notch_tab = QWidget()
    notch_form = QFormLayout(notch_tab)
    show_notch_check = QCheckBox("Display floating top-edge dynamic notch")
    show_notch_check.setChecked(cfg.show_notch)
    notch_form.addRow("Visibility", show_notch_check)

    monitor_spin = QSpinBox()
    monitor_spin.setRange(0, 7)
    monitor_spin.setValue(cfg.monitor_index)
    notch_form.addRow("Monitor index", monitor_spin)

    fullscreen_check = QCheckBox("Hide notch automatically when a fullscreen app is active")
    fullscreen_check.setChecked(cfg.hide_in_fullscreen)
    notch_form.addRow("Fullscreen apps", fullscreen_check)

    autohide_spin = QSpinBox()
    autohide_spin.setRange(400, 5000)
    autohide_spin.setSingleStep(100)
    autohide_spin.setSuffix(" ms")
    autohide_spin.setValue(cfg.auto_hide_ms)
    notch_form.addRow("Auto-collapse delay", autohide_spin)
    tabs.addTab(notch_tab, "Dynamic notch")

    # --- About / Privacy Tab ---
    about_tab = QWidget()
    about_layout = QVBoxLayout(about_tab)
    about_layout.addWidget(QLabel("HandFlow — Local-First Windows Hand Gesture Control"))
    about_layout.addWidget(QLabel("Privacy: All webcam frames are processed in memory only. No footage is ever saved, uploaded, or transmitted."))
    about_layout.addWidget(QLabel("Gestures enabled by default:"))
    for gid, label in GESTURE_LABELS.items():
        about_layout.addWidget(QLabel(f"  • {label}"))
    about_layout.addStretch()
    tabs.addTab(about_tab, "Privacy & info")

    # --- Footer buttons ---
    footer = QHBoxLayout()
    footer.addStretch()
    btn_cancel = QPushButton("Cancel")
    btn_save = QPushButton("Save settings")
    footer.addWidget(btn_cancel)
    footer.addWidget(btn_save)
    root.addLayout(footer)

    def handle_save():
        store.config.preferred_hand = hand_combo.currentText()
        store.config.mirror_preview = mirror_check.isChecked()
        store.config.app_rules_enabled = app_rules_check.isChecked()
        store.config.min_confidence = float(conf_spin.value())
        store.config.min_visibility = float(vis_spin.value())
        store.config.open_palm_hold_ms = int(palm_hold_spin.value())
        store.config.show_notch = show_notch_check.isChecked()
        store.config.monitor_index = int(monitor_spin.value())
        store.config.hide_in_fullscreen = fullscreen_check.isChecked()
        store.config.auto_hide_ms = int(autohide_spin.value())

        prof = store.get_active_profile()
        prof.cooldown_ms = int(cooldown_spin.value())
        prof.min_swipe_distance = float(dist_spin.value())
        prof.swipe_speed_threshold = float(speed_spin.value())

        want_startup = startup_check.isChecked()
        if want_startup != store.config.start_with_windows:
            ok, msg = on_toggle_startup(want_startup)
            if ok:
                store.config.start_with_windows = want_startup
            else:
                QMessageBox.information(dialog, "Start with Windows", msg)

        store.save()
        on_saved()
        dialog.accept()

    btn_cancel.clicked.connect(dialog.reject)
    btn_save.clicked.connect(handle_save)
    return dialog


def create_setup_wizard(store: SettingsStore, on_complete: Callable[[], None]):
    """Simple 3-step onboarding dialog for first-time HandFlow setup."""
    from PySide6.QtWidgets import (  # type: ignore
        QCheckBox,
        QComboBox,
        QDialog,
        QHBoxLayout,
        QLabel,
        QPushButton,
        QStackedWidget,
        QVBoxLayout,
        QWidget,
    )

    dialog = QDialog()
    dialog.setWindowTitle("HandFlow — Setup Guide")
    dialog.resize(520, 340)
    layout = QVBoxLayout(dialog)

    pages = QStackedWidget(dialog)
    layout.addWidget(pages)

    # Step 1: Welcome & Privacy
    step1 = QWidget()
    s1 = QVBoxLayout(step1)
    s1.addWidget(QLabel("Step 1 of 3 — Webcam & Privacy"))
    s1.addWidget(QLabel("All webcam processing runs 100% locally on your computer. HandFlow never saves, records, or uploads video frames."))
    s1.addWidget(QLabel("Make sure no other app (Zoom, Teams, Camera) is blocking your webcam."))
    s1.addStretch()
    pages.addWidget(step1)

    # Step 2: Hand & Profile
    step2 = QWidget()
    s2 = QVBoxLayout(step2)
    s2.addWidget(QLabel("Step 2 of 3 — Hand & Default Profile"))
    hand_box = QComboBox()
    hand_box.addItems(["Right", "Left", "Either"])
    hand_box.setCurrentText(store.config.preferred_hand)
    s2.addWidget(QLabel("Preferred hand:"))
    s2.addWidget(hand_box)
    s2.addWidget(QLabel("To switch browser tabs: hold an open palm still until the notch turns Ready, then swipe left, right, or up."))
    s2.addWidget(QLabel("To switch apps: do a quick closed-fist swipe left or right."))
    s2.addWidget(QLabel("When finished: just lower your hand. Press Ctrl + Alt + G anytime to pause and release the webcam."))
    s2.addStretch()
    pages.addWidget(step2)

    # Step 3: Startup & Finish
    step3 = QWidget()
    s3 = QVBoxLayout(step3)
    s3.addWidget(QLabel("Step 3 of 3 — Ready to Use"))
    notch_check = QCheckBox("Show the floating top-edge dynamic notch")
    notch_check.setChecked(store.config.show_notch)
    s3.addWidget(notch_check)
    s3.addWidget(QLabel("HandFlow runs quietly in the system tray. Double-click the tray icon anytime to adjust sensitivity or shortcuts."))
    s3.addStretch()
    pages.addWidget(step3)

    nav = QHBoxLayout()
    btn_back = QPushButton("Back")
    btn_next = QPushButton("Next")
    nav.addWidget(btn_back)
    nav.addStretch()
    nav.addWidget(btn_next)
    layout.addLayout(nav)

    def sync_nav():
        idx = pages.currentIndex()
        btn_back.setEnabled(idx > 0)
        btn_next.setText("Finish" if idx == 2 else "Next")

    def go_back():
        pages.setCurrentIndex(max(0, pages.currentIndex() - 1))
        sync_nav()

    def go_next():
        idx = pages.currentIndex()
        if idx < 2:
            pages.setCurrentIndex(idx + 1)
            sync_nav()
        else:
            store.config.preferred_hand = hand_box.currentText()
            store.config.show_notch = notch_check.isChecked()
            store.config.onboarding_completed = True
            store.save()
            on_complete()
            dialog.accept()

    btn_back.clicked.connect(go_back)
    btn_next.clicked.connect(go_next)
    sync_nav()
    return dialog
