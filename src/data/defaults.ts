import type {
  ActionId,
  AppRule,
  GestureBinding,
  GestureId,
  GlobalShortcuts,
  HandFlowSettings,
  Profile,
} from '../types/handflow';

export const ACTION_LABELS: Record<ActionId, string> = {
  next_tab: 'Next tab',
  prev_tab: 'Previous tab',
  recent_tabs: 'Recent tabs',
  next_app: 'Next application',
  prev_app: 'Previous application',
  toggle_pause: 'Pause / resume',
  custom_1: 'Custom action 1',
  custom_2: 'Custom action 2',
  custom_3: 'Custom action 3',
  none: 'No action',
};

export const GESTURE_LABELS: Record<GestureId, string> = {
  palm_swipe_right: 'Open-palm swipe right',
  palm_swipe_left: 'Open-palm swipe left',
  palm_swipe_up: 'Open-palm swipe up',
  palm_swipe_down: 'Open-palm swipe down (optional)',
  fist_swipe_right: 'Fist swipe right',
  fist_swipe_left: 'Fist swipe left',
  two_fingers: 'Two fingers held up (optional)',
  thumb_up: 'Thumb up (optional)',
};

export const DEFAULT_SHORTCUTS: GlobalShortcuts = {
  next_tab: 'Ctrl + Tab',
  prev_tab: 'Ctrl + Shift + Tab',
  recent_tabs: 'Ctrl + Shift + A',
  next_app: 'Alt + Tab',
  prev_app: 'Alt + Shift + Tab',
  toggle_pause: 'Ctrl + Alt + G',
  custom_1: 'Ctrl + Shift + T',
  custom_2: 'Ctrl + L',
  custom_3: 'Ctrl + W',
};

function makeBindings(
  overrides: Partial<Record<GestureId, Partial<GestureBinding>>> = {},
): Record<GestureId, GestureBinding> {
  const base: Record<GestureId, GestureBinding> = {
    palm_swipe_right: {
      enabled: true,
      action: 'next_tab',
      shortcut: DEFAULT_SHORTCUTS.next_tab,
      label: 'Next browser tab',
    },
    palm_swipe_left: {
      enabled: true,
      action: 'prev_tab',
      shortcut: DEFAULT_SHORTCUTS.prev_tab,
      label: 'Previous browser tab',
    },
    palm_swipe_up: {
      enabled: true,
      action: 'recent_tabs',
      shortcut: DEFAULT_SHORTCUTS.recent_tabs,
      label: 'Tab search / recent tabs',
    },
    palm_swipe_down: {
      enabled: false,
      action: 'custom_3',
      shortcut: DEFAULT_SHORTCUTS.custom_3,
      label: 'Close active tab',
    },
    fist_swipe_right: {
      enabled: true,
      action: 'next_app',
      shortcut: DEFAULT_SHORTCUTS.next_app,
      label: 'Next application',
    },
    fist_swipe_left: {
      enabled: true,
      action: 'prev_app',
      shortcut: DEFAULT_SHORTCUTS.prev_app,
      label: 'Previous application',
    },
    two_fingers: {
      enabled: false,
      action: 'custom_1',
      shortcut: DEFAULT_SHORTCUTS.custom_1,
      label: 'Reopen closed tab',
    },
    thumb_up: {
      enabled: false,
      action: 'custom_2',
      shortcut: DEFAULT_SHORTCUTS.custom_2,
      label: 'Focus address bar',
    },
  };

  for (const key of Object.keys(overrides) as GestureId[]) {
    base[key] = { ...base[key], ...overrides[key] };
  }
  return base;
}

export const DEFAULT_PROFILES: Profile[] = [
  {
    id: 'browser-mode',
    name: 'Browser Mode',
    description: 'Open-palm swipes control tabs and upward swipe opens tab search. Fist swipes switch apps.',
    builtIn: true,
    sensitivity: 1.0,
    minSwipeDistance: 0.13,
    swipeSpeedThreshold: 0.22,
    cooldownMs: 1200,
    bindings: makeBindings(),
  },
  {
    id: 'desktop-mode',
    name: 'Desktop Mode',
    description: 'Tuned for quick Windows Alt + Tab switching with relaxed sensitivity and longer cooldown.',
    builtIn: true,
    sensitivity: 0.9,
    minSwipeDistance: 0.18,
    swipeSpeedThreshold: 0.38,
    cooldownMs: 1200,
    bindings: makeBindings({
      palm_swipe_right: { enabled: true, action: 'next_app', shortcut: 'Alt + Tab', label: 'Next application' },
      palm_swipe_left: { enabled: true, action: 'prev_app', shortcut: 'Alt + Shift + Tab', label: 'Previous application' },
      palm_swipe_up: { enabled: false, action: 'recent_tabs', shortcut: 'Win + Tab', label: 'Task View' },
    }),
  },
  {
    id: 'custom-mode',
    name: 'Custom Mode',
    description: 'Editable profile for personalised shortcuts, optional poses, and custom sensitivity.',
    builtIn: false,
    sensitivity: 1.1,
    minSwipeDistance: 0.15,
    swipeSpeedThreshold: 0.32,
    cooldownMs: 1000,
    bindings: makeBindings({
      two_fingers: { enabled: true, action: 'custom_1', shortcut: 'Ctrl + Shift + T', label: 'Reopen closed tab' },
    }),
  },
];

