import { AlertCircle, Check, Keyboard, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTION_LABELS, GESTURE_LABELS } from '../data/defaults';
import {
  findMappingConflicts,
  formatRecordedShortcut,
  isValidCustomShortcut,
  splitShortcutKeys,
} from '../engine/shortcutRecorder';
import type { ActionId, GestureId, HandFlowSettings, Profile } from '../types/handflow';

export interface SaveCustomMappingPayload {
  gestureId: GestureId;
  actionId: Exclude<ActionId, 'none'>;
  label: string;
  shortcut: string;
  enableGesture: boolean;
}

interface ShortcutRecorderModalProps {
  open: boolean;
  settings: HandFlowSettings;
  activeProfile: Profile;
  initialGestureId?: GestureId;
  initialActionId?: Exclude<ActionId, 'none'>;
  onClose: () => void;
  onSave: (payload: SaveCustomMappingPayload) => void;
}

const ALL_GESTURES: GestureId[] = [
  'two_fingers',
  'thumb_up',
  'palm_swipe_down',
  'palm_swipe_right',
  'palm_swipe_left',
  'palm_swipe_up',
  'fist_swipe_right',
  'fist_swipe_left',
];

const ALL_ACTIONS: Array<Exclude<ActionId, 'none'>> = [
  'custom_1',
  'custom_2',
  'custom_3',
  'next_tab',
  'prev_tab',
  'recent_tabs',
  'next_app',
  'prev_app',
  'toggle_pause',
];

