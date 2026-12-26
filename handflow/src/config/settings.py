"""Local JSON settings, profiles, and app-specific gesture rules for HandFlow (Stage 5).

Features:
- Local-only persistence (%APPDATA%/HandFlow/settings.json on Windows).
- Corrupt/missing config files recover cleanly to safe defaults without crashing.
- Built-in profiles: Browser Mode, Desktop Mode, Custom Mode.
- Profile CRUD: create, rename, duplicate, delete (safe fallback, cannot delete last profile).
- App-specific rules for Chrome, Edge, VS Code, and user-added executables.
- Zero cloud services required.
"""

from __future__ import annotations

import copy
import json
import logging
import os
import re
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

logger = logging.getLogger("handflow.config")

GESTURE_LABELS: Dict[str, str] = {
    "palm_swipe_right": "Open-palm swipe right",
    "palm_swipe_left": "Open-palm swipe left",
    "palm_swipe_up": "Open-palm swipe up",
    "palm_swipe_down": "Open-palm swipe down (optional)",
    "fist_swipe_right": "Fist swipe right",
    "fist_swipe_left": "Fist swipe left",
    "two_fingers": "Two fingers held up (optional)",
    "thumb_up": "Thumb up (optional)",
}


@dataclass
class GestureBinding:
    enabled: bool
    label: str
    shortcut: str


@dataclass
class GestureProfile:
    id: str
    name: str
    description: str
    is_default: bool = False
    sensitivity: float = 1.0
    min_swipe_distance: float = 0.13
    swipe_speed_threshold: float = 0.22
    cooldown_ms: int = 1200
    bindings: Dict[str, GestureBinding] = field(default_factory=dict)


@dataclass
class AppRule:
    id: str
    app_name: str
    process_name: str  # lowercase filename, e.g. "chrome.exe"
    enabled: bool = True
    overrides: Dict[str, GestureBinding] = field(default_factory=dict)


@dataclass
class HandFlowConfig:
    version: int = 1
    active_profile_id: str = "browser"
    app_rules_enabled: bool = True
    start_with_windows: bool = False
    show_notch: bool = True
    monitor_index: int = 0
    hide_in_fullscreen: bool = True
    auto_hide_ms: int = 1600
    preferred_hand: str = "Right"  # "Right", "Left", "Either"
    mirror_preview: bool = True
    min_confidence: float = 0.55
    min_visibility: float = 0.60
    open_palm_hold_ms: int = 350
    onboarding_completed: bool = False
    profiles: List[GestureProfile] = field(default_factory=list)
    app_rules: List[AppRule] = field(default_factory=list)


@dataclass(frozen=True)
class ResolvedAction:
    enabled: bool
    gesture_id: str
    label: str
    shortcut: str
    source: str  # e.g. "Google Chrome rule" or "Browser Mode"


def normalize_process_name(raw_name_or_path: str) -> str:
    """Extract lowercase executable filename from a path or process string."""
    clean = (raw_name_or_path or "").strip().strip('"')
    if not clean:
        return ""
    # Handle both Windows backslashes and POSIX slashes safely.
    base = re.split(r"[\\/]", clean)[-1]
    return base.lower().strip()


def _default_bindings() -> Dict[str, GestureBinding]:
    return {
        "palm_swipe_right": GestureBinding(True, "Next tab", "Ctrl + Tab"),
        "palm_swipe_left": GestureBinding(True, "Previous tab", "Ctrl + Shift + Tab"),
        "palm_swipe_up": GestureBinding(True, "Recent tabs", "Ctrl + Shift + A"),
        "palm_swipe_down": GestureBinding(False, "Custom action", ""),
        "fist_swipe_right": GestureBinding(True, "Next application", "Alt + Tab"),
        "fist_swipe_left": GestureBinding(True, "Previous application", "Alt + Shift + Tab"),
        "two_fingers": GestureBinding(False, "Two fingers action", ""),
        "thumb_up": GestureBinding(False, "Thumb up action", ""),
    }


