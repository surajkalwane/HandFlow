import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSettings } from '../data/defaults';
import {
  createInitialContext,
  detectShortcutConflicts,
  stepGestureMachine,
} from './gestureStateMachine';
import type { HandFrameInput } from '../types/handflow';

function frame(overrides: Partial<HandFrameInput> = {}): HandFrameInput {
  return {
    timestampMs: 0,
    handPresent: true,
    pose: 'Open_Palm',
    confidence: 0.92,
    visibility: 0.95,
    x: 0.5,
    y: 0.5,
    handedness: 'Right',
    ...overrides,
  };
}

function armOpenPalm(settings = createDefaultSettings()) {
  let ctx = createInitialContext(false);
  ctx = stepGestureMachine(ctx, frame({ timestampMs: 0 }), settings, true, 'chrome.exe').next;
  const armed = stepGestureMachine(ctx, frame({ timestampMs: 450 }), settings, true, 'chrome.exe');
  return armed;
}

test('1. One open-palm swipe right triggers exactly one Next tab action and locks', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  assert.equal(armed.next.state, 'Ready');
  assert.equal(armed.notchMessage, 'Ready');

  const swipe = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 650, x: 0.72 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(swipe.acceptedGesture, 'palm_swipe_right');
  assert.equal(swipe.actionTriggered, 'next_tab');
  assert.equal(swipe.shortcutTriggered, 'Ctrl + Tab');
  assert.equal(swipe.next.state, 'Waiting for neutral pose');

  // Immediate follow-up swipe while still locked must NOT trigger another action.
  const second = stepGestureMachine(
    swipe.next,
    frame({ timestampMs: 750, x: 0.92 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(second.actionTriggered, null);
  assert.equal(second.acceptedGesture, null);
});

test('2. Returning hand back after swipe does not trigger another action', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  const swipe = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 650, x: 0.72 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(swipe.actionTriggered, 'next_tab');

  // Return motion leftwards after cooldown
  const returning = stepGestureMachine(
    swipe.next,
    frame({ timestampMs: 1400, x: 0.48 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(returning.actionTriggered, null);
  assert.equal(returning.next.state, 'Waiting for neutral pose');
});

test('3. Stationary fist hold does not pause or switch apps', () => {
  const settings = createDefaultSettings();
  let ctx = createInitialContext(false);
  ctx = stepGestureMachine(ctx, frame({ pose: 'Closed_Fist', timestampMs: 0 }), settings, true, 'chrome.exe').next;
  const held = stepGestureMachine(
    ctx,
    frame({ pose: 'Closed_Fist', timestampMs: 1200, x: 0.51 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(held.acceptedGesture, null);
  assert.equal(held.actionTriggered, null);
  assert.notEqual(held.next.state, 'Paused');

  // While paused explicitly, holding a closed fist must stay paused.
  const pausedCtx = createInitialContext(true);
  const start = stepGestureMachine(pausedCtx, frame({ pose: 'Closed_Fist', timestampMs: 1900, x: 0.5 }), settings, true, 'chrome.exe').next;
  const stillPaused = stepGestureMachine(start, frame({ pose: 'Closed_Fist', timestampMs: 3200, x: 0.51 }), settings, true, 'chrome.exe');
  assert.equal(stillPaused.actionTriggered, null);
  assert.equal(stillPaused.next.state, 'Paused');
});

test('4. Moving fist triggers app switch once and never pauses', () => {
  const settings = createDefaultSettings();
  let ctx = createInitialContext(false);
  ctx = stepGestureMachine(ctx, frame({ pose: 'Closed_Fist', timestampMs: 0, x: 0.4 }), settings, true, 'chrome.exe').next;
  const swiped = stepGestureMachine(
    ctx,
    frame({ pose: 'Closed_Fist', timestampMs: 220, x: 0.62 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(swiped.acceptedGesture, 'fist_swipe_right');
  assert.equal(swiped.actionTriggered, 'next_app');
  assert.equal(swiped.shortcutTriggered, 'Alt + Tab');
  assert.notEqual(swiped.next.state, 'Paused');
});

test('5. Low confidence or partial hands never trigger shortcuts', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  const lowConf = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 620, x: 0.78, confidence: 0.42 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(lowConf.actionTriggered, null);
  assert.match(lowConf.rejectedReason || '', /Confidence/);

  const partial = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 620, x: 0.78, pose: 'Partial' }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(partial.actionTriggered, null);
  assert.match(partial.rejectedReason || '', /Partially/);
});

test('6. Upward open-palm swipe triggers Recent tabs', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  const up = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 650, x: 0.5, y: 0.25 }),
    settings,
    true,
    'chrome.exe',
  );
  assert.equal(up.acceptedGesture, 'palm_swipe_up');
  assert.equal(up.actionTriggered, 'recent_tabs');
  assert.equal(up.shortcutTriggered, 'Ctrl + Shift + A');
});

test('7. Switching profile changes active gesture mapping', () => {
  const settings = createDefaultSettings();
  settings.general.activeProfileId = 'desktop-mode';
  settings.general.appAwareEnabled = false;
  const armed = armOpenPalm(settings);
  const swipe = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 650, x: 0.76 }),
    settings,
    true,
    'explorer.exe',
  );
  assert.equal(swipe.actionTriggered, 'next_app');
  assert.equal(swipe.shortcutTriggered, 'Alt + Tab');
  assert.equal(swipe.ruleSource, 'Desktop Mode');
});

test('8. App-specific rule overrides profile fallback for VS Code', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  const swipe = stepGestureMachine(
    armed.next,
    frame({ timestampMs: 650, x: 0.74 }),
    settings,
    true,
    'Code.exe',
  );
  assert.equal(swipe.actionTriggered, 'next_tab');
  assert.equal(swipe.shortcutTriggered, 'Ctrl + PageDown');
  assert.equal(swipe.ruleSource, 'Visual Studio Code rule');
});

