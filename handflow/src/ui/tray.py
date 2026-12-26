"""PySide6 system tray controller for HandFlow (Stage 5).

Features:
- Quiet background tray icon with dynamic Active/Paused indicator.
- Quick menu: Pause / Resume (Ctrl + Alt + G), Profile switcher with checkmarks,
  Open Settings, Setup Guide, and Quit.
- Lazy Qt imports so headless tests never require a display server.
"""

from __future__ import annotations

from typing import Callable, List, Tuple


def create_system_tray(
    *,
    profiles: List[Tuple[str, str]],
    active_profile_id: str,
    paused: bool,
    on_toggle_pause: Callable[[], None],
    on_select_profile: Callable[[str], None],
    on_open_settings: Callable[[], None],
    on_open_wizard: Callable[[], None],
    on_quit: Callable[[], None],
):
    """Create and configure a QSystemTrayIcon with HandFlow's native tray menu."""
    from PySide6.QtCore import QSize  # type: ignore
    from PySide6.QtGui import QAction, QActionGroup, QColor, QIcon, QPainter, QPixmap  # type: ignore
    from PySide6.QtWidgets import QMenu, QSystemTrayIcon  # type: ignore

    def build_icon(is_paused: bool) -> QIcon:
        size = QSize(32, 32)
        pm = QPixmap(size)
        pm.fill(QColor(0, 0, 0, 0))
        painter = QPainter(pm)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.setBrush(QColor("#15181F"))
        painter.setPen(QColor("#F59E0B" if is_paused else "#3B82F6"))
        painter.drawRoundedRect(2, 2, 28, 28, 6, 6)
        painter.setBrush(QColor("#F59E0B" if is_paused else "#22C55E"))
        painter.setPen(QColor(0, 0, 0, 0))
        painter.drawEllipse(11, 11, 10, 10)
        painter.end()
        return QIcon(pm)

    tray = QSystemTrayIcon()
    menu = QMenu()

    status_action = QAction("Status: Paused" if paused else "Status: Active", menu)
    status_action.setEnabled(False)
    menu.addAction(status_action)
    menu.addSeparator()

    pause_action = QAction("Resume gestures (Ctrl+Alt+G)" if paused else "Pause gestures (Ctrl+Alt+G)", menu)
    pause_action.triggered.connect(on_toggle_pause)
    menu.addAction(pause_action)

    profiles_menu = menu.addMenu("Switch profile")
    profile_group = QActionGroup(profiles_menu)
    profile_group.setExclusive(True)
    profile_actions = {}

    def populate_profiles(items: List[Tuple[str, str]], selected_id: str) -> None:
        profiles_menu.clear()
        profile_actions.clear()
        for pid, pname in items:
            act = QAction(pname, profiles_menu)
            act.setCheckable(True)
            act.setChecked(pid == selected_id)
            act.triggered.connect(lambda _checked=False, target_id=pid: on_select_profile(target_id))
            profile_group.addAction(act)
            profiles_menu.addAction(act)
            profile_actions[pid] = act

    populate_profiles(profiles, active_profile_id)

    menu.addSeparator()
    settings_action = QAction("Settings...", menu)
    settings_action.triggered.connect(on_open_settings)
    menu.addAction(settings_action)

    wizard_action = QAction("Setup wizard...", menu)
    wizard_action.triggered.connect(on_open_wizard)
    menu.addAction(wizard_action)

    menu.addSeparator()
    quit_action = QAction("Quit HandFlow", menu)
    quit_action.triggered.connect(on_quit)
    menu.addAction(quit_action)

    tray.setIcon(build_icon(paused))
    tray.setToolTip("HandFlow — Paused" if paused else "HandFlow — Active")
    tray.setContextMenu(menu)
    tray.activated.connect(
        lambda reason: on_open_settings() if reason == QSystemTrayIcon.ActivationReason.DoubleClick else None
    )

    def refresh_state(new_paused: bool, new_profiles: List[Tuple[str, str]], new_active_id: str) -> None:
        tray.setIcon(build_icon(new_paused))
        tray.setToolTip("HandFlow — Paused" if new_paused else "HandFlow — Active")
        status_action.setText("Status: Paused" if new_paused else "Status: Active")
        pause_action.setText(
            "Resume gestures (Ctrl+Alt+G)" if new_paused else "Pause gestures (Ctrl+Alt+G)"
        )
        populate_profiles(new_profiles, new_active_id)

    tray.refresh_state = refresh_state  # type: ignore[attr-defined]
    return tray
