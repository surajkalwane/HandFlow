/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Hand, Moon, Pause, Play, Sun } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DesktopBuildView } from './components/DesktopBuildView';
import { DynamicNotch } from './components/DynamicNotch';
import { GesturePlayground } from './components/GesturePlayground';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { SetupWizard } from './components/SetupWizard';
import { TrayMenuPopover } from './components/TrayMenuPopover';
import { ACTION_LABELS, createDefaultSettings, GESTURE_LABELS } from './data/defaults';
import {
  createInitialContext,
  getActiveAppRule,
  getActiveProfile,
  stepGestureMachine,
} from './engine/gestureStateMachine';
import type {
  ActivityEntry,
  AppSection,
  HandFlowSettings,
  HandFrameInput,
  MachineContext,
  SettingsTab,
} from './types/handflow';

const STORAGE_KEY = 'handflow.settings.v3';
const LEGACY_STORAGE_KEY = 'handflow.settings.v2';

function loadSettings(): HandFlowSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const defaults = createDefaultSettings();
    if (!raw) {
      const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Partial<HandFlowSettings>;
        return {
          ...defaults,
          notch: {
            ...defaults.notch,
            theme: legacy.notch?.theme === 'light' ? 'light' : 'dark',
          },
        };
      }
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<HandFlowSettings>;
    return {
      ...defaults,
      ...parsed,
      general: { ...defaults.general, ...(parsed.general || {}) },
      camera: { ...defaults.camera, ...(parsed.camera || {}) },
      thresholds: { ...defaults.thresholds, ...(parsed.thresholds || {}) },
      notch: {
        ...defaults.notch,
        ...(parsed.notch || {}),
        theme: parsed.notch?.theme === 'light' ? 'light' : 'dark',
      },
      shortcuts: { ...defaults.shortcuts, ...(parsed.shortcuts || {}) },
      profiles:
        Array.isArray(parsed.profiles) && parsed.profiles.length > 0
          ? parsed.profiles.map((p) => {
              const cleaned = { ...(p.bindings as Record<string, unknown>) };
              delete cleaned.fist_hold;
              return { ...p, bindings: cleaned as HandFlowSettings['profiles'][number]['bindings'] };
            })
          : defaults.profiles,
      appRules: Array.isArray(parsed.appRules) ? parsed.appRules : defaults.appRules,
    };
  } catch {
    return createDefaultSettings();
  }
}

