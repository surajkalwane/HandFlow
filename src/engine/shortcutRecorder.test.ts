import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSettings } from '../data/defaults';
import {
  findMappingConflicts,
  formatRecordedShortcut,
  isValidCustomShortcut,
  splitShortcutKeys,
} from './shortcutRecorder';

test('formatRecordedShortcut formats modifier combinations in Windows order', () => {
  const res = formatRecordedShortcut({
    key: 'k',
    code: 'KeyK',
    ctrlKey: true,
    altKey: false,
    shiftKey: true,
    metaKey: false,
  });
  assert.equal(res.combo, 'Ctrl + Shift + K');
  assert.deepEqual(res.keys, ['Ctrl', 'Shift', 'K']);
  assert.equal(res.hasMainKey, true);
  assert.equal(res.isModifierOnly, false);
  assert.equal(res.isCancel, false);
});

test('formatRecordedShortcut detects modifier-only holds and bare Escape cancel', () => {
  const modOnly = formatRecordedShortcut({
    key: 'Control',
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(modOnly.isModifierOnly, true);
  assert.equal(modOnly.hasMainKey, false);
  assert.equal(modOnly.combo, 'Ctrl');

  const esc = formatRecordedShortcut({
    key: 'Escape',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(esc.isCancel, true);
  assert.equal(esc.hasMainKey, false);
});

test('formatRecordedShortcut normalizes arrows, digits, and Space', () => {
  assert.equal(
    formatRecordedShortcut({ key: ' ', code: 'Space', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }).combo,
    'Ctrl + Space',
  );
  assert.equal(
    formatRecordedShortcut({ key: 'ArrowRight', ctrlKey: false, altKey: true, shiftKey: false, metaKey: false }).combo,
    'Alt + Right',
  );
  assert.equal(
    formatRecordedShortcut({ key: ')', code: 'Digit0', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }).combo,
    'Ctrl + Shift + 0',
  );
});

test('isValidCustomShortcut rejects empty or modifier-only strings', () => {
  assert.equal(isValidCustomShortcut(''), false);
  assert.equal(isValidCustomShortcut('Ctrl + Shift'), false);
  assert.equal(isValidCustomShortcut('Ctrl + Shift + T'), true);
  assert.equal(isValidCustomShortcut('F5'), true);
  assert.deepEqual(splitShortcutKeys('Ctrl + Shift + T'), ['Ctrl', 'Shift', 'T']);
});

test('findMappingConflicts reports duplicate action and gesture shortcuts cleanly', () => {
  const settings = createDefaultSettings();
  const conflicts = findMappingConflicts(
    settings,
    'Ctrl + Tab',
    'two_fingers',
    'custom_1',
    'browser-mode',
  );
  assert.ok(conflicts.length >= 1);
  assert.match(conflicts[0], /Next tab|Open-palm swipe right/);

  const clean = findMappingConflicts(
    settings,
    'Ctrl + Alt + K',
    'two_fingers',
    'custom_1',
    'browser-mode',
  );
  assert.equal(clean.length, 0);
});
