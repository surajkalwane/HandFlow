import type {
  ActionId,
  AppRule,
  GestureId,
  HandFlowSettings,
  HandFrameInput,
  MachineContext,
  MachineStepResult,
  Profile,
  ShortcutConflict,
} from '../types/handflow';
import { ACTION_LABELS } from '../data/defaults';

export function createInitialContext(paused = false): MachineContext {
  return {
    state: paused ? 'Paused' : 'Idle',
    poseStartMs: null,
    lastPose: 'None',
    anchorX: null,
    anchorY: null,
    anchorTimeMs: null,
    maxDisplacementDuringPose: 0,
    cooldownUntilMs: 0,
    lockedUntilNeutral: false,
    holdTriggeredThisPose: false,
    fistSwipeConsumed: false,
    neutralHoldStartMs: null,
    lastSampleX: null,
    lastSampleY: null,
    directionFlipCount: 0,
    lastSwipeDirection: null,
  };
}

export function getActiveProfile(settings: HandFlowSettings): Profile {
  return (
    settings.profiles.find((p) => p.id === settings.general.activeProfileId) ||
    settings.profiles[0]
  );
}

export function getActiveAppRule(settings: HandFlowSettings, processName: string): AppRule | null {
  if (!settings.general.appAwareEnabled) return null;
  const target = processName.trim().toLowerCase();
  return (
    settings.appRules.find(
      (rule) => rule.enabled && rule.processName.trim().toLowerCase() === target,
    ) || null
  );
}

export function resolveGestureAction(
  gesture: GestureId,
  profile: Profile,
  appRule: AppRule | null,
  globalShortcuts: HandFlowSettings['shortcuts'],
): { enabled: boolean; action: ActionId; shortcut: string; source: string } {
  if (appRule && appRule.overrides[gesture]) {
    const override = appRule.overrides[gesture]!;
    return {
      enabled: override.enabled,
      action: override.action,
      shortcut: override.shortcut,
      source: `${appRule.appName} rule`,
    };
  }
  const binding = profile.bindings[gesture];
  const fallbackShortcut =
    binding.action !== 'none' && binding.action in globalShortcuts
      ? binding.shortcut || globalShortcuts[binding.action as keyof typeof globalShortcuts]
      : '';
  return {
    enabled: binding.enabled,
    action: binding.action,
    shortcut: fallbackShortcut,
    source: appRule && !appRule.fallbackToProfile ? `${appRule.appName} (no fallback)` : profile.name,
  };
}

export function detectShortcutConflicts(settings: HandFlowSettings): ShortcutConflict[] {
  const byShortcut = new Map<string, string[]>();
  const entries = Object.entries(settings.shortcuts) as Array<[ActionId, string]>;
  for (const [action, raw] of entries) {
    const normalized = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!normalized) continue;
    const list = byShortcut.get(normalized) || [];
    list.push(ACTION_LABELS[action] || action);
    byShortcut.set(normalized, list);
  }

  const conflicts: ShortcutConflict[] = [];
  for (const [shortcut, actions] of byShortcut.entries()) {
    if (actions.length > 1) {
      conflicts.push({
        shortcut: shortcut
          .split(' + ')
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' + '),
        actions,
        suggestion: `Change one of ${actions.join(' or ')} to a unique combination (for example adding Shift or Alt).`,
      });
    }
  }
  return conflicts;
}

function actionToNotchText(action: ActionId): string {
  switch (action) {
    case 'next_tab':
      return 'Next tab';
    case 'prev_tab':
      return 'Previous tab';
    case 'recent_tabs':
      return 'Recent tabs';
    case 'next_app':
      return 'Next application';
    case 'prev_app':
      return 'Previous application';
    case 'toggle_pause':
      return 'Paused';
    default:
      return ACTION_LABELS[action] || 'Ready';
  }
}

function applyDirectionFlip(
  dir: 'right' | 'left',
  flip: boolean,
): 'right' | 'left' {
  if (!flip) return dir;
  return dir === 'right' ? 'left' : 'right';
}

