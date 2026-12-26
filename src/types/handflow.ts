export type RecognitionState =
  | 'Idle'
  | 'Hand detected'
  | 'Ready'
  | 'Gesture detected'
  | 'Action executing'
  | 'Waiting for neutral pose'
  | 'Paused'
  | 'Camera unavailable';

export type HandPose =
  | 'None'
  | 'Open_Palm'
  | 'Closed_Fist'
  | 'Victory'
  | 'Thumb_Up'
  | 'Partial';

export type GestureId =
  | 'palm_swipe_right'
  | 'palm_swipe_left'
  | 'palm_swipe_up'
  | 'palm_swipe_down'
  | 'fist_swipe_right'
  | 'fist_swipe_left'
  | 'two_fingers'
  | 'thumb_up';

export type ActionId =
  | 'next_tab'
  | 'prev_tab'
  | 'recent_tabs'
  | 'next_app'
  | 'prev_app'
  | 'toggle_pause'
  | 'custom_1'
  | 'custom_2'
  | 'custom_3'
  | 'none';

export type NotchMessageKey =
  | 'Ready'
  | 'Next tab'
  | 'Previous tab'
  | 'Recent tabs'
  | 'Next application'
  | 'Previous application'
  | 'Paused'
  | 'Camera unavailable';

export interface GestureBinding {
  enabled: boolean;
  action: ActionId;
  shortcut: string;
  label: string;
}

export interface Profile {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  sensitivity: number; // 0.5 - 2.0 multiplier
  minSwipeDistance: number; // normalized 0.08 - 0.35
  swipeSpeedThreshold: number; // normalized units/sec 0.25 - 1.5
  cooldownMs: number; // 200 - 2000
  bindings: Record<GestureId, GestureBinding>;
}

export interface AppRule {
  id: string;
  appName: string;
  processName: string;
  executablePath: string;
  enabled: boolean;
  fallbackToProfile: boolean;
  overrides: Partial<Record<GestureId, { enabled: boolean; action: ActionId; shortcut: string }>>;
}

export interface CameraSettings {
  selectedDeviceId: string;
  resolution: '480x270' | '640x360' | '960x540';
  mirrorPreview: boolean;
  status: 'idle' | 'ready' | 'busy' | 'denied' | 'unavailable';
  errorMessage: string;
}

export interface GestureThresholds {
  openPalmHoldMs: number; // 250 - 1500
  fistHoldMs: number; // 600 - 2000
  minConfidence: number; // 0.50 - 0.95
  minVisibility: number; // 0.45 - 0.95
  requireNeutralPoseRearm: boolean;
  flipSwipeDirection: boolean;
}

export interface NotchSettings {
  enabled: boolean;
  theme: 'dark' | 'light';
  animationSpeed: 'crisp' | 'balanced' | 'relaxed';
  expansionDurationMs: number;
  statusDisplayMs: number;
  size: 'compact' | 'standard' | 'wide';
  position: 'primary' | 'secondary' | 'active';
  idleAppearance: 'slim' | 'minimal' | 'hidden';
}

export interface GeneralSettings {
  enabled: boolean;
  startWithWindows: boolean;
  launchMinimized: boolean;
  preferredHand: 'Right' | 'Left' | 'Either';
  requirePalmActivation: boolean;
  appAwareEnabled: boolean;
  activeProfileId: string;
  simulatedAppProcess: string;
  onboardingComplete: boolean;
}

export interface GlobalShortcuts {
  next_tab: string;
  prev_tab: string;
  recent_tabs: string;
  next_app: string;
  prev_app: string;
  toggle_pause: string;
  custom_1: string;
  custom_2: string;
  custom_3: string;
}

export interface HandFlowSettings {
  general: GeneralSettings;
  camera: CameraSettings;
  thresholds: GestureThresholds;
  notch: NotchSettings;
  shortcuts: GlobalShortcuts;
  profiles: Profile[];
  appRules: AppRule[];
}

export interface HandFrameInput {
  timestampMs: number;
  handPresent: boolean;
  pose: HandPose;
  confidence: number;
  visibility: number;
  x: number; // normalized 0..1 (mirrored perspective)
  y: number; // normalized 0..1
  handedness: 'Left' | 'Right';
}

export interface MachineContext {
  state: RecognitionState;
  poseStartMs: number | null;
  lastPose: HandPose;
  anchorX: number | null;
  anchorY: number | null;
  anchorTimeMs: number | null;
  maxDisplacementDuringPose: number;
  cooldownUntilMs: number;
  lockedUntilNeutral: boolean;
  holdTriggeredThisPose: boolean;
  fistSwipeConsumed: boolean;
  neutralHoldStartMs: number | null;
  lastSampleX: number | null;
  lastSampleY: number | null;
  directionFlipCount: number;
  lastSwipeDirection: 'right' | 'left' | 'up' | 'down' | null;
}

export interface MachineStepResult {
  next: MachineContext;
  acceptedGesture: GestureId | null;
  rejectedReason: string | null;
  notchMessage: string | null;
  actionTriggered: ActionId | null;
  shortcutTriggered: string | null;
  ruleSource: string;
}

export interface ShortcutConflict {
  shortcut: string;
  actions: string[];
  suggestion: string;
}

export type AppSection =
  | 'playground'
  | 'setup'
  | 'settings'
  | 'desktop';

export type SettingsTab =
  | 'general'
  | 'camera'
  | 'gestures'
  | 'profiles'
  | 'apps'
  | 'shortcuts'
  | 'appearance'
  | 'privacy';

export interface ActivityEntry {
  id: string;
  timestamp: string;
  gesture: string;
  outcome: 'accepted' | 'rejected' | 'state';
  detail: string;
  source: string;
}