export default function App() {
  const [settings, setSettings] = useState<HandFlowSettings>(() => loadSettings());
  const [section, setSection] = useState<AppSection>('playground');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [machineContext, setMachineContext] = useState<MachineContext>(() => createInitialContext(false));
  const [cameraAvailable, setCameraAvailable] = useState(true);
  const [practiceMode, setPracticeMode] = useState(false);

  const [notchMessage, setNotchMessage] = useState<string | null>(null);
  const [notchExpanded, setNotchExpanded] = useState(false);
  const notchTimerRef = useRef<number | null>(null);

  const [lastRejectedReason, setLastRejectedReason] = useState<string | null>(null);
  const [lastAcceptedLabel, setLastAcceptedLabel] = useState<string | null>(null);
  const [lastShortcut, setLastShortcut] = useState<string | null>(null);
  const [lastRuleSource, setLastRuleSource] = useState<string>('Browser Mode');
  const [recentActivity, setRecentActivity] = useState<ActivityEntry[]>([]);

  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [recentTabsOpen, setRecentTabsOpen] = useState(false);
  const [activeAppIndex, setActiveAppIndex] = useState(0);

  const [trayOpen, setTrayOpen] = useState(false);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const machineContextRef = useRef<MachineContext>(machineContext);
  const settingsRef = useRef<HandFlowSettings>(settings);
  const cameraAvailableRef = useRef<boolean>(cameraAvailable);
  const practiceModeRef = useRef<boolean>(practiceMode);

  useEffect(() => {
    machineContextRef.current = machineContext;
  }, [machineContext]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    cameraAvailableRef.current = cameraAvailable;
  }, [cameraAvailable]);
  useEffect(() => {
    practiceModeRef.current = practiceMode;
  }, [practiceMode]);

  // Sync Tailwind v4 class-based dark mode with settings (default dark).
  useEffect(() => {
    const root = document.documentElement;
    if (settings.notch.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.notch.theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  const showNotch = useCallback(
    (message: string, autoCollapse = true) => {
      if (notchTimerRef.current !== null) {
        window.clearTimeout(notchTimerRef.current);
        notchTimerRef.current = null;
      }
      setNotchMessage(message);
      setNotchExpanded(true);
      if (autoCollapse) {
        notchTimerRef.current = window.setTimeout(() => {
          setNotchExpanded(false);
          notchTimerRef.current = null;
        }, settings.notch.statusDisplayMs);
      }
    },
    [settings.notch.statusDisplayMs],
  );

  useEffect(() => {
    return () => {
      if (notchTimerRef.current !== null) {
        window.clearTimeout(notchTimerRef.current);
      }
    };
  }, []);

  const pushActivity = useCallback((entry: Omit<ActivityEntry, 'id' | 'timestamp'>) => {
    const now = new Date();
    const timestamp = now.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setRecentActivity((prev) => {
      if (
        prev.length > 0 &&
        entry.outcome === 'rejected' &&
        prev[0].outcome === 'rejected' &&
        prev[0].detail === entry.detail
      ) {
        return prev;
      }
      return [
        { id: `${Date.now()}-${Math.random()}`, timestamp, ...entry },
        ...prev.slice(0, 19),
      ];
    });
  }, []);

  const navigateSection = useCallback(
    (next: AppSection) => {
      scrollPositionsRef.current[section] = window.scrollY;
      setSection(next);
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: scrollPositionsRef.current[next] || 0, behavior: 'auto' });
      });
    },
    [section],
  );

  const togglePause = useCallback(() => {
    const prev = machineContextRef.current;
    const willPause = prev.state !== 'Paused';
    const next = createInitialContext(willPause);
    machineContextRef.current = next;
    setMachineContext(next);
    if (willPause) {
      showNotch('Paused', true);
      pushActivity({
        gesture: 'Pause shortcut',
        outcome: 'state',
        detail: 'Paused — camera released.',
        source: 'System',
      });
    } else {
      showNotch('Ready', true);
      pushActivity({
        gesture: 'Resume shortcut',
        outcome: 'state',
        detail: 'Resumed — recognition ready.',
        source: 'System',
      });
    }
  }, [pushActivity, showNotch]);

  const toggleTheme = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      notch: {
        ...prev.notch,
        theme: prev.notch.theme === 'dark' ? 'light' : 'dark',
      },
    }));
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (document.querySelector('[data-shortcut-recorder-open="true"]')) {
        return;
      }
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [togglePause]);

  const handleFeedFrame = useCallback(
    (frame: HandFrameInput) => {
      const prev = machineContextRef.current;
      const currentSettings = settingsRef.current;
      const result = stepGestureMachine(
        prev,
        frame,
        currentSettings,
        cameraAvailableRef.current,
        currentSettings.general.simulatedAppProcess,
      );

      machineContextRef.current = result.next;
      setMachineContext(result.next);
      setLastRuleSource(result.ruleSource);

      if (result.notchMessage) {
        showNotch(result.notchMessage, true);
      }

      if (result.rejectedReason) {
        setLastRejectedReason(result.rejectedReason);
        pushActivity({
          gesture: frame.pose.replace('_', ' '),
          outcome: 'rejected',
          detail: result.rejectedReason,
          source: result.ruleSource,
        });
      } else if (result.acceptedGesture && result.actionTriggered) {
        setLastRejectedReason(null);
        const actionText = ACTION_LABELS[result.actionTriggered] || result.actionTriggered;
        setLastAcceptedLabel(actionText);
        setLastShortcut(result.shortcutTriggered);
        pushActivity({
          gesture: GESTURE_LABELS[result.acceptedGesture],
          outcome: 'accepted',
          detail: practiceModeRef.current
            ? `Practice mode: would run ${actionText} (${result.shortcutTriggered || 'no key'}).`
            : `${actionText} (${result.shortcutTriggered || 'no key'})`,
          source: result.ruleSource,
        });

        if (!practiceModeRef.current) {
          if (result.actionTriggered === 'next_tab') {
            setActiveTabIndex((i) => (i + 1) % 4);
            setRecentTabsOpen(false);
          } else if (result.actionTriggered === 'prev_tab') {
            setActiveTabIndex((i) => (i + 3) % 4);
            setRecentTabsOpen(false);
          } else if (result.actionTriggered === 'recent_tabs') {
            setRecentTabsOpen((open) => !open);
          } else if (result.actionTriggered === 'next_app') {
            setActiveAppIndex((i) => (i + 1) % 4);
          } else if (result.actionTriggered === 'prev_app') {
            setActiveAppIndex((i) => (i + 3) % 4);
          }
        }
      } else if (result.next.state === 'Ready' && prev.state !== 'Ready') {
        setLastRejectedReason(null);
        pushActivity({
          gesture: 'Open palm hold',
          outcome: 'state',
          detail: 'Armed and ready for swipe gestures.',
          source: result.ruleSource,
        });
      } else if (result.next.state === 'Idle' && prev.state !== 'Idle') {
        setLastRejectedReason(null);
      } else if (
        result.next.state === 'Hand detected' &&
        !result.rejectedReason
      ) {
        setLastRejectedReason(null);
      }
    },
    [pushActivity, showNotch],
  );

  const handleSetCameraAvailable = useCallback(
    (available: boolean, error?: string) => {
      cameraAvailableRef.current = available;
      setCameraAvailable(available);
      if (!available) {
        const nextCtx = { ...createInitialContext(false), state: 'Camera unavailable' as const };
        machineContextRef.current = nextCtx;
        setMachineContext(nextCtx);
        setLastRejectedReason(
          error || 'Camera unavailable. Check connections or close apps using the webcam, then click Restore camera.',
        );
        showNotch('Camera unavailable', false);
      } else {
        const nextCtx = createInitialContext(false);
        machineContextRef.current = nextCtx;
        setMachineContext(nextCtx);
        setLastRejectedReason(null);
        showNotch('Ready', true);
      }
    },
    [showNotch],
  );

  const handleResetAll = useCallback(() => {
    const fresh = createDefaultSettings();
    setSettings(fresh);
    setMachineContext(createInitialContext(false));
    setCameraAvailable(true);
    setLastRejectedReason(null);
    setLastAcceptedLabel(null);
    setLastShortcut(null);
    setRecentActivity([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    showNotch('Ready', true);
  }, [showNotch]);

  const activeProfile = getActiveProfile(settings);
  const activeAppRule = getActiveAppRule(settings, settings.general.simulatedAppProcess);
  const isPaused = machineContext.state === 'Paused';
  const isDark = settings.notch.theme === 'dark';

  const navItems: Array<{ id: AppSection; label: string }> = [
    { id: 'playground', label: 'Playground' },
    { id: 'settings', label: 'Settings' },
    { id: 'setup', label: 'Setup guide' },
    { id: 'desktop', label: 'Desktop build' },
  ];

  return (
    <div className="min-h-screen bg-[#F5F6F8] dark:bg-[#0D0F13] text-[#111318] dark:text-[#F3F4F6] flex flex-col">
      <DynamicNotch
        message={notchMessage}
        state={machineContext.state}
        activeProfileName={activeProfile.name}
        activeRuleLabel={activeAppRule ? activeAppRule.appName : activeProfile.name}
        expanded={notchExpanded}
        settings={settings.notch}
      />

      <header className="sticky top-0 z-30 bg-white dark:bg-[#15181F] border-b border-[#D8DCE3] dark:border-[#282E3B] pt-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigateSection('playground')}
            className="text-[17px] font-semibold tracking-tight text-[#111318] dark:text-[#F3F4F6] whitespace-nowrap shrink-0"
          >
            HandFlow
          </button>

          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto" aria-label="Primary">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 text-[13px] whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-semibold'
                      : 'border-transparent text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={togglePause}
              className="h-9 px-3.5 rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white text-[13px] font-medium hover:bg-[#133B9F] dark:hover:bg-[#2563EB] flex items-center gap-2 whitespace-nowrap shrink-0 hf-press"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
              {isPaused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-6 pb-20">
        {section === 'playground' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-[24px] font-semibold text-[#111318] dark:text-[#F3F4F6] tracking-tight">
                  Gesture playground
                </h1>
                <p className="text-[13px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5">
                  Test open-palm tab controls, fist application switching, accidental-action protection, and the dynamic notch locally.
                </p>
              </div>
              <span className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] font-mono">
                Hotkey: Ctrl + Alt + G
              </span>
            </div>

            <GesturePlayground
              settings={settings}
              machineContext={machineContext}
              cameraAvailable={cameraAvailable}
              lastRejectedReason={lastRejectedReason}
              lastAcceptedLabel={lastAcceptedLabel}
              lastShortcut={lastShortcut}
              lastRuleSource={lastRuleSource}
              practiceMode={practiceMode}
              onTogglePracticeMode={() => setPracticeMode((v) => !v)}
              onFeedFrame={handleFeedFrame}
              onSetCameraAvailable={handleSetCameraAvailable}
              onChangeSimulatedApp={(processName) =>
                setSettings((prev) => ({
                  ...prev,
                  general: { ...prev.general, simulatedAppProcess: processName },
                }))
              }
              onChangeProfile={(profileId) =>
                setSettings((prev) => ({
                  ...prev,
                  general: { ...prev.general, activeProfileId: profileId },
                }))
              }
              onTogglePause={togglePause}
              onResetEngine={() => {
                const nextCtx = createInitialContext(false);
                machineContextRef.current = nextCtx;
                setMachineContext(nextCtx);
                setLastRejectedReason(null);
              }}
              onUpdateSettings={setSettings}
              activeTabIndex={activeTabIndex}
              recentTabsOpen={recentTabsOpen}
              activeAppIndex={activeAppIndex}
              recentActivity={recentActivity}
            />
          </div>
        )}

        {section === 'settings' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-[24px] font-semibold text-[#111318] dark:text-[#F3F4F6] tracking-tight">
                Settings
              </h1>
              <p className="text-[13px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5">
                All preferences persist locally. Changes apply immediately in the playground and dynamic notch.
              </p>
            </div>
            <SettingsView
              settings={settings}
              activeTab={settingsTab}
              onChangeTab={setSettingsTab}
              onUpdateSettings={setSettings}
              onResetAll={handleResetAll}
              onTestNotch={(label) => showNotch(label, true)}
            />
          </div>
        )}

        {section === 'setup' && (
          <SetupWizard
            settings={settings}
            onUpdateSettings={setSettings}
            onComplete={() => navigateSection('playground')}
          />
        )}

        {section === 'desktop' && <DesktopBuildView />}
      </main>

      <footer className="fixed bottom-0 inset-x-0 z-30 h-11 bg-white dark:bg-[#15181F] border-t border-[#D8DCE3] dark:border-[#282E3B] px-4 sm:px-6 flex items-center justify-between gap-4 text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
        <span className="truncate">
          Local-only processing · No webcam footage saved or uploaded
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-8 px-2.5 rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-[#F5F6F8] dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press whitespace-nowrap"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
            {isDark ? 'Light mode' : 'Dark mode'}
          </button>

          <button
            type="button"
            onClick={() => setTrayOpen((v) => !v)}
            aria-expanded={trayOpen}
            className={`h-8 px-3 rounded-[4px] border flex items-center gap-2 hf-press whitespace-nowrap ${
              trayOpen
                ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA] font-medium'
                : 'bg-[#F5F6F8] dark:bg-[#1D222B] border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#262D38]'
            }`}
          >
            <Hand className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            System tray ({isPaused ? 'Paused' : 'Active'})
          </button>
        </div>
      </footer>

      <TrayMenuPopover
        open={trayOpen}
        onClose={() => setTrayOpen(false)}
        paused={isPaused}
        startWithWindows={settings.general.startWithWindows}
        profiles={settings.profiles}
        activeProfileId={settings.general.activeProfileId}
        onTogglePause={togglePause}
        onSelectProfile={(id) => {
          setSettings((prev) => ({
            ...prev,
            general: { ...prev.general, activeProfileId: id },
          }));
          showNotch('Ready', true);
        }}
        onToggleStartup={() =>
          setSettings((prev) => ({
            ...prev,
            general: { ...prev.general, startWithWindows: !prev.general.startWithWindows },
          }))
        }
        onNavigate={navigateSection}
        onResetState={handleResetAll}
      />

      <OfflineIndicator />
    </div>
  );
}