def create_default_config() -> HandFlowConfig:
    browser_bindings = _default_bindings()

    desktop_bindings = _default_bindings()
    desktop_bindings["palm_swipe_right"] = GestureBinding(True, "Next application", "Alt + Tab")
    desktop_bindings["palm_swipe_left"] = GestureBinding(True, "Previous application", "Alt + Shift + Tab")
    desktop_bindings["palm_swipe_up"] = GestureBinding(True, "Task view", "Win + Tab")

    custom_bindings = _default_bindings()

    profiles = [
        GestureProfile(
            id="browser",
            name="Browser Mode",
            description="Open-palm swipes control browser tabs; fist swipes switch applications.",
            is_default=True,
            sensitivity=1.0,
            min_swipe_distance=0.13,
            swipe_speed_threshold=0.22,
            cooldown_ms=1200,
            bindings=browser_bindings,
        ),
        GestureProfile(
            id="desktop",
            name="Desktop Mode",
            description="Prioritize Windows application switching and Task View.",
            is_default=True,
            sensitivity=0.95,
            min_swipe_distance=0.14,
            swipe_speed_threshold=0.24,
            cooldown_ms=1200,
            bindings=desktop_bindings,
        ),
        GestureProfile(
            id="custom",
            name="Custom Mode",
            description="User-defined shortcuts, sensitivity, and per-gesture toggles.",
            is_default=False,
            sensitivity=1.0,
            min_swipe_distance=0.13,
            swipe_speed_threshold=0.22,
            cooldown_ms=1000,
            bindings=custom_bindings,
        ),
    ]

    app_rules = [
        AppRule(
            id="rule-chrome",
            app_name="Google Chrome",
            process_name="chrome.exe",
            enabled=True,
            overrides={
                "palm_swipe_right": GestureBinding(True, "Next tab", "Ctrl + Tab"),
                "palm_swipe_left": GestureBinding(True, "Previous tab", "Ctrl + Shift + Tab"),
                "palm_swipe_up": GestureBinding(True, "Recent tabs", "Ctrl + Shift + A"),
            },
        ),
        AppRule(
            id="rule-edge",
            app_name="Microsoft Edge",
            process_name="msedge.exe",
            enabled=True,
            overrides={
                "palm_swipe_right": GestureBinding(True, "Next tab", "Ctrl + Tab"),
                "palm_swipe_left": GestureBinding(True, "Previous tab", "Ctrl + Shift + Tab"),
                "palm_swipe_up": GestureBinding(True, "Recent tabs", "Ctrl + Shift + A"),
            },
        ),
        AppRule(
            id="rule-vscode",
            app_name="Visual Studio Code",
            process_name="code.exe",
            enabled=True,
            overrides={
                "palm_swipe_right": GestureBinding(True, "Next editor tab", "Ctrl + PageDown"),
                "palm_swipe_left": GestureBinding(True, "Previous editor tab", "Ctrl + PageUp"),
                "palm_swipe_up": GestureBinding(True, "Quick open", "Ctrl + P"),
            },
        ),
    ]

    return HandFlowConfig(profiles=profiles, app_rules=app_rules)


def default_config_path() -> Path:
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    return base / "HandFlow" / "settings.json"


def _slugify(name: str, existing_ids: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "profile").lower()).strip("-") or "profile"
    candidate = base
    idx = 2
    while candidate in existing_ids:
        candidate = f"{base}-{idx}"
        idx += 1
    return candidate


def _dict_to_binding(raw: object, fallback: Optional[GestureBinding] = None) -> GestureBinding:
    if not isinstance(raw, dict):
        return copy.deepcopy(fallback) if fallback else GestureBinding(False, "Custom action", "")
    return GestureBinding(
        enabled=bool(raw.get("enabled", fallback.enabled if fallback else False)),
        label=str(raw.get("label", fallback.label if fallback else "Custom action")),
        shortcut=str(raw.get("shortcut", fallback.shortcut if fallback else "")).strip(),
    )