export function ShortcutRecorderModal({
  open,
  settings,
  activeProfile,
  initialGestureId = 'two_fingers',
  initialActionId,
  onClose,
  onSave,
}: ShortcutRecorderModalProps) {
  const [gestureId, setGestureId] = useState<GestureId>(initialGestureId);
  const [actionId, setActionId] = useState<Exclude<ActionId, 'none'>>('custom_1');
  const [label, setLabel] = useState('');
  const [recordedCombo, setRecordedCombo] = useState('');
  const [pendingKeys, setPendingKeys] = useState<string[]>([]);
  const [isRecording, setIsRecording] = useState(true);
  const [enableGesture, setEnableGesture] = useState(true);
  const [captureHint, setCaptureHint] = useState('Press a modifier + key combination (for example Ctrl + Shift + K). Press Esc to cancel.');

  const captureBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const binding = activeProfile.bindings[initialGestureId];
    const resolvedAction =
      initialActionId ||
      (binding && binding.action !== 'none' ? binding.action : 'custom_1');
    setGestureId(initialGestureId);
    setActionId(resolvedAction);
    setLabel(binding?.label || ACTION_LABELS[resolvedAction] || '');
    setRecordedCombo(settings.shortcuts[resolvedAction] || binding?.shortcut || '');
    setPendingKeys([]);
    setIsRecording(true);
    setEnableGesture(true);
    setCaptureHint('Press any key combination now. Press Esc to stop recording or close.');
    window.setTimeout(() => {
      captureBoxRef.current?.focus();
    }, 30);
  }, [activeProfile.bindings, initialActionId, initialGestureId, open, settings.shortcuts]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTypingInTextField =
        target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');

      if (!isRecording) {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (isTypingInTextField) return;

      event.preventDefault();
      event.stopPropagation();

      const parsed = formatRecordedShortcut({
        key: event.key,
        code: event.code,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
      });

      if (parsed.isCancel) {
        if (recordedCombo) {
          setIsRecording(false);
          setPendingKeys([]);
          setCaptureHint('Recording paused. Click Record again to capture a new combo.');
        } else {
          onClose();
        }
        return;
      }

      if (parsed.isModifierOnly) {
        setPendingKeys(parsed.keys);
        setCaptureHint('Keep holding modifiers and press a main key (letter, number, arrow, or function key).');
        return;
      }

      setRecordedCombo(parsed.combo);
      setPendingKeys([]);
      setIsRecording(false);
      setCaptureHint('Shortcut captured. Click Re-record to change it, or Save mapping to apply.');
    };

    const handleKeyUp = () => {
      if (isRecording) {
        setPendingKeys([]);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [isRecording, onClose, open, recordedCombo]);

  const conflicts = useMemo(() => {
    if (!open || !isValidCustomShortcut(recordedCombo)) return [];
    return findMappingConflicts(
      settings,
      recordedCombo,
      gestureId,
      actionId,
      activeProfile.id,
    );
  }, [actionId, activeProfile.id, gestureId, open, recordedCombo, settings]);

  if (!open) return null;

  const canSave = isValidCustomShortcut(recordedCombo) && label.trim().length > 0;
  const displayedKeys =
    isRecording && pendingKeys.length > 0
      ? pendingKeys
      : splitShortcutKeys(recordedCombo);

  const handleGestureChange = (nextGesture: GestureId) => {
    setGestureId(nextGesture);
    const binding = activeProfile.bindings[nextGesture];
    if (binding) {
      if (binding.action !== 'none') {
        setActionId(binding.action);
      }
      setLabel(binding.label || ACTION_LABELS[binding.action] || '');
      if (!recordedCombo) {
        setRecordedCombo(binding.shortcut || '');
      }
    }
  };

  const handleSubmit = () => {
    if (!canSave) return;
    onSave({
      gestureId,
      actionId,
      label: label.trim(),
      shortcut: recordedCombo.trim(),
      enableGesture,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-recorder-title"
      data-shortcut-recorder-open="true"
      data-testid="shortcut-recorder-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#15181F] border border-[#D8DCE3] dark:border-[#282E3B] rounded-[4px] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#D8DCE3] dark:border-[#282E3B] flex items-start justify-between gap-4">
          <div>
            <h2 id="shortcut-recorder-title" className="text-[17px] font-semibold text-[#111318] dark:text-[#F3F4F6] flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA]" aria-hidden="true" />
              Record custom shortcut
            </h2>
            <p className="text-[12px] text-[#4E5663] dark:text-[#A6AFBF] mt-0.5">
              Map a keyboard combination to a gesture in <strong>{activeProfile.name}</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcut recorder"
            className="h-8 w-8 rounded-[4px] border border-transparent hover:border-[#B8C0CC] dark:hover:border-[#394254] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6] flex items-center justify-center hf-press"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rec-gesture" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                Gesture trigger
              </label>
              <select
                id="rec-gesture"
                value={gestureId}
                onChange={(e) => handleGestureChange(e.target.value as GestureId)}
                className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]"
              >
                {ALL_GESTURES.map((gid) => (
                  <option key={gid} value={gid}>
                    {GESTURE_LABELS[gid]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rec-action" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
                Action slot
              </label>
              <select
                id="rec-action"
                value={actionId}
                onChange={(e) => setActionId(e.target.value as Exclude<ActionId, 'none'>)}
                className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]"
              >
                {ALL_ACTIONS.map((aid) => (
                  <option key={aid} value={aid}>
                    {ACTION_LABELS[aid]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="rec-label" className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
              Action label
            </label>
            <input
              id="rec-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Reopen closed tab"
              className="w-full h-9 px-2.5 text-[13px] bg-white dark:bg-[#0D0F13] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px] focus:outline-none focus:border-[#1849C6] dark:focus:border-[#3B82F6]"
            />
          </div>

          {/* Live capture zone */}
          <div>
            <span className="block text-[12px] font-medium text-[#4E5663] dark:text-[#A6AFBF] mb-1">
              Keyboard shortcut
            </span>
            <div
              ref={captureBoxRef}
              tabIndex={0}
              data-testid="shortcut-capture-box"
              onClick={() => {
                setIsRecording(true);
                setPendingKeys([]);
                setCaptureHint('Listening for key combination... Press Esc to stop.');
              }}
              className={`min-h-[84px] rounded-[4px] border-2 px-4 py-3 flex flex-col items-center justify-center gap-2 cursor-pointer focus:outline-none ${
                isRecording
                  ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6]'
                  : 'bg-[#F5F6F8] dark:bg-[#0D0F13] border-[#B8C0CC] dark:border-[#394254]'
              }`}
            >
              {displayedKeys.length > 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-1.5" data-testid="recorded-shortcut-keys">
                  {displayedKeys.map((part, idx) => (
                    <span key={`${part}-${idx}`} className="flex items-center gap-1.5">
                      <kbd className="px-2.5 py-1 text-[13px] font-mono font-semibold bg-white dark:bg-[#15181F] border border-[#B8C0CC] dark:border-[#394254] text-[#111318] dark:text-[#F3F4F6] rounded-[4px]">
                        {part}
                      </kbd>
                      {idx < displayedKeys.length - 1 && (
                        <span className="text-[12px] text-[#667080] dark:text-[#828CA0]">+</span>
                      )}
                    </span>
                  ))}
                  {isRecording && pendingKeys.length > 0 && (
                    <span className="text-[12px] text-[#1849C6] dark:text-[#60A5FA] ml-1">…</span>
                  )}
                </div>
              ) : (
                <span className="text-[13px] font-medium text-[#1849C6] dark:text-[#60A5FA]">
                  {isRecording ? 'Listening — press keys now' : 'Click here to record shortcut'}
                </span>
              )}
              <span className="text-[11px] text-[#4E5663] dark:text-[#A6AFBF] text-center">
                {captureHint}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsRecording(true);
                  setRecordedCombo('');
                  setPendingKeys([]);
                  setCaptureHint('Listening for key combination... Press Esc to stop.');
                  captureBoxRef.current?.focus();
                }}
                className="h-8 px-3 text-[12px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#1D222B] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#F5F6F8] dark:hover:bg-[#262D38] flex items-center gap-1.5 hf-press"
              >
                <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
                {recordedCombo ? 'Re-record' : 'Start recording'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecordedCombo('');
                  setPendingKeys([]);
                  setIsRecording(true);
                  setCaptureHint('Cleared. Press any modifier + key combination.');
                  captureBoxRef.current?.focus();
                }}
                disabled={!recordedCombo && pendingKeys.length === 0}
                className="h-8 px-3 text-[12px] font-medium rounded-[4px] border border-[#D8DCE3] dark:border-[#282E3B] bg-[#F5F6F8] dark:bg-[#0D0F13] text-[#4E5663] dark:text-[#A6AFBF] hover:text-[#111318] dark:hover:text-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 hf-press"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>

          {conflicts.length > 0 && (
            <div
              role="alert"
              data-testid="modal-conflict-warning"
              className="bg-[#FCEBEB] dark:bg-[#2C1416] border border-[#E5A3A3] dark:border-[#991B1B] rounded-[4px] p-3 text-[12px] text-[#7F1D1D] dark:text-[#FCA5A5] space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Shortcut conflict detected
              </div>
              {conflicts.map((msg) => (
                <p key={msg}>{msg}</p>
              ))}
            </div>
          )}

          <button
            type="button"
            aria-pressed={enableGesture}
            onClick={() => setEnableGesture((v) => !v)}
            className={`w-full p-3 rounded-[4px] border text-left flex items-center justify-between gap-3 hf-press ${
              enableGesture
                ? 'bg-[#EDF2FE] dark:bg-[#152238] border-[#1849C6] dark:border-[#3B82F6] text-[#111318] dark:text-[#F3F4F6]'
                : 'bg-white dark:bg-[#0D0F13] border-[#D8DCE3] dark:border-[#282E3B] text-[#4E5663] dark:text-[#A6AFBF]'
            }`}
          >
            <div>
              <p className="text-[13px] font-medium">Enable this gesture on save</p>
              <p className="text-[11px] text-[#4E5663] dark:text-[#A6AFBF]">
                Activates {GESTURE_LABELS[gestureId]} in {activeProfile.name} immediately.
              </p>
            </div>
            {enableGesture && <Check className="w-4 h-4 text-[#1849C6] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />}
          </button>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#D8DCE3] dark:border-[#282E3B] bg-[#F5F6F8] dark:bg-[#1D222B] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 text-[13px] font-medium rounded-[4px] border border-[#B8C0CC] dark:border-[#394254] bg-white dark:bg-[#0D0F13] text-[#111318] dark:text-[#F3F4F6] hover:bg-[#EBEEF2] dark:hover:bg-[#262D38] hf-press"
          >
            Cancel
          </button>

          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSave}
              data-testid="save-custom-shortcut-btn"
              className="h-9 px-4 text-[13px] font-medium rounded-[4px] bg-[#1849C6] dark:bg-[#3B82F6] text-white hover:bg-[#133B9F] dark:hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5 hf-press"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Save mapping
            </button>
            {!canSave && (
              <span className="text-[11px] text-[#667080] dark:text-[#828CA0]">
                {!label.trim() ? 'Enter an action label to save.' : 'Record a complete key shortcut to save.'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
