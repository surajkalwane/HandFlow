import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  Hand,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ACTION_LABELS, GESTURE_LABELS, SIMULATED_APPS } from '../data/defaults';
import { useWebcamGestureTracker } from '../hooks/useWebcamGestureTracker';
import { getActiveAppRule, getActiveProfile } from '../engine/gestureStateMachine';
import type {
  ActionId,
  ActivityEntry,
  HandFlowSettings,
  HandFrameInput,
  HandPose,
  MachineContext,
} from '../types/handflow';

interface GesturePlaygroundProps {
  settings: HandFlowSettings;
  machineContext: MachineContext;
  cameraAvailable: boolean;
  lastRejectedReason: string | null;
  lastAcceptedLabel: string | null;
  lastShortcut: string | null;
  lastRuleSource: string;
  practiceMode: boolean;
  onTogglePracticeMode: () => void;
  onFeedFrame: (frame: HandFrameInput) => void;
  onSetCameraAvailable: (available: boolean, error?: string) => void;
  onChangeSimulatedApp: (processName: string) => void;
  onChangeProfile: (profileId: string) => void;
  onTogglePause: () => void;
  onResetEngine: () => void;
  onUpdateSettings: (updater: (prev: HandFlowSettings) => HandFlowSettings) => void;
  activeTabIndex: number;
  recentTabsOpen: boolean;
  activeAppIndex: number;
  recentActivity: ActivityEntry[];
}