export const DEFAULT_APP_RULES: AppRule[] = [
  {
    id: 'rule-chrome',
    appName: 'Google Chrome',
    processName: 'chrome.exe',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    enabled: true,
    fallbackToProfile: true,
    overrides: {
      palm_swipe_right: { enabled: true, action: 'next_tab', shortcut: 'Ctrl + Tab' },
      palm_swipe_left: { enabled: true, action: 'prev_tab', shortcut: 'Ctrl + Shift + Tab' },
      palm_swipe_up: { enabled: true, action: 'recent_tabs', shortcut: 'Ctrl + Shift + A' },
    },
  },
  {
    id: 'rule-edge',
    appName: 'Microsoft Edge',
    processName: 'msedge.exe',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    enabled: true,
    fallbackToProfile: true,
    overrides: {
      palm_swipe_right: { enabled: true, action: 'next_tab', shortcut: 'Ctrl + Tab' },
      palm_swipe_left: { enabled: true, action: 'prev_tab', shortcut: 'Ctrl + Shift + Tab' },
      palm_swipe_up: { enabled: true, action: 'recent_tabs', shortcut: 'Ctrl + Shift + A' },
    },
  },
  {
    id: 'rule-vscode',
    appName: 'Visual Studio Code',
    processName: 'Code.exe',
    executablePath: '%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe',
    enabled: true,
    fallbackToProfile: true,
    overrides: {
      palm_swipe_right: { enabled: true, action: 'next_tab', shortcut: 'Ctrl + PageDown' },
      palm_swipe_left: { enabled: true, action: 'prev_tab', shortcut: 'Ctrl + PageUp' },
      palm_swipe_up: { enabled: true, action: 'recent_tabs', shortcut: 'Ctrl + P' },
    },
  },
];

export const SIMULATED_APPS = [
  { name: 'Google Chrome', processName: 'chrome.exe' },
  { name: 'Microsoft Edge', processName: 'msedge.exe' },
  { name: 'Visual Studio Code', processName: 'Code.exe' },
  { name: 'File Explorer', processName: 'explorer.exe' },
];

export function createDefaultSettings(): HandFlowSettings {
  return {
    general: {
      enabled: true,
      startWithWindows: false,
      launchMinimized: true,
      preferredHand: 'Right',
      requirePalmActivation: true,
      appAwareEnabled: true,
      activeProfileId: 'browser-mode',
      simulatedAppProcess: 'chrome.exe',
      onboardingComplete: false,
    },
    camera: {
      selectedDeviceId: 'default-webcam',
      resolution: '640x360',
      mirrorPreview: true,
      status: 'ready',
      errorMessage: '',
    },
    thresholds: {
      openPalmHoldMs: 350,
      fistHoldMs: 950,
      minConfidence: 0.55,
      minVisibility: 0.6,
      requireNeutralPoseRearm: true,
      flipSwipeDirection: false,
    },
    notch: {
      enabled: true,
      theme: 'dark',
      animationSpeed: 'balanced',
      expansionDurationMs: 260,
      statusDisplayMs: 1800,
      size: 'standard',
      position: 'primary',
      idleAppearance: 'slim',
    },
    shortcuts: { ...DEFAULT_SHORTCUTS },
    profiles: DEFAULT_PROFILES.map((p) => ({
      ...p,
      bindings: Object.fromEntries(
        Object.entries(p.bindings).map(([k, v]) => [k, { ...v }]),
      ) as Record<GestureId, GestureBinding>,
    })),
    appRules: DEFAULT_APP_RULES.map((r) => ({
      ...r,
      overrides: { ...r.overrides },
    })),
  };
}
