import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHandVisibility,
  computePalmCenter,
  inferPoseFromLandmarks,
  isBenignTfliteInfoLog,
  mapMediaPipeGesture,
  selectPrimaryHandDetection,
  toHandFrameInput,
  type RawLandmark,
} from './mediapipeAdapter';

function makeOpenPalmLandmarks(): RawLandmark[] {
  const pts: RawLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  pts[0] = { x: 0.5, y: 0.8, z: 0 };
  pts[2] = { x: 0.42, y: 0.65, z: 0 };
  pts[3] = { x: 0.36, y: 0.55, z: 0 };
  pts[4] = { x: 0.30, y: 0.45, z: 0 };
  pts[5] = { x: 0.44, y: 0.55, z: 0 };
  pts[6] = { x: 0.43, y: 0.45, z: 0 };
  pts[8] = { x: 0.42, y: 0.25, z: 0 };
  pts[9] = { x: 0.50, y: 0.52, z: 0 };
  pts[10] = { x: 0.50, y: 0.42, z: 0 };
  pts[12] = { x: 0.50, y: 0.20, z: 0 };
  pts[13] = { x: 0.56, y: 0.55, z: 0 };
  pts[14] = { x: 0.56, y: 0.45, z: 0 };
  pts[16] = { x: 0.57, y: 0.25, z: 0 };
  pts[17] = { x: 0.62, y: 0.58, z: 0 };
  pts[18] = { x: 0.63, y: 0.48, z: 0 };
  pts[20] = { x: 0.65, y: 0.30, z: 0 };
  return pts;
}

function makeClosedFistLandmarks(): RawLandmark[] {
  const pts: RawLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  pts[0] = { x: 0.5, y: 0.8, z: 0 };
  pts[2] = { x: 0.44, y: 0.65, z: 0 };
  pts[3] = { x: 0.48, y: 0.58, z: 0 };
  pts[4] = { x: 0.52, y: 0.58, z: 0 };
  pts[5] = { x: 0.44, y: 0.55, z: 0 };
  pts[6] = { x: 0.44, y: 0.50, z: 0 };
  pts[8] = { x: 0.44, y: 0.60, z: 0 };
  pts[9] = { x: 0.50, y: 0.53, z: 0 };
  pts[10] = { x: 0.50, y: 0.48, z: 0 };
  pts[12] = { x: 0.50, y: 0.59, z: 0 };
  pts[13] = { x: 0.56, y: 0.55, z: 0 };
  pts[14] = { x: 0.56, y: 0.50, z: 0 };
  pts[16] = { x: 0.56, y: 0.60, z: 0 };
  pts[17] = { x: 0.62, y: 0.58, z: 0 };
  pts[18] = { x: 0.62, y: 0.53, z: 0 };
  pts[20] = { x: 0.62, y: 0.62, z: 0 };
  return pts;
}

test('inferPoseFromLandmarks recognizes open palm and closed fist geometrically', () => {
  assert.equal(inferPoseFromLandmarks(makeOpenPalmLandmarks()), 'Open_Palm');
  assert.equal(inferPoseFromLandmarks(makeClosedFistLandmarks()), 'Closed_Fist');
});

test('mapMediaPipeGesture prefers official label and falls back to geometry', () => {
  assert.equal(mapMediaPipeGesture('Open_Palm', makeClosedFistLandmarks()), 'Open_Palm');
  assert.equal(mapMediaPipeGesture('None', makeOpenPalmLandmarks()), 'Open_Palm');
});

test('toHandFrameInput mirrors x coordinates when mirror mode is enabled', () => {
  const lm = makeOpenPalmLandmarks();
  const center = computePalmCenter(lm);
  const frame = toHandFrameInput(
    { landmarks: lm, gestureName: 'Open_Palm', confidence: 0.91, handedness: 'Right' },
    1000,
    true,
  );
  assert.equal(frame.handPresent, true);
  assert.equal(frame.pose, 'Open_Palm');
  assert.ok(Math.abs(frame.x - (1 - center.x)) < 0.001);
});

test('computeHandVisibility lowers score when landmarks leave frame', () => {
  const lm = makeOpenPalmLandmarks();
  assert.equal(computeHandVisibility(lm), 1);
  lm[0].x = -0.2;
  lm[8].y = -0.1;
  assert.ok(computeHandVisibility(lm) < 0.95);
});

test('selectPrimaryHandDetection honors preferred hand', () => {
  const lm = makeOpenPalmLandmarks();
  const left = { landmarks: lm, gestureName: 'Open_Palm', confidence: 0.95, handedness: 'Left' as const };
  const right = { landmarks: lm, gestureName: 'Open_Palm', confidence: 0.80, handedness: 'Right' as const };
  assert.equal(selectPrimaryHandDetection([left, right], 'Right'), right);
  assert.equal(selectPrimaryHandDetection([left, right], 'Either'), left);
});

test('isBenignTfliteInfoLog matches only harmless TFLite/MediaPipe info stderr lines', () => {
  assert.equal(
    isBenignTfliteInfoLog(['INFO: Created TensorFlow Lite XNNPACK delegate for CPU.']),
    true,
  );
  assert.equal(
    isBenignTfliteInfoLog(['I0000 00:00:1735197117.123456       1 gl_context.cc:357] GL version: 3.0']),
    true,
  );
  assert.equal(isBenignTfliteInfoLog(['ERROR: Failed to initialize WebGL context']), false);
  assert.equal(isBenignTfliteInfoLog([new Error('Network failed')]), false);
  assert.equal(isBenignTfliteInfoLog([]), false);
});

test('toHandFrameInput stabilizes indoor confidence dips when landmarks confirm Open_Palm', () => {
  const lm = makeOpenPalmLandmarks();
  const dipped = toHandFrameInput(
    { landmarks: lm, gestureName: 'Open_Palm', confidence: 0.50, handedness: 'Right' },
    1000,
    true,
  );
  assert.ok(dipped.confidence >= 0.65);

  const genuinelyWeak = toHandFrameInput(
    { landmarks: lm, gestureName: 'Open_Palm', confidence: 0.32, handedness: 'Right' },
    1000,
    true,
  );
  assert.equal(genuinelyWeak.confidence, 0.32);
});

