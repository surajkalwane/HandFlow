import { ACTION_LABELS, GESTURE_LABELS } from '../data/defaults';
import type { ActionId, GestureId, HandFlowSettings } from '../types/handflow';

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export interface RecordedShortcutResult {
  combo: string;
  keys: string[];
  isModifierOnly: boolean;
  hasMainKey: boolean;
  isCancel: boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS']);

function normalizeMainKey(key: string, code?: string): string {
  if (code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (code === 'Space') return 'Space';
  }
  switch (key) {
    case ' ':
      return 'Space';
    case 'ArrowUp':
      return 'Up';
    case 'ArrowDown':
      return 'Down';
    case 'ArrowLeft':
      return 'Left';
    case 'ArrowRight':
      return 'Right';
    case 'Escape':
      return 'Esc';
    case 'Control':
    case 'Shift':
    case 'Alt':
    case 'Meta':
    case 'OS':
      return '';
    default:
      if (key.length === 1) return key.toUpperCase();
      return key;
  }
}

export function formatRecordedShortcut(event: KeyEventLike): RecordedShortcutResult {
  const hasAnyModifier = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey;
  if (event.key === 'Escape' && !hasAnyModifier) {
    return {
      combo: '',
      keys: [],
      isModifierOnly: false,
      hasMainKey: false,
      isCancel: true,
    };
  }

  const keys: string[] = [];
  if (event.ctrlKey) keys.push('Ctrl');
  if (event.altKey) keys.push('Alt');
  if (event.shiftKey) keys.push('Shift');
  if (event.metaKey) keys.push('Win');

  const isMod = MODIFIER_KEYS.has(event.key);
  const mainKey = isMod ? '' : normalizeMainKey(event.key, event.code);
  if (mainKey) {
    keys.push(mainKey);
  }

  return {
    combo: keys.join(' + '),
    keys,
    isModifierOnly: isMod || !mainKey,
    hasMainKey: Boolean(mainKey),
    isCancel: false,
  };
}

export function splitShortcutKeys(combo: string): string[] {
  return combo
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function normalizeShortcut(combo: string): string {
  return splitShortcutKeys(combo)
    .map((p) => p.toLowerCase())
    .join(' + ');
}

export function isValidCustomShortcut(combo: string): boolean {
  const parts = splitShortcutKeys(combo);
  if (parts.length === 0) return false;
  const modifiers = new Set(['ctrl', 'alt', 'shift', 'win', 'meta']);
  const hasNonModifier = parts.some((p) => !modifiers.has(p.toLowerCase()));
  return hasNonModifier;
}

export function findMappingConflicts(
  settings: HandFlowSettings,
  candidateCombo: string,
  targetGesture: GestureId,
  targetAction: ActionId,
  activeProfileId: string,
): string[] {
  const normalized = normalizeShortcut(candidateCombo);
  if (!normalized) return [];

  const conflicts: string[] = [];
  const profile =
    settings.profiles.find((p) => p.id === activeProfileId) || settings.profiles[0];

  for (const [actionKey, shortcut] of Object.entries(settings.shortcuts) as Array<[ActionId, string]>) {
    if (actionKey === targetAction) continue;
    if (normalizeShortcut(shortcut) === normalized) {
      conflicts.push(`Action "${ACTION_LABELS[actionKey] || actionKey}" already uses ${shortcut}.`);
    }
  }

  if (profile) {
    for (const [gestureKey, binding] of Object.entries(profile.bindings) as Array<[GestureId, { shortcut: string; enabled: boolean; action: ActionId }]>) {
      if (gestureKey === targetGesture) continue;
      if (binding.action === targetAction) continue;
      if (binding.enabled && normalizeShortcut(binding.shortcut) === normalized) {
        conflicts.push(`Gesture "${GESTURE_LABELS[gestureKey]}" already triggers ${binding.shortcut}.`);
      }
    }
  }

  return conflicts;
}
