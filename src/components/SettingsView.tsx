import { AlertCircle, Check, Copy, Keyboard, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ACTION_LABELS, DEFAULT_PROFILES, GESTURE_LABELS } from '../data/defaults';
import { detectShortcutConflicts } from '../engine/gestureStateMachine';
import { ShortcutRecorderModal, type SaveCustomMappingPayload } from './ShortcutRecorderModal';
import type {
  ActionId,
  AppRule,
  GestureId,
  HandFlowSettings,
  Profile,
  SettingsTab,
} from '../types/handflow';

interface SettingsViewProps {
  settings: HandFlowSettings;
  activeTab: SettingsTab;
  onChangeTab: (tab: SettingsTab) => void;
  onUpdateSettings: (updater: (prev: HandFlowSettings) => HandFlowSettings) => void;
  onResetAll: () => void;
  onTestNotch: (label: string) => void;
}

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'camera', label: 'Camera' },
  { id: 'gestures', label: 'Gestures' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'apps', label: 'Application rules' },
  { id: 'shortcuts', label: 'Keyboard shortcuts' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'privacy', label: 'Data and privacy' },
];

const inputClass =
  'w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]';
const labelClass = 'block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1';
const headingClass = 'text-[18px] font-semibold text-[#111318] dark:text-[#F3F4F6]';
const subClass = 'text-[13px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5';
const dividerClass = 'border-b border-[#D8DCE3] dark:border-[#282E3B] pb-3';