def _dict_to_config(raw: dict) -> HandFlowConfig:
    defaults = create_default_config()
    default_bindings = _default_bindings()

    profiles: List[GestureProfile] = []
    for p in raw.get("profiles", []) if isinstance(raw.get("profiles"), list) else []:
        if not isinstance(p, dict) or not p.get("id") or not p.get("name"):
            continue
        raw_bindings = p.get("bindings") if isinstance(p.get("bindings"), dict) else {}
        bindings: Dict[str, GestureBinding] = {}
        for gid, fb in default_bindings.items():
            # Strip legacy fist_hold cleanly if present in older files.
            bindings[gid] = _dict_to_binding(raw_bindings.get(gid), fb) if gid in raw_bindings else copy.deepcopy(fb)
        profiles.append(
            GestureProfile(
                id=str(p["id"]),
                name=str(p["name"]),
                description=str(p.get("description", "")),
                is_default=bool(p.get("is_default", False)),
                sensitivity=max(0.5, min(2.0, float(p.get("sensitivity", 1.0)))),
                min_swipe_distance=max(0.06, min(0.40, float(p.get("min_swipe_distance", 0.13)))),
                swipe_speed_threshold=max(0.10, min(1.50, float(p.get("swipe_speed_threshold", 0.22)))),
                cooldown_ms=max(250, min(3000, int(p.get("cooldown_ms", 1200)))),
                bindings=bindings,
            )
        )
    if not profiles:
        profiles = defaults.profiles

    app_rules: List[AppRule] = []
    for r in raw.get("app_rules", []) if isinstance(raw.get("app_rules"), list) else []:
        if not isinstance(r, dict) or not r.get("process_name"):
            continue
        raw_ov = r.get("overrides") if isinstance(r.get("overrides"), dict) else {}
        overrides = {
            gid: _dict_to_binding(val)
            for gid, val in raw_ov.items()
            if gid in GESTURE_LABELS
        }
        app_rules.append(
            AppRule(
                id=str(r.get("id") or f"rule-{len(app_rules) + 1}"),
                app_name=str(r.get("app_name") or r["process_name"]),
                process_name=normalize_process_name(str(r["process_name"])),
                enabled=bool(r.get("enabled", True)),
                overrides=overrides,
            )
        )
    if "app_rules" not in raw:
        app_rules = defaults.app_rules

    active_id = str(raw.get("active_profile_id", profiles[0].id))
    if not any(p.id == active_id for p in profiles):
        active_id = profiles[0].id

    return HandFlowConfig(
        version=1,
        active_profile_id=active_id,
        app_rules_enabled=bool(raw.get("app_rules_enabled", True)),
        start_with_windows=bool(raw.get("start_with_windows", False)),
        show_notch=bool(raw.get("show_notch", True)),
        monitor_index=max(0, int(raw.get("monitor_index", 0))),
        hide_in_fullscreen=bool(raw.get("hide_in_fullscreen", True)),
        auto_hide_ms=max(400, min(5000, int(raw.get("auto_hide_ms", 1600)))),
        preferred_hand=str(raw.get("preferred_hand", "Right")) if str(raw.get("preferred_hand", "Right")) in ("Right", "Left", "Either") else "Right",
        mirror_preview=bool(raw.get("mirror_preview", True)),
        min_confidence=max(0.35, min(0.95, float(raw.get("min_confidence", 0.55)))),
        min_visibility=max(0.35, min(0.95, float(raw.get("min_visibility", 0.60)))),
        open_palm_hold_ms=max(150, min(1500, int(raw.get("open_palm_hold_ms", 350)))),
        onboarding_completed=bool(raw.get("onboarding_completed", False)),
        profiles=profiles,
        app_rules=app_rules,
    )


def resolve_gesture_action(
    config: HandFlowConfig,
    active_process: str,
    gesture_id: str,
) -> ResolvedAction:
    """Resolve active foreground app rule override or fall back to active profile."""
    profile = next((p for p in config.profiles if p.id == config.active_profile_id), config.profiles[0])
    proc = normalize_process_name(active_process)

    if config.app_rules_enabled and proc:
        rule = next((r for r in config.app_rules if r.enabled and r.process_name == proc), None)
        if rule is not None and gesture_id in rule.overrides:
            ov = rule.overrides[gesture_id]
            return ResolvedAction(
                enabled=bool(ov.enabled and ov.shortcut.strip()),
                gesture_id=gesture_id,
                label=ov.label,
                shortcut=ov.shortcut.strip(),
                source=f"{rule.app_name} rule",
            )

    binding = profile.bindings.get(gesture_id)
    if binding is None:
        return ResolvedAction(
            enabled=False,
            gesture_id=gesture_id,
            label=GESTURE_LABELS.get(gesture_id, gesture_id),
            shortcut="",
            source=profile.name,
        )
    return ResolvedAction(
        enabled=bool(binding.enabled and binding.shortcut.strip()),
        gesture_id=gesture_id,
        label=binding.label,
        shortcut=binding.shortcut.strip(),
        source=profile.name,
    )