function resetTrackingFields(ctx: MachineContext): MachineContext {
  return {
    ...ctx,
    poseStartMs: null,
    anchorX: null,
    anchorY: null,
    anchorTimeMs: null,
    maxDisplacementDuringPose: 0,
    holdTriggeredThisPose: false,
    fistSwipeConsumed: false,
    neutralHoldStartMs: null,
    lastSampleX: null,
    lastSampleY: null,
    directionFlipCount: 0,
  };
}

/**
 * Pure deterministic step function for HandFlow's 8-state gesture recognition engine.
 * Guarantees:
 * - Low confidence or partial hands never trigger shortcuts.
 * - One swipe triggers exactly one action, then locks until stationary open palm.
 * - Returning the hand after a swipe never triggers another action.
 * - Stationary fist hold (1s default) toggles Pause/Resume and never switches apps.
 * - Moving fist switches apps once and never triggers Pause/Resume.
 */
export function stepGestureMachine(
  ctx: MachineContext,
  input: HandFrameInput,
  settings: HandFlowSettings,
  cameraAvailable: boolean,
  activeProcessName: string,
): MachineStepResult {
  const profile = getActiveProfile(settings);
  const appRule = getActiveAppRule(settings, activeProcessName);
  const sourceLabel = appRule ? `${appRule.appName} rule` : profile.name;

  if (!cameraAvailable) {
    return {
      next: { ...resetTrackingFields(ctx), state: 'Camera unavailable', lastPose: 'None' },
      acceptedGesture: null,
      rejectedReason: 'Camera is unavailable. Check connections or close apps using the webcam.',
      notchMessage: 'Camera unavailable',
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Handle paused state: stay paused until explicitly resumed (Ctrl + Alt + G / Pause button / Tray).
  if (ctx.state === 'Paused') {
    return {
      next: { ...resetTrackingFields(ctx), state: 'Paused', lastPose: input.pose },
      acceptedGesture: null,
      rejectedReason: null,
      notchMessage: 'Paused',
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // No hand visible in frame.
  if (!input.handPresent || input.pose === 'None') {
    return {
      next: {
        ...resetTrackingFields(ctx),
        state: 'Idle',
        lastPose: 'None',
        lockedUntilNeutral: false,
      },
      acceptedGesture: null,
      rejectedReason: null,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Accidental-action protection: confidence check.
  // Never fire shortcuts on low-confidence frames, and avoid wiping out an armed Ready state
  // on a single motion-blurred frame during a fast swipe.
  if (input.confidence < settings.thresholds.minConfidence) {
    return {
      next: {
        ...ctx,
        state: ctx.lockedUntilNeutral
          ? 'Waiting for neutral pose'
          : ctx.state === 'Ready'
            ? 'Ready'
            : 'Hand detected',
      },
      acceptedGesture: null,
      rejectedReason: `Confidence ${Math.round(input.confidence * 100)}% is below the ${Math.round(
        settings.thresholds.minConfidence * 100,
      )}% threshold.`,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Accidental-action protection: visibility check.
  if (input.visibility < settings.thresholds.minVisibility) {
    return {
      next: {
        ...ctx,
        state: ctx.lockedUntilNeutral
          ? 'Waiting for neutral pose'
          : ctx.state === 'Ready'
            ? 'Ready'
            : 'Hand detected',
      },
      acceptedGesture: null,
      rejectedReason: `Hand visibility ${Math.round(input.visibility * 100)}% is below the ${Math.round(
        settings.thresholds.minVisibility * 100,
      )}% requirement. Keep your whole hand in frame.`,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Partial hand rejected cleanly without disarming Ready on a transient blur frame.
  if (input.pose === 'Partial') {
    return {
      next: {
        ...ctx,
        lastPose: 'Partial',
        state: ctx.lockedUntilNeutral
          ? 'Waiting for neutral pose'
          : ctx.state === 'Ready'
            ? 'Ready'
            : 'Hand detected',
      },
      acceptedGesture: null,
      rejectedReason: 'Partially closed hand ignored. Use a clear open palm or closed fist.',
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Compute scaled thresholds for active profile.
  const effectiveMinDistance = profile.minSwipeDistance / Math.max(0.5, profile.sensitivity);
  const effectiveMinSpeed = profile.swipeSpeedThreshold / Math.max(0.5, profile.sensitivity);
  const fistStillThreshold = 0.07;
  const fistSwipeDistance = effectiveMinDistance * 0.88;

  // Handle cooldown & neutral-pose lock after a gesture fires.
  if (ctx.lockedUntilNeutral) {
    const inCooldown = input.timestampMs < ctx.cooldownUntilMs;
    if (input.pose === 'Open_Palm') {
      const next = { ...ctx, state: 'Waiting for neutral pose' as const };
      if (ctx.lastPose !== 'Open_Palm' || ctx.neutralHoldStartMs === null) {
        next.lastPose = 'Open_Palm';
        next.neutralHoldStartMs = input.timestampMs;
        next.anchorX = input.x;
        next.anchorY = input.y;
        next.maxDisplacementDuringPose = 0;
        return {
          next,
          acceptedGesture: null,
          rejectedReason: inCooldown
            ? 'Switched! Pausing briefly before the next gesture — drop your hand when done, or hold an open palm to continue.'
            : 'Hold an open palm steady briefly to switch again, or lower your hand when done.',
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }
      const dist = Math.hypot(
        input.x - (next.anchorX ?? input.x),
        input.y - (next.anchorY ?? input.y),
      );
      next.maxDisplacementDuringPose = Math.max(next.maxDisplacementDuringPose, dist);
      if (dist > 0.075) {
        // Still moving back from the swipe — reset neutral timer so return motion never triggers.
        next.neutralHoldStartMs = input.timestampMs;
        next.anchorX = input.x;
        next.anchorY = input.y;
        next.maxDisplacementDuringPose = 0;
        return {
          next,
          acceptedGesture: null,
          rejectedReason: 'Return motion ignored. Lower your hand when done, or hold open palm steady to re-arm.',
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }
      const heldMs = input.timestampMs - (next.neutralHoldStartMs ?? input.timestampMs);
      if (!inCooldown && heldMs >= settings.thresholds.openPalmHoldMs) {
        const armed = resetTrackingFields(next);
        armed.state = 'Ready';
        armed.lastPose = 'Open_Palm';
        armed.lockedUntilNeutral = false;
        armed.anchorX = input.x;
        armed.anchorY = input.y;
        armed.anchorTimeMs = input.timestampMs;
        return {
          next: armed,
          acceptedGesture: null,
          rejectedReason: null,
          notchMessage: 'Ready',
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }
      return {
        next,
        acceptedGesture: null,
        rejectedReason: inCooldown
          ? 'Switched! Give it a moment before the next gesture — lower your hand when done.'
          : 'Hold open palm steady to switch again, or lower your hand when done.',
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: sourceLabel,
      };
    }

    return {
      next: { ...ctx, lastPose: input.pose, neutralHoldStartMs: null, state: 'Waiting for neutral pose' },
      acceptedGesture: null,
      rejectedReason: 'Lower your hand when done switching, or return to a steady open palm to re-arm.',
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Cooldown guard even when neutral re-arming is disabled.
  if (input.timestampMs < ctx.cooldownUntilMs) {
    return {
      next: { ...ctx, state: 'Waiting for neutral pose', lastPose: input.pose },
      acceptedGesture: null,
      rejectedReason: 'Cooldown active to prevent repeated triggers.',
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // CLOSED FIST: distinguish stationary 1s hold (Pause) vs quick swipe (Alt+Tab).
  if (input.pose === 'Closed_Fist') {
    const next = { ...ctx };
    if (next.lastPose !== 'Closed_Fist' || next.poseStartMs === null || next.anchorX === null || next.anchorY === null) {
      next.lastPose = 'Closed_Fist';
      next.poseStartMs = input.timestampMs;
      next.anchorX = input.x;
      next.anchorY = input.y;
      next.anchorTimeMs = input.timestampMs;
      next.lastSampleX = input.x;
      next.lastSampleY = input.y;
      next.maxDisplacementDuringPose = 0;
      next.holdTriggeredThisPose = false;
      next.fistSwipeConsumed = false;
      next.state = 'Hand detected';
      return {
        next,
        acceptedGesture: null,
        rejectedReason: null,
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: sourceLabel,
      };
    }

    const dx = input.x - next.anchorX;
    const dy = input.y - next.anchorY;
    const dist = Math.hypot(dx, dy);
    const dtSec = Math.max(0.016, (input.timestampMs - (next.anchorTimeMs ?? input.timestampMs)) / 1000);
    const speed = dist / dtSec;
    next.maxDisplacementDuringPose = Math.max(next.maxDisplacementDuringPose, dist);

    // Refresh swipe anchor timestamp while hovering nearly still so pausing before a fist swipe
    // never tanks the swipe velocity calculation (poseStartMs remains untouched for hold-to-pause).
    if (dist < 0.035) {
      next.anchorTimeMs = input.timestampMs;
    }

    // Quick horizontal fist swipe -> app switch (only once per fist movement).
    if (
      !next.fistSwipeConsumed &&
      Math.abs(dx) >= fistSwipeDistance &&
      Math.abs(dx) > Math.abs(dy) * 1.25 &&
      speed >= effectiveMinSpeed
    ) {
      const rawDir: 'right' | 'left' = dx > 0 ? 'right' : 'left';
      const dir = applyDirectionFlip(rawDir, settings.thresholds.flipSwipeDirection);
      const gesture: GestureId = dir === 'right' ? 'fist_swipe_right' : 'fist_swipe_left';
      const resolved = resolveGestureAction(gesture, profile, appRule, settings.shortcuts);
      const after = resetTrackingFields(next);
      after.lastPose = 'Closed_Fist';
      after.fistSwipeConsumed = true;
      after.lockedUntilNeutral = settings.thresholds.requireNeutralPoseRearm;
      after.cooldownUntilMs = input.timestampMs + profile.cooldownMs;
      after.lastSwipeDirection = dir;
      after.state = resolved.enabled && resolved.action !== 'none' ? 'Waiting for neutral pose' : 'Ready';

      if (!resolved.enabled || resolved.action === 'none') {
        return {
          next: after,
          acceptedGesture: null,
          rejectedReason: `${gesture.replaceAll('_', ' ')} is disabled in ${resolved.source}.`,
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: resolved.source,
        };
      }

      return {
        next: after,
        acceptedGesture: gesture,
        rejectedReason: null,
        notchMessage: actionToNotchText(resolved.action),
        actionTriggered: resolved.action,
        shortcutTriggered: resolved.shortcut,
        ruleSource: resolved.source,
      };
    }

    return {
      next,
      acceptedGesture: null,
      rejectedReason: null,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  // Optional static poses: Two fingers / Thumb up (disabled by default).
  if (input.pose === 'Victory' || input.pose === 'Thumb_Up') {
    const gesture: GestureId = input.pose === 'Victory' ? 'two_fingers' : 'thumb_up';
    const resolved = resolveGestureAction(gesture, profile, appRule, settings.shortcuts);
    if (!resolved.enabled || resolved.action === 'none') {
      return {
        next: { ...ctx, lastPose: input.pose, state: 'Hand detected' },
        acceptedGesture: null,
        rejectedReason: `${input.pose === 'Victory' ? 'Two fingers' : 'Thumb up'} is disabled by default. Enable it in Settings → Gestures.`,
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: resolved.source,
      };
    }
    const next = { ...ctx };
    if (next.lastPose !== input.pose || next.poseStartMs === null) {
      next.lastPose = input.pose;
      next.poseStartMs = input.timestampMs;
      next.holdTriggeredThisPose = false;
      next.state = 'Hand detected';
      return {
        next,
        acceptedGesture: null,
        rejectedReason: null,
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: resolved.source,
      };
    }
    if (!next.holdTriggeredThisPose && input.timestampMs - next.poseStartMs >= 450) {
      const after = resetTrackingFields(next);
      after.lastPose = input.pose;
      after.holdTriggeredThisPose = true;
      after.lockedUntilNeutral = settings.thresholds.requireNeutralPoseRearm;
      after.cooldownUntilMs = input.timestampMs + profile.cooldownMs;
      after.state = 'Waiting for neutral pose';
      return {
        next: after,
        acceptedGesture: gesture,
        rejectedReason: null,
        notchMessage: actionToNotchText(resolved.action),
        actionTriggered: resolved.action,
        shortcutTriggered: resolved.shortcut,
        ruleSource: resolved.source,
      };
    }
    return {
      next,
      acceptedGesture: null,
      rejectedReason: null,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: resolved.source,
    };
  }

  // OPEN PALM: arm via stationary hold, then accept left/right/up/down swipes.
  if (input.pose === 'Open_Palm') {
    const next = { ...ctx };
    if (ctx.state !== 'Ready') {
      if (settings.general.requirePalmActivation) {
        if (next.lastPose !== 'Open_Palm' || next.poseStartMs === null || next.anchorX === null || next.anchorY === null) {
          next.lastPose = 'Open_Palm';
          next.poseStartMs = input.timestampMs;
          next.anchorX = input.x;
          next.anchorY = input.y;
          next.anchorTimeMs = input.timestampMs;
          next.state = 'Hand detected';
          return {
            next,
            acceptedGesture: null,
            rejectedReason: null,
            notchMessage: null,
            actionTriggered: null,
            shortcutTriggered: null,
            ruleSource: sourceLabel,
          };
        }
        const drift = Math.hypot(input.x - next.anchorX, input.y - next.anchorY);
        if (drift > 0.075) {
          next.poseStartMs = input.timestampMs;
          next.anchorX = input.x;
          next.anchorY = input.y;
          next.anchorTimeMs = input.timestampMs;
          return {
            next,
            acceptedGesture: null,
            rejectedReason: null,
            notchMessage: null,
            actionTriggered: null,
            shortcutTriggered: null,
            ruleSource: sourceLabel,
          };
        }
        if (input.timestampMs - next.poseStartMs >= settings.thresholds.openPalmHoldMs) {
          next.state = 'Ready';
          next.anchorX = input.x;
          next.anchorY = input.y;
          next.anchorTimeMs = input.timestampMs;
          next.lastSampleX = input.x;
          next.lastSampleY = input.y;
          next.directionFlipCount = 0;
          return {
            next,
            acceptedGesture: null,
            rejectedReason: null,
            notchMessage: 'Ready',
            actionTriggered: null,
            shortcutTriggered: null,
            ruleSource: sourceLabel,
          };
        }
        return {
          next,
          acceptedGesture: null,
          rejectedReason: null,
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }
      // If palm activation not required, jump straight to Ready.
      next.state = 'Ready';
      next.anchorX = input.x;
      next.anchorY = input.y;
      next.anchorTimeMs = input.timestampMs;
      next.lastPose = 'Open_Palm';
    }

    // Track swipe movement while in Ready state.
    if (next.anchorX === null || next.anchorY === null || next.anchorTimeMs === null) {
      next.anchorX = input.x;
      next.anchorY = input.y;
      next.anchorTimeMs = input.timestampMs;
      next.lastSampleX = input.x;
      next.lastSampleY = input.y;
      return {
        next,
        acceptedGesture: null,
        rejectedReason: null,
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: sourceLabel,
      };
    }

    const dx = input.x - next.anchorX;
    const dy = input.y - next.anchorY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const dist = Math.hypot(dx, dy);
    const dtSec = Math.max(0.016, (input.timestampMs - next.anchorTimeMs) / 1000);
    const speed = dist / dtSec;

    // While hovering near the anchor in Ready state, keep refreshing anchorTimeMs so waiting
    // a moment before swiping never artificially lowers the computed swipe speed.
    if (dist < 0.035) {
      return {
        next: {
          ...next,
          anchorTimeMs: input.timestampMs,
          lastSampleX: input.x,
          lastSampleY: input.y,
          directionFlipCount: 0,
        },
        acceptedGesture: null,
        rejectedReason: null,
        notchMessage: null,
        actionTriggered: null,
        shortcutTriggered: null,
        ruleSource: sourceLabel,
      };
    }

    // Track movement consistency (reject jittery back-and-forth wobbling).
    if (next.lastSampleX !== null) {
      const prevStep = input.x - next.lastSampleX;
      if (Math.abs(prevStep) > 0.01 && Math.sign(prevStep) !== Math.sign(dx) && absX > absY) {
        next.directionFlipCount += 1;
      }
    }
    next.lastSampleX = input.x;
    next.lastSampleY = input.y;

    if (dist >= effectiveMinDistance) {
      if (next.directionFlipCount >= 2) {
        const reset = resetTrackingFields(next);
        reset.state = 'Ready';
        reset.anchorX = input.x;
        reset.anchorY = input.y;
        reset.anchorTimeMs = input.timestampMs;
        return {
          next: reset,
          acceptedGesture: null,
          rejectedReason: 'Inconsistent hand movement rejected. Swipe smoothly in one direction.',
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }

      if (speed < effectiveMinSpeed) {
        const reset = resetTrackingFields(next);
        reset.state = 'Ready';
        reset.lastPose = 'Open_Palm';
        reset.anchorX = input.x;
        reset.anchorY = input.y;
        reset.anchorTimeMs = input.timestampMs;
        reset.lastSampleX = input.x;
        reset.lastSampleY = input.y;
        return {
          next: reset,
          acceptedGesture: null,
          rejectedReason: 'Swipe was too slow. Move slightly faster to meet the speed threshold.',
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }

      let gesture: GestureId;
      let swipeDir: 'right' | 'left' | 'up' | 'down';
      if (absX >= absY * 1.15) {
        const rawDir: 'right' | 'left' = dx > 0 ? 'right' : 'left';
        swipeDir = applyDirectionFlip(rawDir, settings.thresholds.flipSwipeDirection);
        gesture = swipeDir === 'right' ? 'palm_swipe_right' : 'palm_swipe_left';
      } else if (absY >= absX * 1.15) {
        swipeDir = dy < 0 ? 'up' : 'down';
        gesture = swipeDir === 'up' ? 'palm_swipe_up' : 'palm_swipe_down';
      } else {
        const reset = resetTrackingFields(next);
        reset.state = 'Ready';
        reset.lastPose = 'Open_Palm';
        reset.anchorX = input.x;
        reset.anchorY = input.y;
        reset.anchorTimeMs = input.timestampMs;
        reset.lastSampleX = input.x;
        reset.lastSampleY = input.y;
        return {
          next: reset,
          acceptedGesture: null,
          rejectedReason: 'Diagonal swipe rejected. Swipe more clearly horizontally or vertically.',
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: sourceLabel,
        };
      }

      const resolved = resolveGestureAction(gesture, profile, appRule, settings.shortcuts);
      const after = resetTrackingFields(next);
      after.lastPose = 'Open_Palm';
      after.lastSwipeDirection = swipeDir;
      after.cooldownUntilMs = input.timestampMs + profile.cooldownMs;
      after.lockedUntilNeutral = settings.thresholds.requireNeutralPoseRearm;
      after.state = settings.thresholds.requireNeutralPoseRearm ? 'Waiting for neutral pose' : 'Ready';

      if (!resolved.enabled || resolved.action === 'none') {
        return {
          next: after,
          acceptedGesture: null,
          rejectedReason: `${gesture.replaceAll('_', ' ')} is disabled in ${resolved.source}.`,
          notchMessage: null,
          actionTriggered: null,
          shortcutTriggered: null,
          ruleSource: resolved.source,
        };
      }

      return {
        next: after,
        acceptedGesture: gesture,
        rejectedReason: null,
        notchMessage: actionToNotchText(resolved.action),
        actionTriggered: resolved.action,
        shortcutTriggered: resolved.shortcut,
        ruleSource: resolved.source,
      };
    }

    return {
      next,
      acceptedGesture: null,
      rejectedReason: null,
      notchMessage: null,
      actionTriggered: null,
      shortcutTriggered: null,
      ruleSource: sourceLabel,
    };
  }

  return {
    next: { ...ctx, lastPose: input.pose },
    acceptedGesture: null,
    rejectedReason: null,
    notchMessage: null,
    actionTriggered: null,
    shortcutTriggered: null,
    ruleSource: sourceLabel,
  };
}