export function SettingsView({
  settings,
  activeTab,
  onChangeTab,
  onUpdateSettings,
  onResetAll,
  onTestNotch,
}: SettingsViewProps) {
  const [newProfileName, setNewProfileName] = useState('');
  const [editingProfileName, setEditingProfileName] = useState('');
  const [newAppName, setNewAppName] = useState('');
  const [newAppProcess, setNewAppProcess] = useState('');
  const [newAppPath, setNewAppPath] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [recorderGesture, setRecorderGesture] = useState<GestureId>('two_fingers');
  const [recorderAction, setRecorderAction] = useState<Exclude<ActionId, 'none'> | undefined>(undefined);

  const activeProfile =
    settings.profiles.find((p) => p.id === settings.general.activeProfileId) ||
    settings.profiles[0];

  const shortcutConflicts = detectShortcutConflicts(settings);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const handleCreateProfile = () => {
    const name = newProfileName.trim();
    if (!name) return;
    const id = `custom-${Date.now()}`;
    const cloned: Profile = {
      ...activeProfile,
      id,
      name,
      description: 'Custom gesture profile.',
      builtIn: false,
      bindings: Object.fromEntries(
        Object.entries(activeProfile.bindings).map(([k, v]) => [k, { ...v }]),
      ) as Profile['bindings'],
    };
    onUpdateSettings((prev) => ({
      ...prev,
      profiles: [...prev.profiles, cloned],
      general: { ...prev.general, activeProfileId: id },
    }));
    setNewProfileName('');
    flashNotice(`Created profile "${name}".`);
  };

  const handleDuplicateProfile = () => {
    const id = `copy-${Date.now()}`;
    const name = `${activeProfile.name} Copy`;
    const cloned: Profile = {
      ...activeProfile,
      id,
      name,
      builtIn: false,
      bindings: Object.fromEntries(
        Object.entries(activeProfile.bindings).map(([k, v]) => [k, { ...v }]),
      ) as Profile['bindings'],
    };
    onUpdateSettings((prev) => ({
      ...prev,
      profiles: [...prev.profiles, cloned],
      general: { ...prev.general, activeProfileId: id },
    }));
    flashNotice(`Duplicated "${activeProfile.name}".`);
  };

  const handleRenameProfile = () => {
    const name = editingProfileName.trim();
    if (!name || activeProfile.builtIn) return;
    onUpdateSettings((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, name } : p)),
    }));
    setEditingProfileName('');
    flashNotice(`Renamed profile to "${name}".`);
  };

  const handleDeleteProfile = () => {
    if (activeProfile.builtIn) return;
    const fallback = settings.profiles.find((p) => p.id !== activeProfile.id) || DEFAULT_PROFILES[0];
    onUpdateSettings((prev) => ({
      ...prev,
      profiles: prev.profiles.filter((p) => p.id !== activeProfile.id),
      general: { ...prev.general, activeProfileId: fallback.id },
    }));
    flashNotice(`Deleted "${activeProfile.name}". Switched to ${fallback.name}.`);
  };

  const handleAddAppRule = () => {
    const appName = newAppName.trim();
    const processName = newAppProcess.trim();
    if (!appName || !processName) return;
    const rule: AppRule = {
      id: `rule-${Date.now()}`,
      appName,
      processName,
      executablePath: newAppPath.trim(),
      enabled: true,
      fallbackToProfile: true,
      overrides: {
        palm_swipe_right: { enabled: true, action: 'next_tab', shortcut: 'Ctrl + Tab' },
        palm_swipe_left: { enabled: true, action: 'prev_tab', shortcut: 'Ctrl + Shift + Tab' },
      },
    };
    onUpdateSettings((prev) => ({
      ...prev,
      appRules: [...prev.appRules, rule],
    }));
    setNewAppName('');
    setNewAppProcess('');
    setNewAppPath('');
    flashNotice(`Added application rule for ${appName}.`);
  };

  const openRecorder = (gesture: GestureId = 'two_fingers', action?: Exclude<ActionId, 'none'>) => {
    setRecorderGesture(gesture);
    setRecorderAction(action);
    setRecorderOpen(true);
  };

  const handleSaveCustomMapping = (payload: SaveCustomMappingPayload) => {
    onUpdateSettings((prev) => ({
      ...prev,
      shortcuts: {
        ...prev.shortcuts,
        [payload.actionId]: payload.shortcut,
      },
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id
          ? {
              ...p,
              bindings: {
                ...p.bindings,
                [payload.gestureId]: {
                  enabled: payload.enableGesture,
                  action: payload.actionId,
                  shortcut: payload.shortcut,
                  label: payload.label,
                },
              },
            }
          : p,
      ),
    }));
    flashNotice(`Mapped ${GESTURE_LABELS[payload.gestureId]} to ${payload.shortcut}.`);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
      <nav
        className="md:col-span-3 bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-1.5 flex md:flex-col gap-1 overflow-x-auto"
        aria-label="Settings sections"
      >
        {SETTINGS_TABS.map((tab) => {
          const selected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              aria-current={selected ? 'page' : undefined}
              className={`px-3 py-2 text-[13px] text-left rounded-[4px] border flex items-center justify-between gap-2 whitespace-nowrap hf-press ${
                selected
                  ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA] font-medium'
                  : 'border-transparent text-[#4E5663] dark:text-[#A6AFBF] hover:bg-[#F5F6F8] dark:hover:bg-[#1D222B] hover:text-[#111318] dark:hover:text-[#F3F4F6]'
              }`}
            >
              <span>{tab.label}</span>
              {selected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>

      <div className="md:col-span-9 bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-6 space-y-6">
        {statusNotice && (
          <div className="bg-[#EAF5EE] dark:bg-[#11261B] border border-[#9AC9AB] dark:border-[#2A6243] rounded-[4px] px-3 py-2 text-[12px] text-[#166534] dark:text-[#86EFAC] flex items-center gap-2">
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {statusNotice}
          </div>
        )}

        {/* GENERAL */}
        {activeTab === 'general' && (
          <div className="space-y-5">
            <div className={dividerClass}>
              <h2 className={headingClass}>General</h2>
              <p className={subClass}>
                Core recognition, startup, and preferred hand settings stored locally on this device.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="gen-hand" className={labelClass}>Preferred hand</label>
                <select
                  id="gen-hand"
                  value={settings.general.preferredHand}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      general: { ...prev.general, preferredHand: e.target.value as HandFlowSettings['general']['preferredHand'] },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="Right">Right hand</option>
                  <option value="Left">Left hand</option>
                  <option value="Either">Either hand</option>
                </select>
              </div>
              <div>
                <label htmlFor="gen-profile" className={labelClass}>Default gesture profile</label>
                <select
                  id="gen-profile"
                  value={settings.general.activeProfileId}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      general: { ...prev.general, activeProfileId: e.target.value },
                    }))
                  }
                  className={inputClass}
                >
                  {settings.profiles.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { key: 'enabled' as const, label: 'Enable gesture recognition', desc: 'When off, camera capture is paused.' },
                { key: 'requirePalmActivation' as const, label: 'Require open palm to arm', desc: 'Prevents accidental swipes when entering the frame.' },
                { key: 'startWithWindows' as const, label: 'Start with Windows', desc: 'Optional startup registry entry in desktop build.' },
                { key: 'launchMinimized' as const, label: 'Launch minimised to tray', desc: 'Starts quietly without opening the settings window.' },
              ].map((item) => {
                const checked = settings.general[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={checked}
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        general: { ...prev.general, [item.key]: !prev.general[item.key] },
                      }))
                    }
                    className={`p-3 rounded-[4px] border text-left flex items-start justify-between gap-3 hf-press ${
                      checked
                        ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6]'
                        : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                    }`}
                  >
                    <div>
                      <p className="text-[13px] font-medium text-[#111318] dark:text-[#F3F4F6]">{item.label}</p>
                      <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5">{item.desc}</p>
                    </div>
                    {checked && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* CAMERA */}
        {activeTab === 'camera' && (
          <div className="space-y-5">
            <div className={dividerClass}>
              <h2 className={headingClass}>Camera</h2>
              <p className={subClass}>
                Low-resolution capture reduces laptop CPU usage. Pausing fully releases the webcam.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cam-dev" className={labelClass}>Camera device</label>
                <select
                  id="cam-dev"
                  value={settings.camera.selectedDeviceId}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      camera: { ...prev.camera, selectedDeviceId: e.target.value },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="default-webcam">Integrated Laptop Webcam (Index 0)</option>
                  <option value="usb-webcam">External USB Camera (Index 1)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cam-res" className={labelClass}>Capture resolution</label>
                <select
                  id="cam-res"
                  value={settings.camera.resolution}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      camera: { ...prev.camera, resolution: e.target.value as HandFlowSettings['camera']['resolution'] },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="480x270">480 × 270 (lowest CPU)</option>
                  <option value="640x360">640 × 360 (balanced)</option>
                  <option value="960x540">960 × 540 (high detail)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              aria-pressed={settings.camera.mirrorPreview}
              onClick={() =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  camera: { ...prev.camera, mirrorPreview: !prev.camera.mirrorPreview },
                }))
              }
              className={`w-full sm:w-auto px-4 py-2.5 rounded-[4px] border text-[13px] font-medium flex items-center gap-2 hf-press ${
                settings.camera.mirrorPreview
                  ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                  : 'bg-white dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6]'
              }`}
            >
              {settings.camera.mirrorPreview && <Check className="w-4 h-4" aria-hidden="true" />}
              Mirror preview horizontally
            </button>
          </div>
        )}

        {/* GESTURES */}
        {activeTab === 'gestures' && (
          <div className="space-y-6">
            <div className={dividerClass}>
              <h2 className={headingClass}>Gesture settings</h2>
              <p className={subClass}>
                Accuracy is prioritised over speed. Adjust thresholds carefully to prevent accidental triggers.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="th-open" className={`${labelClass} tabular-nums`}>
                  Open-palm activation hold ({settings.thresholds.openPalmHoldMs} ms)
                </label>
                <input
                  id="th-open"
                  type="range"
                  min={250}
                  max={1200}
                  step={50}
                  value={settings.thresholds.openPalmHoldMs}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, openPalmHoldMs: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>

              <div>
                <label htmlFor="th-conf" className={`${labelClass} tabular-nums`}>
                  Minimum confidence threshold ({Math.round(settings.thresholds.minConfidence * 100)}%)
                </label>
                <input
                  id="th-conf"
                  type="range"
                  min={0.5}
                  max={0.95}
                  step={0.01}
                  value={settings.thresholds.minConfidence}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, minConfidence: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>

              <div>
                <label htmlFor="th-vis" className={`${labelClass} tabular-nums`}>
                  Minimum landmark visibility ({Math.round(settings.thresholds.minVisibility * 100)}%)
                </label>
                <input
                  id="th-vis"
                  type="range"
                  min={0.45}
                  max={0.95}
                  step={0.01}
                  value={settings.thresholds.minVisibility}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      thresholds: { ...prev.thresholds, minVisibility: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={settings.thresholds.requireNeutralPoseRearm}
                onClick={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, requireNeutralPoseRearm: !prev.thresholds.requireNeutralPoseRearm },
                  }))
                }
                className={`p-3 rounded-[4px] border text-left flex items-center justify-between gap-2 hf-press ${
                  settings.thresholds.requireNeutralPoseRearm
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                    : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                }`}
              >
                <span className="text-[13px]">Require neutral open palm to re-arm</span>
                {settings.thresholds.requireNeutralPoseRearm && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />}
              </button>

              <button
                type="button"
                aria-pressed={settings.thresholds.flipSwipeDirection}
                onClick={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, flipSwipeDirection: !prev.thresholds.flipSwipeDirection },
                  }))
                }
                className={`p-3 rounded-[4px] border text-left flex items-center justify-between gap-2 hf-press ${
                  settings.thresholds.flipSwipeDirection
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                    : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                }`}
              >
                <span className="text-[13px]">Flip horizontal swipe direction</span>
                {settings.thresholds.flipSwipeDirection && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />}
              </button>
            </div>

            <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <h3 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
                  Enable or disable individual gestures ({activeProfile.name})
                </h3>
                <button
                  type="button"
                  onClick={() => openRecorder('two_fingers', 'custom_1')}
                  className="h-8 px-3 text-[12px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] flex items-center gap-1.5 hf-press whitespace-nowrap"
                >
                  <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                  Record custom shortcut
                </button>
              </div>
              <div className="divide-y divide-[#EBEEF2] dark:divide-[#242934] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px]">
                {(Object.keys(activeProfile.bindings) as GestureId[]).map((gid) => {
                  const binding = activeProfile.bindings[gid];
                  return (
                    <div key={gid} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[13px] font-medium text-[#111318] dark:text-[#F3F4F6]">{GESTURE_LABELS[gid]}</p>
                        <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] font-mono">
                          {binding.shortcut || 'No shortcut'} {binding.label ? `· ${binding.label}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openRecorder(gid, binding.action !== 'none' ? binding.action : 'custom_1')
                          }
                          className="h-8 px-2.5 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
                        >
                          <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                          Record
                        </button>
                        <button
                          type="button"
                          aria-pressed={binding.enabled}
                          onClick={() =>
                            onUpdateSettings((prev) => ({
                              ...prev,
                              profiles: prev.profiles.map((p) =>
                                p.id === activeProfile.id
                                  ? {
                                      ...p,
                                      bindings: {
                                        ...p.bindings,
                                        [gid]: { ...p.bindings[gid], enabled: !p.bindings[gid].enabled },
                                      },
                                    }
                                  : p,
                              ),
                            }))
                          }
                          className={`h-8 px-3 text-[12px] font-medium rounded-[4px] border flex items-center gap-1.5 hf-press ${
                            binding.enabled
                              ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                              : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                          }`}
                        >
                          {binding.enabled && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                          {binding.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PROFILES */}
        {activeTab === 'profiles' && (
          <div className="space-y-6">
            <div className={dividerClass}>
              <h2 className={headingClass}>Profiles</h2>
              <p className={subClass}>
                Each profile stores its own sensitivity, cooldown, and gesture mappings.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {settings.profiles.map((profile) => {
                const selected = profile.id === activeProfile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        general: { ...prev.general, activeProfileId: profile.id },
                      }))
                    }
                    className={`p-3.5 text-left rounded-[4px] border hf-press flex flex-col justify-between gap-2 ${
                      selected
                        ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6]'
                        : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] hover:bg-[#F5F6F8] dark:hover:bg-[#1D222B]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <span className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">{profile.name}</span>
                      {selected && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">{profile.description}</p>
                    <p className="text-[11px] font-mono text-[#667080] dark:text-[#828CA0] tabular-nums">
                      Sensitivity {profile.sensitivity.toFixed(1)}× · Cooldown {profile.cooldownMs} ms
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4">
              <div>
                <label htmlFor="prof-sens" className={`${labelClass} tabular-nums`}>
                  Sensitivity ({activeProfile.sensitivity.toFixed(1)}×)
                </label>
                <input
                  id="prof-sens"
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={activeProfile.sensitivity}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onUpdateSettings((prev) => ({
                      ...prev,
                      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, sensitivity: val } : p)),
                    }));
                  }}
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>
              <div>
                <label htmlFor="prof-dist" className={`${labelClass} tabular-nums`}>
                  Min swipe distance ({Math.round(activeProfile.minSwipeDistance * 100)}%)
                </label>
                <input
                  id="prof-dist"
                  type="range"
                  min={0.08}
                  max={0.32}
                  step={0.01}
                  value={activeProfile.minSwipeDistance}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onUpdateSettings((prev) => ({
                      ...prev,
                      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, minSwipeDistance: val } : p)),
                    }));
                  }}
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>
              <div>
                <label htmlFor="prof-cool" className={`${labelClass} tabular-nums`}>
                  Cooldown ({activeProfile.cooldownMs} ms)
                </label>
                <input
                  id="prof-cool"
                  type="range"
                  min={250}
                  max={1800}
                  step={50}
                  value={activeProfile.cooldownMs}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onUpdateSettings((prev) => ({
                      ...prev,
                      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, cooldownMs: val } : p)),
                    }));
                  }}
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4">
              <div>
                <label htmlFor="new-prof-name" className={labelClass}>New custom profile name</label>
                <div className="flex items-center gap-2">
                  <input
                    id="new-prof-name"
                    type="text"
                    value={newProfileName}
                    onChange={(e) => setNewProfileName(e.target.value)}
                    placeholder="Reading Mode"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={handleCreateProfile}
                    disabled={!newProfileName.trim()}
                    className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5 hf-press whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Create
                  </button>
                </div>
                {!newProfileName.trim() && (
                  <p className="text-[11px] text-[#667080] dark:text-[#828CA0] mt-1">
                    Enter a name above to enable Create.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="rename-prof" className={labelClass}>Rename selected profile</label>
                <div className="flex items-center gap-2">
                  <input
                    id="rename-prof"
                    type="text"
                    value={editingProfileName}
                    onChange={(e) => setEditingProfileName(e.target.value)}
                    disabled={activeProfile.builtIn}
                    placeholder={activeProfile.name}
                    className={`${inputClass} disabled:opacity-50`}
                  />
                  <button
                    type="button"
                    onClick={handleRenameProfile}
                    disabled={activeProfile.builtIn || !editingProfileName.trim()}
                    className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed hf-press whitespace-nowrap"
                  >
                    Rename
                  </button>
                </div>
                {activeProfile.builtIn && (
                  <p className="text-[11px] text-[#667080] dark:text-[#828CA0] mt-1">
                    Built-in profiles cannot be renamed. Duplicate it to customise.
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <button
                  type="button"
                  onClick={handleDeleteProfile}
                  disabled={activeProfile.builtIn}
                  className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#DC2626] dark:border-[#EF4444] bg-white dark:bg-[#1D1214] text-[#991B1B] dark:text-[#F87171] hover:bg-[#FCEBEB] dark:hover:bg-[#2C1416] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 hf-press"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete profile
                </button>
                {activeProfile.builtIn && (
                  <p className="text-[11px] text-[#667080] dark:text-[#828CA0] mt-1">
                    Safe default profiles cannot be deleted.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDuplicateProfile}
                  className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Duplicate profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings((prev) => ({
                      ...prev,
                      profiles: DEFAULT_PROFILES.map((p) => ({
                        ...p,
                        bindings: Object.fromEntries(
                          Object.entries(p.bindings).map(([k, v]) => [k, { ...v }]),
                        ) as Profile['bindings'],
                      })),
                      general: { ...prev.general, activeProfileId: 'browser-mode' },
                    }));
                    flashNotice('Default profiles restored.');
                  }}
                  className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Restore defaults
                </button>
              </div>
            </div>
          </div>
        )}

        {/* APPLICATION RULES */}
        {activeTab === 'apps' && (
          <div className="space-y-6">
            <div className={`${dividerClass} flex flex-wrap items-center justify-between gap-3`}>
              <div>
                <h2 className={headingClass}>Application rules</h2>
                <p className={subClass}>
                  Override gesture shortcuts for specific Windows foreground processes. Unknown shortcuts never fire automatically.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={settings.general.appAwareEnabled}
                onClick={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    general: { ...prev.general, appAwareEnabled: !prev.general.appAwareEnabled },
                  }))
                }
                className={`h-9 px-3.5 text-[12px] font-medium rounded-[4px] border flex items-center gap-1.5 hf-press whitespace-nowrap ${
                  settings.general.appAwareEnabled
                    ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                    : 'bg-white dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254] text-[#4E5663] dark:text-[#A6AFBF]'
                }`}
              >
                {settings.general.appAwareEnabled && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                App-aware mode {settings.general.appAwareEnabled ? 'on' : 'off'}
              </button>
            </div>

            <div className="space-y-3">
              {settings.appRules.map((rule) => (
                <div key={rule.id} className="border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 space-y-2.5 bg-white dark:bg-[#0D0F13]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">{rule.appName}</p>
                      <p className="text-[12px] font-mono text-[#4E5663] dark:text-[#A6AFBF]">{rule.processName}</p>
                      {rule.executablePath && (
                        <p className="text-[11px] font-mono text-[#667080] dark:text-[#828CA0] mt-0.5">{rule.executablePath}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={rule.enabled}
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            appRules: prev.appRules.map((r) =>
                              r.id === rule.id ? { ...r, enabled: !r.enabled } : r,
                            ),
                          }))
                        }
                        className={`h-8 px-3 text-[12px] font-medium rounded-[4px] border flex items-center gap-1.5 hf-press ${
                          rule.enabled
                            ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                            : 'bg-white dark:bg-[#15181F] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                        }`}
                      >
                        {rule.enabled && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                        {rule.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove rule for ${rule.appName}`}
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            appRules: prev.appRules.filter((r) => r.id !== rule.id),
                          }))
                        }
                        className="h-8 px-2.5 text-[12px] rounded-[4px] border border-[#D8DCE3] dark:border-[#282E3B] text-[#991B1B] dark:text-[#F87171] hover:bg-[#FCEBEB] dark:hover:bg-[#2C1416] hf-press"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#EBEEF2] dark:border-[#242934] text-[12px]">
                    {(['palm_swipe_right', 'palm_swipe_left', 'palm_swipe_up'] as GestureId[]).map((gid) => {
                      const ov = rule.overrides[gid];
                      return (
                        <div key={gid} className="bg-[#F5F6F8] dark:bg-[#15181F] px-2.5 py-1.5 rounded-[4px]">
                          <span className="text-[#4E5663] dark:text-[#A6AFBF] block">{GESTURE_LABELS[gid]}</span>
                          <span className="font-mono text-[#111318] dark:text-[#F3F4F6]">{ov ? ov.shortcut : 'Fallback to profile'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4 space-y-3">
              <h3 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">Add application rule</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="app-name" className={labelClass}>Application name</label>
                  <input id="app-name" type="text" value={newAppName} onChange={(e) => setNewAppName(e.target.value)} placeholder="Obsidian" className={inputClass} />
                </div>
                <div>
                  <label htmlFor="app-proc" className={labelClass}>Process name</label>
                  <input id="app-proc" type="text" value={newAppProcess} onChange={(e) => setNewAppProcess(e.target.value)} placeholder="Obsidian.exe" className={`${inputClass} font-mono`} />
                </div>
                <div>
                  <label htmlFor="app-path" className={labelClass}>Executable path (optional)</label>
                  <input id="app-path" type="text" value={newAppPath} onChange={(e) => setNewAppPath(e.target.value)} placeholder="C:\Users\...\Obsidian.exe" className={`${inputClass} font-mono`} />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleAddAppRule}
                  disabled={!newAppName.trim() || !newAppProcess.trim()}
                  className="h-9 px-4 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed hf-press"
                >
                  Add rule
                </button>
                {(!newAppName.trim() || !newAppProcess.trim()) && (
                  <span className="text-[12px] text-[#667080] dark:text-[#828CA0]">
                    Enter both application name and process name to add a rule.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SHORTCUTS */}
        {activeTab === 'shortcuts' && (
          <div className="space-y-5">
            <div className={`${dividerClass} flex flex-wrap items-center justify-between gap-3`}>
              <div>
                <h2 className={headingClass}>Keyboard shortcuts</h2>
                <p className={subClass}>
                  Customise Windows key combinations or record new shortcuts for user-defined gestures. Duplicate shortcuts are flagged automatically.
                </p>
              </div>
              <button
                type="button"
                data-testid="open-shortcut-recorder-btn"
                onClick={() => openRecorder('two_fingers', 'custom_1')}
                className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] flex items-center gap-1.5 hf-press whitespace-nowrap"
              >
                <Keyboard className="w-4 h-4" aria-hidden="true" />
                Record custom shortcut
              </button>
            </div>

            {shortcutConflicts.length > 0 && (
              <div
                className="bg-[#FCEBEB] dark:bg-[#2C1416] border border-[#E5A3A3] dark:border-[#991B1B] rounded-[4px] p-3.5 space-y-1.5 text-[13px] text-[#7F1D1D] dark:text-[#FCA5A5]"
                role="alert"
                data-testid="shortcut-conflict-banner"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Shortcut conflict detected
                </div>
                {shortcutConflicts.map((c) => (
                  <p key={c.shortcut} className="text-[12px]">
                    <span className="font-mono font-medium">{c.shortcut}</span> is assigned to {c.actions.join(' and ')}. {c.suggestion}
                  </p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(Object.keys(settings.shortcuts) as Array<keyof HandFlowSettings['shortcuts']>).map((key) => {
                const label = ACTION_LABELS[key as ActionId] || key;
                const matchedGesture = (Object.keys(activeProfile.bindings) as GestureId[]).find(
                  (gid) => activeProfile.bindings[gid].action === key,
                );
                return (
                  <div key={key}>
                    <label htmlFor={`sc-${key}`} className={labelClass}>{label}</label>
                    <div className="flex items-center gap-2">
                      <input
                        id={`sc-${key}`}
                        type="text"
                        value={settings.shortcuts[key]}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            shortcuts: { ...prev.shortcuts, [key]: e.target.value },
                          }))
                        }
                        className={`${inputClass} font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => openRecorder(matchedGesture || 'two_fingers', key)}
                        aria-label={`Record shortcut for ${label}`}
                        className="h-9 px-2.5 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1 shrink-0 hf-press"
                      >
                        <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                        Record
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* APPEARANCE */}
        {activeTab === 'appearance' && (
          <div className="space-y-5">
            <div className={`${dividerClass} flex flex-wrap items-center justify-between gap-3`}>
              <div>
                <h2 className={headingClass}>Appearance</h2>
                <p className={subClass}>
                  Choose dark or light mode and configure the MacBook-style notch attached to the top edge of your screen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onTestNotch('Next tab')}
                className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#1849C6] dark:border-[#3B82F6] bg-[#EDF2FE] dark:bg-[#152238] text-[#1849C6] dark:text-[#60A5FA] hover:bg-[#DCE7FD] dark:hover:bg-[#1D3050] hf-press whitespace-nowrap"
              >
                Preview notch
              </button>
            </div>

            <div>
              <span className={labelClass}>Interface theme</span>
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                {(['dark', 'light'] as const).map((mode) => {
                  const selected = settings.notch.theme === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          notch: { ...prev.notch, theme: mode },
                        }))
                      }
                      className={`h-10 px-3.5 rounded-[4px] border text-[13px] font-medium flex items-center justify-between gap-2 hf-press ${
                        selected
                          ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                          : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                      }`}
                    >
                      <span>{mode === 'dark' ? 'Dark mode' : 'Light mode'}</span>
                      {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="nt-speed" className={labelClass}>Animation speed</label>
                <select
                  id="nt-speed"
                  value={settings.notch.animationSpeed}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      notch: { ...prev.notch, animationSpeed: e.target.value as HandFlowSettings['notch']['animationSpeed'] },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="crisp">Crisp (180 ms)</option>
                  <option value="balanced">Balanced (260 ms)</option>
                  <option value="relaxed">Relaxed (360 ms)</option>
                </select>
              </div>
              <div>
                <label htmlFor="nt-size" className={labelClass}>Notch size</label>
                <select
                  id="nt-size"
                  value={settings.notch.size}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      notch: { ...prev.notch, size: e.target.value as HandFlowSettings['notch']['size'] },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="compact">Compact</option>
                  <option value="standard">Standard</option>
                  <option value="wide">Wide</option>
                </select>
              </div>
              <div>
                <label htmlFor="nt-idle" className={labelClass}>Idle appearance</label>
                <select
                  id="nt-idle"
                  value={settings.notch.idleAppearance}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      notch: { ...prev.notch, idleAppearance: e.target.value as HandFlowSettings['notch']['idleAppearance'] },
                    }))
                  }
                  className={inputClass}
                >
                  <option value="slim">Slim bar (always visible)</option>
                  <option value="minimal">Minimal lip</option>
                  <option value="hidden">Hidden until hand detected</option>
                </select>
              </div>
              <div>
                <label htmlFor="nt-dur" className={`${labelClass} tabular-nums`}>
                  Status display duration ({settings.notch.statusDisplayMs} ms)
                </label>
                <input
                  id="nt-dur"
                  type="range"
                  min={800}
                  max={4000}
                  step={200}
                  value={settings.notch.statusDisplayMs}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      notch: { ...prev.notch, statusDisplayMs: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                />
              </div>
            </div>

            <button
              type="button"
              aria-pressed={settings.notch.enabled}
              onClick={() =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  notch: { ...prev.notch, enabled: !prev.notch.enabled },
                }))
              }
              className={`px-4 py-2 rounded-[4px] border text-[13px] font-medium flex items-center gap-2 hf-press ${
                settings.notch.enabled
                  ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                  : 'bg-white dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254] text-[#4E5663] dark:text-[#A6AFBF]'
              }`}
            >
              {settings.notch.enabled && <Check className="w-4 h-4" aria-hidden="true" />}
              Dynamic notch {settings.notch.enabled ? 'enabled' : 'disabled'}
            </button>
          </div>
        )}

        {/* PRIVACY */}
        {activeTab === 'privacy' && (
          <div className="space-y-5">
            <div className={dividerClass}>
              <h2 className={headingClass}>Data and privacy</h2>
              <p className={subClass}>
                HandFlow runs completely locally with zero cloud dependencies or recordings.
              </p>
            </div>

            <div className="space-y-2.5 text-[13px] text-[#111318] dark:text-[#D5DAE3]">
              <p>
                <strong>What is stored locally:</strong> Gesture profiles, sensitivity thresholds, keyboard shortcuts, application rules, theme preference, and notch settings (saved in your browser&apos;s <span className="font-mono text-[12px]">localStorage</span> here, and in a local JSON file in the Windows app).
              </p>
              <p>
                <strong>What is never stored or transmitted:</strong> Webcam frames, video recordings, screenshots, hand images, or telemetry.
              </p>
            </div>

            <div className="border-t border-[#D8DCE3] dark:border-[#282E3B] pt-4">
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="h-9 px-4 text-[13px] font-medium rounded-[4px] border border-[#DC2626] dark:border-[#EF4444] bg-white dark:bg-[#1D1214] text-[#991B1B] dark:text-[#F87171] hover:bg-[#FCEBEB] dark:hover:bg-[#2C1416] hf-press"
                >
                  Reset all settings
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[13px] text-[#991B1B] dark:text-[#F87171] font-medium">
                    Restore factory defaults?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAll();
                      setConfirmReset(false);
                      flashNotice('All settings reset to defaults.');
                    }}
                    className="h-9 px-4 text-[13px] font-medium rounded-[4px] bg-[#991B1B] text-white hover:bg-[#7F1D1D] hf-press"
                  >
                    Confirm reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="h-9 px-4 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hf-press"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ShortcutRecorderModal
        open={recorderOpen}
        settings={settings}
        activeProfile={activeProfile}
        initialGestureId={recorderGesture}
        initialActionId={recorderAction}
        onClose={() => setRecorderOpen(false)}
        onSave={handleSaveCustomMapping}
      />
    </div>
  );
}