interface SwipeTrail {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

const DEMO_TABS = [
  'HandFlow Spec',
  'MediaPipe Tasks Docs',
  'PySide6 Reference',
  'GitHub Repository',
];

const DEMO_APPS = ['Google Chrome', 'Microsoft Edge', 'Visual Studio Code', 'File Explorer'];

function HandSkeleton({
  x,
  y,
  pose,
  stateColor,
}: {
  x: number;
  y: number;
  pose: HandPose;
  stateColor: string;
}) {
  const cx = x * 160;
  const cy = y * 90;
  const spread = pose === 'Open_Palm' ? 1 : pose === 'Closed_Fist' ? 0.36 : 0.65;
  const fingerLen = pose === 'Closed_Fist' ? 4.5 : pose === 'Partial' ? 10.5 : 18;

  const tips =
    pose === 'Victory'
      ? [
          [cx - 10, cy - 3],
          [cx - 4.2, cy - 22],
          [cx + 4.2, cy - 22],
          [cx + 7, cy - 3],
          [cx + 11, cy - 1],
        ]
      : pose === 'Thumb_Up'
        ? [
            [cx - 13, cy - 17],
            [cx - 3.5, cy - 3],
            [cx + 1, cy - 3],
            [cx + 5, cy - 3],
            [cx + 8.5, cy - 2],
          ]
        : [
            [cx - 16 * spread, cy - 3.5 * spread],
            [cx - 8 * spread, cy - fingerLen],
            [cx, cy - fingerLen - 2.5],
            [cx + 8 * spread, cy - fingerLen + 1],
            [cx + 14.5 * spread, cy - fingerLen + 5.5],
          ];

  const wrist: [number, number] = [cx, cy + 14];
  const knuckles: [number, number][] = [
    [cx - 7.5 * spread, cy + 5.5],
    [cx - 6 * spread, cy + 1],
    [cx, cy],
    [cx + 6 * spread, cy + 1],
    [cx + 10 * spread, cy + 4.5],
  ];

  return (
    <g aria-hidden="true">
      {/* Subtle state halo ring */}
      <circle cx={cx} cy={cy + 2} r="22" fill="none" stroke={stateColor} strokeWidth="0.6" opacity="0.45" strokeDasharray="3 2" />
      {tips.map((tip, idx) => (
        <g key={idx}>
          <line
            x1={wrist[0]}
            y1={wrist[1]}
            x2={knuckles[idx][0]}
            y2={knuckles[idx][1]}
            stroke={stateColor}
            strokeWidth="1.25"
          />
          <line
            x1={knuckles[idx][0]}
            y1={knuckles[idx][1]}
            x2={tip[0]}
            y2={tip[1]}
            stroke={stateColor}
            strokeWidth="1.4"
          />
          <circle cx={knuckles[idx][0]} cy={knuckles[idx][1]} r="1.9" fill="#FFFFFF" stroke="#111318" strokeWidth="0.7" />
          <circle cx={tip[0]} cy={tip[1]} r="2.2" fill="#FFFFFF" stroke={stateColor} strokeWidth="0.85" />
        </g>
      ))}
      <circle cx={wrist[0]} cy={wrist[1]} r="2.6" fill={stateColor} stroke="#FFFFFF" strokeWidth="0.8" />
    </g>
  );
}

export function GesturePlayground({
  settings,
  machineContext,
  cameraAvailable,
  lastRejectedReason,
  lastAcceptedLabel,
  lastShortcut,
  lastRuleSource,
  practiceMode,
  onTogglePracticeMode,
  onFeedFrame,
  onSetCameraAvailable,
  onChangeSimulatedApp,
  onChangeProfile,
  onTogglePause: _onTogglePause,
  onResetEngine,
  onUpdateSettings,
  activeTabIndex,
  recentTabsOpen,
  activeAppIndex,
  recentActivity,
}: GesturePlaygroundProps) {
  const [sourceMode, setSourceMode] = useState<'simulator' | 'webcam'>('simulator');
  const [simPose, setSimPose] = useState<HandPose>('Open_Palm');
  const [simConfidence, setSimConfidence] = useState(0.92);
  const [simVisibility, setSimVisibility] = useState(0.94);
  const [handPos, setHandPos] = useState({ x: 0.5, y: 0.54 });
  const [dragging, setDragging] = useState(false);
  const [swipeTrail, setSwipeTrail] = useState<SwipeTrail | null>(null);
  const [liveClockMs, setLiveClockMs] = useState(0);
  const [stageHint, setStageHint] = useState<string>('Click "Local webcam" for live hand tracking, or "Run quick demo" to test the simulator.');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const clockRef = useRef(1000);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const trailIdRef = useRef(0);

  const activeProfile = getActiveProfile(settings);
  const activeAppRule = getActiveAppRule(settings, settings.general.simulatedAppProcess);

  const isPaused = machineContext.state === 'Paused';
  const isReady = machineContext.state === 'Ready';
  const stateColor = isReady
    ? '#22C55E'
    : isPaused
      ? '#9CA3AF'
      : machineContext.state === 'Waiting for neutral pose'
        ? '#F59E0B'
        : machineContext.state === 'Camera unavailable'
          ? '#EF4444'
          : '#3B82F6';

  let holdProgress = 0;
  let holdLabel: string | null = null;
  if (sourceMode === 'webcam' && liveClockMs > 0) {
    if (
      machineContext.state === 'Hand detected' &&
      machineContext.lastPose === 'Open_Palm' &&
      machineContext.poseStartMs !== null
    ) {
      const elapsed = Math.max(0, liveClockMs - machineContext.poseStartMs);
      holdProgress = Math.min(1, elapsed / Math.max(100, settings.thresholds.openPalmHoldMs));
      holdLabel = `Hold open palm steady to arm… ${Math.round(holdProgress * 100)}%`;
    } else if (
      machineContext.state === 'Waiting for neutral pose' &&
      machineContext.lastPose === 'Open_Palm' &&
      machineContext.neutralHoldStartMs !== null
    ) {
      const elapsed = Math.max(0, liveClockMs - machineContext.neutralHoldStartMs);
      holdProgress = Math.min(1, elapsed / Math.max(100, settings.thresholds.openPalmHoldMs));
      holdLabel = `Hold open palm steady to re-arm… ${Math.round(holdProgress * 100)}%`;
    }
  }

  const handleWebcamFrame = (frame: HandFrameInput) => {
    setLiveClockMs(frame.timestampMs);
    onFeedFrame(frame);
  };

  const webcam = useWebcamGestureTracker({
    resolution: settings.camera.resolution,
    mirror: settings.camera.mirrorPreview,
    preferredHand: settings.general.preferredHand,
    paused: isPaused,
    stateColor,
    machineState: machineContext.state,
    holdProgress,
    onFrame: handleWebcamFrame,
    onCameraAvailabilityChange: onSetCameraAvailable,
  });

  const showTrail = (x1: number, y1: number, x2: number, y2: number, color = '#3B82F6') => {
    trailIdRef.current += 1;
    setSwipeTrail({ id: trailIdRef.current, x1: x1 * 160, y1: y1 * 90, x2: x2 * 160, y2: y2 * 90, color });
  };

  useEffect(() => {
    if (sourceMode !== 'webcam') return;
    if (webcam.status === 'error') {
      setStageHint('Camera unavailable — allow webcam access or close apps using it, then click Retry camera.');
    } else if (webcam.status === 'live' && !webcam.liveHand.handPresent) {
      setStageHint('Live tracking active — show an open palm steady for a moment until the ring fills and turns green (Ready).');
    } else if (webcam.status === 'live' && webcam.liveHand.handPresent) {
      if (isReady) {
        setStageHint('Armed (Ready) — swipe right for next tab, left for previous, or up for tab search.');
      } else if (machineContext.state === 'Waiting for neutral pose') {
        setStageHint('Switched! Drop your hand when you are done, or wait a moment and hold an open palm steady to switch again.');
      } else if (machineContext.state === 'Hand detected') {
        setStageHint('Hand detected — keep your open palm steady briefly until the ring turns green (Ready).');
      }
    }
  }, [isReady, machineContext.state, sourceMode, webcam.liveHand.handPresent, webcam.status]);

  const emitFrame = (overrides: Partial<HandFrameInput>, stepMs = 90) => {
    clockRef.current += stepMs;
    onFeedFrame({
      timestampMs: clockRef.current,
      handPresent: true,
      pose: simPose,
      confidence: simConfidence,
      visibility: simVisibility,
      x: handPos.x,
      y: handPos.y,
      handedness: settings.general.preferredHand === 'Left' ? 'Left' : 'Right',
      ...overrides,
    });
  };

  const runSequence = (steps: Array<{ dt: number; frame: Partial<HandFrameInput> }>) => {
    for (const step of steps) {
      clockRef.current += step.dt;
      const fx = step.frame.x ?? handPos.x;
      const fy = step.frame.y ?? handPos.y;
      const fpose = step.frame.pose ?? simPose;
      setHandPos({ x: fx, y: fy });
      setSimPose(fpose);
      onFeedFrame({
        timestampMs: clockRef.current,
        handPresent: step.frame.handPresent ?? true,
        pose: fpose,
        confidence: step.frame.confidence ?? simConfidence,
        visibility: step.frame.visibility ?? simVisibility,
        x: fx,
        y: fy,
        handedness: settings.general.preferredHand === 'Left' ? 'Left' : 'Right',
      });
    }
  };

  const handleStagePointer = (clientX: number, clientY: number) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.14, Math.min(0.86, (clientY - rect.top) / rect.height));
    if (dragStartRef.current) {
      showTrail(dragStartRef.current.x, dragStartRef.current.y, nx, ny, '#3B82F6');
    }
    setHandPos({ x: nx, y: ny });
    emitFrame({ x: nx, y: ny, pose: simPose }, 75);
  };

  const triggerArmOpenPalm = () => {
    runSequence([
      { dt: 700, frame: { pose: 'Open_Palm', x: 0.5, y: 0.54 } },
      { dt: settings.thresholds.openPalmHoldMs + 60, frame: { pose: 'Open_Palm', x: 0.51, y: 0.54 } },
    ]);
    setStageHint('Armed (Ready) — now click Palm swipe right, left, or up, or drag the hand.');
  };

  const triggerQuickDemo = () => {
    showTrail(0.5, 0.54, 0.8, 0.54, '#22C55E');
    runSequence([
      { dt: 750, frame: { pose: 'Open_Palm', x: 0.5, y: 0.54 } },
      { dt: settings.thresholds.openPalmHoldMs + 80, frame: { pose: 'Open_Palm', x: 0.5, y: 0.54 } },
      { dt: 200, frame: { pose: 'Open_Palm', x: 0.8, y: 0.54 } },
    ]);
    setStageHint('Demo completed: armed open palm, swiped right, switched tab, and locked until re-armed.');
  };

  const triggerPalmSwipe = (direction: 'right' | 'left' | 'up' | 'down') => {
    const startX = 0.5;
    const startY = 0.54;
    const endX = direction === 'right' ? 0.78 : direction === 'left' ? 0.22 : startX;
    const endY = direction === 'up' ? 0.22 : direction === 'down' ? 0.82 : startY;
    showTrail(startX, startY, endX, endY, machineContext.state === 'Ready' ? '#22C55E' : '#F59E0B');

    runSequence([
      { dt: 20, frame: { pose: 'Open_Palm', x: startX, y: startY } },
      { dt: 210, frame: { pose: 'Open_Palm', x: endX, y: endY } },
    ]);

    if (machineContext.state === 'Idle' || machineContext.state === 'Hand detected') {
      setStageHint('Open palm was not armed yet — click "Hold open palm" first, then swipe.');
    } else if (machineContext.state === 'Waiting for neutral pose') {
      setStageHint('Swipe blocked to prevent accidental repeat triggers — click "Hold open palm" to re-arm.');
    } else {
      setStageHint(`Swiped ${direction}! Watch the Dynamic Notch at the top and the active browser tab below.`);
    }
  };

  const triggerFistSwipe = (direction: 'right' | 'left') => {
    const startX = 0.5;
    const endX = direction === 'right' ? 0.76 : 0.24;
    showTrail(startX, 0.54, endX, 0.54, '#3B82F6');
    runSequence([
      { dt: 700, frame: { pose: 'Closed_Fist', x: startX, y: 0.54 } },
      { dt: 220, frame: { pose: 'Closed_Fist', x: endX, y: 0.54 } },
    ]);
    setStageHint(`Fist swiped ${direction} — switched desktop application (${direction === 'right' ? 'Alt + Tab' : 'Alt + Shift + Tab'}).`);
  };

  const triggerLowConfidenceTest = () => {
    showTrail(0.5, 0.54, 0.78, 0.54, '#EF4444');
    runSequence([
      { dt: 80, frame: { pose: 'Open_Palm', x: 0.78, y: 0.54, confidence: 0.42 } },
    ]);
    setStageHint('Low-confidence gesture safely ignored — no shortcut fired.');
  };

  const dirIcon =
    machineContext.lastSwipeDirection === 'right' ? (
      <ArrowRight className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
    ) : machineContext.lastSwipeDirection === 'left' ? (
      <ArrowLeft className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
    ) : machineContext.lastSwipeDirection === 'up' ? (
      <ArrowUp className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
    ) : machineContext.lastSwipeDirection === 'down' ? (
      <ArrowDown className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
    ) : null;

  return (
    <div className="space-y-6">
      {/* Guided status strip explaining exact current step */}
      <div className="bg-[#EDF2FE] dark:bg-[#152238] border border-[#1849C6]/40 dark:border-[#2E5490] rounded-[4px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-[13px] text-[#111318] dark:text-[#E5EDFF]">
          <span className="font-semibold">{sourceMode === 'webcam' ? 'Live webcam guide: ' : 'How to try it: '}</span>
          <span>{stageHint}</span>
        </div>
        {sourceMode === 'simulator' && (
          <button
            type="button"
            onClick={triggerQuickDemo}
            disabled={isPaused || !cameraAvailable}
            className="h-8 px-3.5 text-[12px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed hf-press whitespace-nowrap"
          >
            Run quick demo (arm + swipe right)
          </button>
        )}
      </div>

      {/* Top context strip */}
      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-52">
            <label htmlFor="pg-profile" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
              Active profile
            </label>
            <select
              id="pg-profile"
              value={settings.general.activeProfileId}
              onChange={(e) => onChangeProfile(e.target.value)}
              className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] rounded-[4px] text-[#111318] dark:text-[#F3F4F6] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]"
            >
              {settings.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-64">
            <label htmlFor="pg-app" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
              Simulated foreground app
            </label>
            <select
              id="pg-app"
              value={settings.general.simulatedAppProcess}
              onChange={(e) => onChangeSimulatedApp(e.target.value)}
              className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] rounded-[4px] text-[#111318] dark:text-[#F3F4F6] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]"
            >
              {SIMULATED_APPS.map((app) => (
                <option key={app.processName} value={app.processName}>
                  {app.name} ({app.processName})
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
              Active rule source
            </span>
            <div className="h-9 px-3 flex items-center text-[13px] font-medium text-[#111318] dark:text-[#F3F4F6] bg-[#F5F6F8] dark:bg-[#1D222B] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px]">
              {activeAppRule ? `${activeAppRule.appName} rule` : `${activeProfile.name} (fallback)`}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onTogglePracticeMode}
          aria-pressed={practiceMode}
          className={`h-9 px-3.5 text-[13px] font-medium rounded-[4px] border flex items-center gap-2 hf-press whitespace-nowrap ${
            practiceMode
              ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
              : 'bg-white dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#1D222B]'
          }`}
        >
          {practiceMode && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
          Practice mode {practiceMode ? 'on' : 'off'}
        </button>
      </div>

      {/* Main 2-column stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D8DCE3] dark:border-[#282E3B] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    webcam.stop();
                    onResetEngine();
                    setSourceMode('simulator');
                    onSetCameraAvailable(true);
                    setStageHint('Hand simulator active — click "Run quick demo" or drag the hand.');
                  }}
                  aria-pressed={sourceMode === 'simulator'}
                  className={`h-8 px-3 text-[12px] font-medium rounded-[4px] border flex items-center gap-1.5 hf-press whitespace-nowrap ${
                    sourceMode === 'simulator'
                      ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                      : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  {sourceMode === 'simulator' && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  Hand simulator
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetEngine();
                    setSourceMode('webcam');
                    setStageHint('Starting webcam and loading MediaPipe Tasks gesture recognizer...');
                    void webcam.start();
                  }}
                  aria-pressed={sourceMode === 'webcam'}
                  className={`h-8 px-3 text-[12px] font-medium rounded-[4px] border flex items-center gap-1.5 hf-press whitespace-nowrap ${
                    sourceMode === 'webcam'
                      ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA]'
                      : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  {sourceMode === 'webcam' && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  Local webcam (live tracking)
                </button>
              </div>

              <span className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] font-mono tabular-nums">
                {settings.camera.resolution} · {settings.camera.mirrorPreview ? 'Mirrored' : 'Unmirrored'}
              </span>
            </div>

            {sourceMode === 'simulator' ? (
              <div
                ref={stageRef}
                data-testid="gesture-stage"
                onPointerDown={(e) => {
                  if (!stageRef.current) return;
                  const rect = stageRef.current.getBoundingClientRect();
                  dragStartRef.current = {
                    x: Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width)),
                    y: Math.max(0.14, Math.min(0.86, (e.clientY - rect.top) / rect.height)),
                  };
                  setDragging(true);
                  handleStagePointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!dragging) return;
                  handleStagePointer(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  setDragging(false);
                  dragStartRef.current = null;
                }}
                onPointerLeave={() => {
                  setDragging(false);
                  dragStartRef.current = null;
                }}
                className="relative aspect-[16/9] bg-[#0B0D11] select-none cursor-crosshair overflow-hidden"
              >
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#202530]" aria-hidden="true" />
                <div className="absolute inset-y-0 left-1/2 w-px bg-[#202530]" aria-hidden="true" />

                <svg viewBox="0 0 160 90" className="w-full h-full">
                  {swipeTrail && (
                    <g key={swipeTrail.id} className="hf-swipe-trail">
                      <line
                        x1={swipeTrail.x1}
                        y1={swipeTrail.y1}
                        x2={swipeTrail.x2}
                        y2={swipeTrail.y2}
                        stroke={swipeTrail.color}
                        strokeWidth="2.2"
                        strokeDasharray="4 2"
                      />
                      <circle cx={swipeTrail.x2} cy={swipeTrail.y2} r="3.4" fill={swipeTrail.color} />
                    </g>
                  )}
                  {cameraAvailable && !isPaused && (
                    <HandSkeleton x={handPos.x} y={handPos.y} pose={simPose} stateColor={stateColor} />
                  )}
                </svg>

                <div className="absolute top-3 left-3 bg-[#15181F] border border-[#2E3545] rounded-[4px] px-2.5 py-1 text-[12px] text-[#E5E7EB]">
                  {isPaused
                    ? 'Paused — camera released'
                    : !cameraAvailable
                      ? 'Camera unavailable'
                      : isReady
                        ? 'Ready — swipe right, left, or up'
                        : `Drag hand to swipe · Pose: ${simPose.replace('_', ' ')}`}
                </div>

                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[12px] text-[#A6AFBF] font-mono tabular-nums pointer-events-none">
                  <span>x: {handPos.x.toFixed(2)} · y: {handPos.y.toFixed(2)}</span>
                  <span>confidence {Math.round(simConfidence * 100)}% · visibility {Math.round(simVisibility * 100)}%</span>
                </div>
              </div>
            ) : (
              <div className="relative aspect-[16/9] bg-[#0B0D11] flex items-center justify-center overflow-hidden">
                <video
                  ref={webcam.videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${settings.camera.mirrorPreview ? '-scale-x-100' : ''}`}
                />
                <canvas
                  ref={webcam.canvasRef}
                  className="absolute inset-0 w-full h-full pointer-events-none object-cover"
                  aria-hidden="true"
                />

                {webcam.status === 'live' && (
                  <>
                    <div
                      className={`absolute top-3 left-3 rounded-[4px] px-2.5 py-1 text-[12px] border ${
                        isReady
                          ? 'bg-[#0C2618]/90 border-[#22C55E] text-[#BBF7D0]'
                          : 'bg-[#0D0F13]/90 border-[#2E3545] text-[#F3F4F6]'
                      }`}
                    >
                      {webcam.liveHand.handPresent
                        ? `${webcam.liveHand.handedness || 'Hand'} · ${webcam.liveHand.pose.replace('_', ' ')} (${Math.round(
                            webcam.liveHand.confidence * 100,
                          )}%) · ${machineContext.state}`
                        : 'Live tracking active — show your open palm to the camera'}
                    </div>
                    {holdLabel && (
                      <div className="absolute top-12 left-3 right-3 max-w-xs bg-[#0D0F13]/90 border border-[#2E3545] rounded-[4px] px-2.5 py-1.5 space-y-1 pointer-events-none">
                        <span className="block text-[11px] text-[#E5EDFF]">{holdLabel}</span>
                        <div className="w-full h-1.5 bg-[#282E3B] rounded-[2px] overflow-hidden">
                          <div
                            className="h-full bg-[#22C55E] transition-all duration-75"
                            style={{ width: `${Math.round(holdProgress * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[12px] text-[#D1D5DB] font-mono tabular-nums pointer-events-none bg-[#0D0F13]/75 px-2.5 py-1 rounded-[4px]">
                      <span>
                        x: {webcam.liveHand.x.toFixed(2)} · y: {webcam.liveHand.y.toFixed(2)}
                      </span>
                      <span>
                        confidence {Math.round(webcam.liveHand.confidence * 100)}% · visibility {Math.round(webcam.liveHand.visibility * 100)}%
                      </span>
                    </div>
                  </>
                )}

                {(webcam.status === 'loading_camera' || webcam.status === 'loading_model') && (
                  <div className="absolute inset-0 bg-[#0B0D11]/90 flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <div className="w-44 h-1 bg-[#282E3B] overflow-hidden rounded-[2px]">
                      <div className="w-16 h-full bg-[#3B82F6] hf-loading-bar" />
                    </div>
                    <p className="text-[13px] text-[#E5E7EB]">
                      {webcam.status === 'loading_camera'
                        ? 'Requesting local webcam stream...'
                        : 'Loading MediaPipe Tasks Gesture Recognizer (runs locally in browser)...'}
                    </p>
                  </div>
                )}

                {webcam.status === 'error' && (
                  <div className="absolute inset-0 bg-[#0B0D11] flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <CameraOff className="w-6 h-6 text-[#FCA5A5]" aria-hidden="true" />
                    <p className="text-[13px] text-white max-w-md">{webcam.error}</p>
                    <button
                      type="button"
                      onClick={() => void webcam.start()}
                      className="h-9 px-4 bg-[#3B82F6] text-white rounded-[4px] text-[13px] font-medium flex items-center gap-2 hf-press"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Retry camera
                    </button>
                  </div>
                )}

                {webcam.status === 'off' && (
                  <div className="absolute inset-0 bg-[#0B0D11] flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <Camera className="w-6 h-6 text-[#9CA3AF]" aria-hidden="true" />
                    <p className="text-[13px] text-[#E5E7EB]">
                      {isPaused ? 'Webcam released cleanly while paused.' : 'Camera stopped.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (isPaused) {
                          onResetEngine();
                        }
                        void webcam.start();
                      }}
                      className="h-9 px-4 bg-[#3B82F6] text-white rounded-[4px] text-[13px] font-medium hf-press"
                    >
                      Start live webcam tracking
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Controls matched to active input source */}
            {sourceMode === 'simulator' ? (
              <div className="p-4 border-t border-[#D8DCE3] dark:border-[#282E3B] grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#F5F6F8] dark:bg-[#1D222B]">
                <div>
                  <label htmlFor="sim-pose" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                    Simulated hand pose
                  </label>
                  <select
                    id="sim-pose"
                    value={simPose}
                    onChange={(e) => setSimPose(e.target.value as HandPose)}
                    className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]"
                  >
                    <option value="Open_Palm">Open palm</option>
                    <option value="Closed_Fist">Closed fist</option>
                    <option value="Victory">Two fingers</option>
                    <option value="Thumb_Up">Thumb up</option>
                    <option value="Partial">Partially closed (rejected)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sim-conf" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Simulated confidence ({Math.round(simConfidence * 100)}%)
                  </label>
                  <input
                    id="sim-conf"
                    type="range"
                    min={0.3}
                    max={0.99}
                    step={0.01}
                    value={simConfidence}
                    onChange={(e) => setSimConfidence(Number(e.target.value))}
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
                <div>
                  <label htmlFor="sim-vis" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Landmark visibility ({Math.round(simVisibility * 100)}%)
                  </label>
                  <input
                    id="sim-vis"
                    type="range"
                    min={0.3}
                    max={0.99}
                    step={0.01}
                    value={simVisibility}
                    onChange={(e) => setSimVisibility(Number(e.target.value))}
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
              </div>
            ) : (
              <div className="p-4 border-t border-[#D8DCE3] dark:border-[#282E3B] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-[#F5F6F8] dark:bg-[#1D222B]">
                <div>
                  <label htmlFor="live-min-conf" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Min confidence ({Math.round(settings.thresholds.minConfidence * 100)}%)
                  </label>
                  <input
                    id="live-min-conf"
                    type="range"
                    min={0.4}
                    max={0.9}
                    step={0.01}
                    value={settings.thresholds.minConfidence}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        thresholds: { ...prev.thresholds, minConfidence: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
                <div>
                  <label htmlFor="live-swipe-dist" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Swipe distance ({Math.round(activeProfile.minSwipeDistance * 100)}%)
                  </label>
                  <input
                    id="live-swipe-dist"
                    type="range"
                    min={0.08}
                    max={0.3}
                    step={0.01}
                    value={activeProfile.minSwipeDistance}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        profiles: prev.profiles.map((p) =>
                          p.id === activeProfile.id ? { ...p, minSwipeDistance: Number(e.target.value) } : p,
                        ),
                      }))
                    }
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
                <div>
                  <label htmlFor="live-hold-ms" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Hold to arm ({settings.thresholds.openPalmHoldMs} ms)
                  </label>
                  <input
                    id="live-hold-ms"
                    type="range"
                    min={150}
                    max={900}
                    step={50}
                    value={settings.thresholds.openPalmHoldMs}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        thresholds: { ...prev.thresholds, openPalmHoldMs: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
                <div>
                  <label htmlFor="live-cooldown-ms" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1 tabular-nums">
                    Pause after switch ({(activeProfile.cooldownMs / 1000).toFixed(1)}s)
                  </label>
                  <input
                    id="live-cooldown-ms"
                    type="range"
                    min={400}
                    max={2500}
                    step={100}
                    value={activeProfile.cooldownMs}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        profiles: prev.profiles.map((p) =>
                          p.id === activeProfile.id ? { ...p, cooldownMs: Number(e.target.value) } : p,
                        ),
                      }))
                    }
                    className="w-full accent-[#1849C6] dark:accent-[#3B82F6] h-9"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right column */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">Recognition state</p>
                <p className="text-[20px] font-semibold text-[#111318] dark:text-[#F3F4F6] mt-0.5" data-testid="recognition-state">
                  {machineContext.state}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">Last direction</p>
                <div className="flex items-center justify-end gap-1.5 mt-1 text-[13px] font-medium text-[#111318] dark:text-[#F3F4F6]">
                  {dirIcon}
                  <span>{machineContext.lastSwipeDirection || 'None'}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#D8DCE3] dark:border-[#282E3B] pt-3 text-[12px]">
              <div>
                <span className="text-[#4E5663] dark:text-[#A6AFBF] block">Last accepted action</span>
                <span className="font-medium text-[#111318] dark:text-[#F3F4F6]" data-testid="last-accepted-action">
                  {lastAcceptedLabel || 'None yet'}
                </span>
              </div>
              <div>
                <span className="text-[#4E5663] dark:text-[#A6AFBF] block">Mapped shortcut</span>
                <span className="font-mono text-[#111318] dark:text-[#F3F4F6]">{lastShortcut || '—'}</span>
              </div>
              <div className="col-span-2">
                <span className="text-[#4E5663] dark:text-[#A6AFBF] block">Applied rule source</span>
                <span className="font-medium text-[#111318] dark:text-[#F3F4F6]">{lastRuleSource}</span>
              </div>
            </div>

            {lastRejectedReason && (
              <div
                className="bg-[#FEF3E2] dark:bg-[#2A1F10] border border-[#D9B675] dark:border-[#8C6223] rounded-[4px] p-3 flex items-start justify-between gap-2.5 text-[12px] text-[#78350F] dark:text-[#FCD34D]"
                role="status"
                data-testid="rejection-banner"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      {machineContext.state === 'Camera unavailable' ? 'Camera unavailable' : 'Gesture rejected'}
                    </p>
                    <p className="mt-0.5">{lastRejectedReason}</p>
                  </div>
                </div>
                {machineContext.state === 'Waiting for neutral pose' && (
                  <button
                    type="button"
                    onClick={triggerArmOpenPalm}
                    className="h-7 px-2.5 text-[11px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white whitespace-nowrap shrink-0 hf-press"
                  >
                    Re-arm
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Live simulated target workspace (visible right beside the camera) */}
          <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
                Target preview
              </h2>
              <span className="text-[11px] text-[#4E5663] dark:text-[#A6AFBF]">
                {practiceMode ? 'Practice mode on' : 'In-page preview'}
              </span>
            </div>
            <p className="text-[11.5px] leading-snug text-[#667080] dark:text-[#9CA3AF]">
              Browsers block websites from pressing real Ctrl+Tab or Alt+Tab keys. This preview shows what your gestures trigger; use the local Python app in <strong>Desktop build</strong> for real Windows control.
            </p>

            <div className="border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
              <div className="bg-[#EBEEF2] dark:bg-[#0D0F13] px-1.5 pt-1.5 flex items-center gap-1 overflow-x-auto">
                {DEMO_TABS.map((tab, idx) => {
                  const active = idx === activeTabIndex;
                  return (
                    <div
                      key={tab}
                      className={`px-2 py-1 text-[11px] rounded-t-[4px] whitespace-nowrap flex items-center gap-1 ${
                        active
                          ? 'bg-white dark:bg-[#15181F] border border-b-0 border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6] font-medium'
                          : 'text-[#4E5663] dark:text-[#828CA0]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />}
                      {tab}
                    </div>
                  );
                })}
              </div>
              <div className="px-2.5 py-2 bg-white dark:bg-[#15181F] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[#4E5663] dark:text-[#A6AFBF]">
                  Active tab: <strong className="text-[#111318] dark:text-[#F3F4F6]">{DEMO_TABS[activeTabIndex]}</strong>
                </span>
                {recentTabsOpen ? (
                  <span className="text-[#1849C6] dark:text-[#60A5FA] font-medium">
                    Tab search open ({settings.shortcuts.recent_tabs})
                  </span>
                ) : (
                  <span className="text-[#667080] dark:text-[#828CA0]">Swipe up for tab search</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {DEMO_APPS.map((app, idx) => {
                const selected = idx === activeAppIndex;
                return (
                  <div
                    key={app}
                    className={`px-2.5 py-1.5 text-[11.5px] rounded-[4px] border flex items-center justify-between gap-1 ${
                      selected
                        ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#1849C6] dark:text-[#60A5FA] font-medium'
                        : 'bg-[#F5F6F8] dark:bg-[#1D222B] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
                    }`}
                  >
                    <span className="truncate">{app}</span>
                    {selected && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step-by-step deterministic gesture triggers */}
          <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4 space-y-3">
            <h2 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
              Test gestures
            </h2>
            <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
              Step 1: Hold open palm to arm. Step 2: Swipe right, left, or up. Or test fist switches and low-confidence rejection.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={triggerArmOpenPalm}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#1849C6] dark:border-[#3B82F6] bg-[#EDF2FE] dark:bg-[#152238] text-[#1849C6] dark:text-[#60A5FA] hover:bg-[#DCE7FD] dark:hover:bg-[#1D3050] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 hf-press"
              >
                <Hand className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Hold open palm
              </button>
              <button
                type="button"
                onClick={() => triggerPalmSwipe('right')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 hf-press"
              >
                Palm swipe right
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => triggerPalmSwipe('left')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 hf-press"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Palm swipe left
              </button>
              <button
                type="button"
                onClick={() => triggerPalmSwipe('up')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 hf-press"
              >
                <ArrowUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Palm swipe up
              </button>
              <button
                type="button"
                onClick={() => triggerPalmSwipe('down')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 hf-press"
              >
                <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Palm swipe down
              </button>
              <button
                type="button"
                onClick={() => triggerFistSwipe('right')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed hf-press"
              >
                Fist swipe right (Alt+Tab)
              </button>
              <button
                type="button"
                onClick={() => triggerFistSwipe('left')}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] disabled:opacity-45 disabled:cursor-not-allowed hf-press"
              >
                Fist swipe left (Rev)
              </button>
              <button
                type="button"
                onClick={triggerLowConfidenceTest}
                disabled={isPaused || !cameraAvailable}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#D8DCE3] dark:border-[#282E3B] bg-[#F5F6F8] dark:bg-[#0D0F13] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6] disabled:opacity-45 disabled:cursor-not-allowed hf-press"
              >
                Test low confidence
              </button>
              <button
                type="button"
                onClick={() => onSetCameraAvailable(!cameraAvailable)}
                className="h-9 px-3 text-[12px] font-medium rounded-[4px] border border-[#D8DCE3] dark:border-[#282E3B] bg-[#F5F6F8] dark:bg-[#0D0F13] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6] hf-press"
              >
                {cameraAvailable ? 'Simulate camera loss' : 'Restore camera'}
              </button>
            </div>
            {(isPaused || !cameraAvailable) && (
              <p className="text-[12px] text-[#667080] dark:text-[#828CA0]">
                {!cameraAvailable
                  ? 'Swipe controls are disabled because the camera is unavailable. Restore camera to resume testing.'
                  : 'Swipe controls are disabled while paused. Press Ctrl + Alt + G or click Resume to re-enable.'}
              </p>
            )}
          </div>

          {/* Recent gesture event list */}
          <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] p-4">
            <h2 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6] mb-2">
              Recent events
            </h2>
            {recentActivity.length === 0 ? (
              <p className="text-[12px] text-[#667080] dark:text-[#828CA0]">
                Click &quot;Run quick demo&quot; or hold an open palm to see recognition outcomes here.
              </p>
            ) : (
              <ul className="divide-y divide-[#EBEEF2] dark:divide-[#242934]">
                {recentActivity.slice(0, 6).map((item) => (
                  <li key={item.id} className="py-2 flex items-start justify-between gap-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="font-medium text-[#111318] dark:text-[#F3F4F6] truncate">
                        {item.gesture}
                      </p>
                      <p className="text-[#4E5663] dark:text-[#A6AFBF]">{item.detail}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[#667080] dark:text-[#828CA0] shrink-0 tabular-nums">
                      {item.timestamp}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Compact reference of active profile bindings */}
      <div className="bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#D8DCE3] dark:border-[#282E3B] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-[#111318] dark:text-[#F3F4F6]">
            Active gesture bindings ({activeAppRule ? activeAppRule.appName : activeProfile.name})
          </h2>
          <span className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] tabular-nums">
            Cooldown {activeProfile.cooldownMs} ms · Min confidence {Math.round(settings.thresholds.minConfidence * 100)}%
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F5F6F8] dark:bg-[#1D222B] border-b border-[#D8DCE3] dark:border-[#282E3B] text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
                <th className="py-2 px-4 font-medium">Gesture</th>
                <th className="py-2 px-4 font-medium">Action</th>
                <th className="py-2 px-4 font-medium">Shortcut</th>
                <th className="py-2 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBEEF2] dark:divide-[#242934]">
              {(Object.entries(activeProfile.bindings) as Array<[keyof typeof activeProfile.bindings, (typeof activeProfile.bindings)[keyof typeof activeProfile.bindings]]>).map(
                ([gestureId, binding]) => {
                  const override = activeAppRule?.overrides[gestureId];
                  const enabled = override ? override.enabled : binding.enabled;
                  const actionId: ActionId = override ? override.action : binding.action;
                  const shortcut = override ? override.shortcut : binding.shortcut;
                  return (
                    <tr key={gestureId} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1C212A]">
                      <td className="py-2 px-4 text-[#111318] dark:text-[#F3F4F6]">{GESTURE_LABELS[gestureId]}</td>
                      <td className="py-2 px-4 text-[#4E5663] dark:text-[#A6AFBF]">{ACTION_LABELS[actionId]}</td>
                      <td className="py-2 px-4 font-mono text-[12px] text-[#111318] dark:text-[#F3F4F6]">{shortcut || '—'}</td>
                      <td className="py-2 px-4 text-[12px] text-[#4E5663] dark:text-[#A6AFBF]">
                        {enabled ? (override ? 'Enabled (app rule)' : 'Enabled') : 'Disabled'}
                      </td>
                    </tr>
                  );
                },
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