test('9. Camera unavailable transitions safely without crashing', () => {
  const settings = createDefaultSettings();
  const res = stepGestureMachine(createInitialContext(), frame(), settings, false, 'chrome.exe');
  assert.equal(res.next.state, 'Camera unavailable');
  assert.equal(res.notchMessage, 'Camera unavailable');
  assert.equal(res.actionTriggered, null);
});

test('10. Shortcut conflict detector finds duplicate bindings and suggests resolution', () => {
  const settings = createDefaultSettings();
  settings.shortcuts.prev_tab = settings.shortcuts.next_tab;
  const conflicts = detectShortcutConflicts(settings);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].actions.length, 2);
  assert.match(conflicts[0].suggestion, /unique combination/);
});

test('11. Real-world 65% confidence open palm arms Ready under default settings', () => {
  const settings = createDefaultSettings();
  let ctx = createInitialContext(false);
  const first = stepGestureMachine(ctx, frame({ timestampMs: 0, confidence: 0.65 }), settings, true, 'chrome.exe');
  assert.equal(first.rejectedReason, null);
  const armed = stepGestureMachine(first.next, frame({ timestampMs: 380, confidence: 0.65 }), settings, true, 'chrome.exe');
  assert.equal(armed.next.state, 'Ready');
  assert.equal(armed.notchMessage, 'Ready');
});

test('12. Waiting 2 seconds in Ready before swiping still triggers Next tab', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  assert.equal(armed.next.state, 'Ready');

  // Hover nearly still for 2 seconds before initiating the swipe.
  const hovered = stepGestureMachine(armed.next, frame({ timestampMs: 2450, x: 0.51 }), settings, true, 'chrome.exe');
  assert.equal(hovered.next.state, 'Ready');

  const swiped = stepGestureMachine(hovered.next, frame({ timestampMs: 2680, x: 0.72 }), settings, true, 'chrome.exe');
  assert.equal(swiped.acceptedGesture, 'palm_swipe_right');
  assert.equal(swiped.actionTriggered, 'next_tab');
});

test('13. Holding a closed fist 0.6s then swiping quickly triggers app switch', () => {
  const settings = createDefaultSettings();
  let ctx = createInitialContext(false);
  ctx = stepGestureMachine(ctx, frame({ pose: 'Closed_Fist', timestampMs: 0, x: 0.48 }), settings, true, 'chrome.exe').next;
  ctx = stepGestureMachine(ctx, frame({ pose: 'Closed_Fist', timestampMs: 600, x: 0.49 }), settings, true, 'chrome.exe').next;
  const swiped = stepGestureMachine(ctx, frame({ pose: 'Closed_Fist', timestampMs: 820, x: 0.68 }), settings, true, 'chrome.exe');
  assert.equal(swiped.acceptedGesture, 'fist_swipe_right');
  assert.equal(swiped.actionTriggered, 'next_app');
  assert.notEqual(swiped.next.state, 'Paused');
});

test('14. Single blurry low-confidence or partial frame preserves Ready without triggering', () => {
  const settings = createDefaultSettings();
  const armed = armOpenPalm(settings);
  const blurry = stepGestureMachine(armed.next, frame({ timestampMs: 520, confidence: 0.35, x: 0.6 }), settings, true, 'chrome.exe');
  assert.equal(blurry.actionTriggered, null);
  assert.equal(blurry.next.state, 'Ready');

  const partial = stepGestureMachine(armed.next, frame({ timestampMs: 520, pose: 'Partial', x: 0.6 }), settings, true, 'chrome.exe');
  assert.equal(partial.actionTriggered, null);
  assert.equal(partial.next.state, 'Ready');
});