class SettingsStore:
    """Load, save, and safely mutate HandFlow's local JSON configuration."""

    def __init__(self, path: Optional[Path] = None) -> None:
        self.path = Path(path) if path is not None else default_config_path()
        self.config: HandFlowConfig = create_default_config()

    def load(self) -> HandFlowConfig:
        if not self.path.exists():
            self.config = create_default_config()
            return self.config
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Root JSON value must be an object.")
            self.config = _dict_to_config(data)
        except Exception as exc:
            logger.warning("Could not read settings at %s (%s). Using safe defaults.", self.path, exc)
            self.config = create_default_config()
        return self.config

    def save(self) -> bool:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path = self.path.with_suffix(".tmp")
            tmp_path.write_text(json.dumps(asdict(self.config), indent=2), encoding="utf-8")
            tmp_path.replace(self.path)
            return True
        except Exception as exc:
            logger.error("Failed saving settings to %s: %s", self.path, exc)
            return False

    def get_active_profile(self) -> GestureProfile:
        for profile in self.config.profiles:
            if profile.id == self.config.active_profile_id:
                return profile
        return self.config.profiles[0]

    def set_active_profile(self, profile_id: str) -> bool:
        if any(p.id == profile_id for p in self.config.profiles):
            self.config.active_profile_id = profile_id
            return True
        return False

    def create_profile(self, name: str, description: str = "Custom gesture profile.") -> GestureProfile:
        clean_name = name.strip() or "New Profile"
        existing = {p.id for p in self.config.profiles}
        new_id = _slugify(clean_name, existing)
        profile = GestureProfile(
            id=new_id,
            name=clean_name,
            description=description,
            is_default=False,
            bindings=_default_bindings(),
        )
        self.config.profiles.append(profile)
        return profile

    def rename_profile(self, profile_id: str, new_name: str) -> bool:
        clean = new_name.strip()
        if not clean:
            return False
        for profile in self.config.profiles:
            if profile.id == profile_id:
                profile.name = clean
                return True
        return False

    def duplicate_profile(self, profile_id: str, new_name: Optional[str] = None) -> Optional[GestureProfile]:
        source = next((p for p in self.config.profiles if p.id == profile_id), None)
        if source is None:
            return None
        name = (new_name or f"{source.name} Copy").strip()
        existing = {p.id for p in self.config.profiles}
        copy_profile = copy.deepcopy(source)
        copy_profile.id = _slugify(name, existing)
        copy_profile.name = name
        copy_profile.is_default = False
        self.config.profiles.append(copy_profile)
        return copy_profile

    def delete_profile(self, profile_id: str) -> Tuple[bool, str]:
        if len(self.config.profiles) <= 1:
            return False, "At least one profile must remain."
        target = next((p for p in self.config.profiles if p.id == profile_id), None)
        if target is None:
            return False, "Profile not found."
        if target.is_default:
            return False, "Built-in default profiles cannot be deleted."
        self.config.profiles = [p for p in self.config.profiles if p.id != profile_id]
        if self.config.active_profile_id == profile_id:
            self.config.active_profile_id = self.config.profiles[0].id
        return True, f"Deleted profile '{target.name}'."

    def add_or_update_app_rule(
        self,
        app_name: str,
        executable_or_process: str,
        overrides: Dict[str, GestureBinding],
        enabled: bool = True,
    ) -> Optional[AppRule]:
        proc = normalize_process_name(executable_or_process)
        if not proc:
            return None
        existing = next((r for r in self.config.app_rules if r.process_name == proc), None)
        if existing is not None:
            existing.app_name = app_name.strip() or proc
            existing.enabled = enabled
            existing.overrides = copy.deepcopy(overrides)
            return existing
        rule_id = _slugify(f"rule-{proc}", {r.id for r in self.config.app_rules})
        rule = AppRule(
            id=rule_id,
            app_name=app_name.strip() or proc,
            process_name=proc,
            enabled=enabled,
            overrides=copy.deepcopy(overrides),
        )
        self.config.app_rules.append(rule)
        return rule

    def remove_app_rule(self, rule_id: str) -> bool:
        before = len(self.config.app_rules)
        self.config.app_rules = [r for r in self.config.app_rules if r.id != rule_id]
        return len(self.config.app_rules) < before
