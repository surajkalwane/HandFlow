import type { HandFrameInput, HandPose } from '../types/handflow';

export interface RawLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface RawHandDetection {
  landmarks: RawLandmark[];
  gestureName: string;
  confidence: number;
  handedness: 'Left' | 'Right';
}

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

/**
 * Fallback geometric pose classifier when MediaPipe returns "None" or ambiguous label
 * while finger landmarks clearly form an Open Palm or Closed Fist.
 */
export function inferPoseFromLandmarks(landmarks: RawLandmark[]): HandPose {
  if (landmarks.length < 21) return 'Partial';
  const wrist = landmarks[0];
  const dist = (a: RawLandmark, b: RawLandmark) => Math.hypot(a.x - b.x, a.y - b.y);

  const fingerPairs: Array<[number, number]> = [
    [8, 6],   // index tip vs PIP
    [12, 10], // middle tip vs PIP
    [16, 14], // ring tip vs PIP
    [20, 18], // pinky tip vs PIP
  ];

  let extendedCount = 0;
  let curledCount = 0;
  for (const [tipIdx, pipIdx] of fingerPairs) {
    const tipDist = dist(landmarks[tipIdx], wrist);
    const pipDist = dist(landmarks[pipIdx], wrist);
    if (tipDist > pipDist * 1.15) {
      extendedCount += 1;
    } else if (tipDist < pipDist * 1.03) {
      curledCount += 1;
    }
  }

  const thumbExtended = dist(landmarks[4], landmarks[17]) > dist(landmarks[3], landmarks[17]) * 1.12;
  const indexExtended = dist(landmarks[8], wrist) > dist(landmarks[6], wrist) * 1.15;
  const middleExtended = dist(landmarks[12], wrist) > dist(landmarks[10], wrist) * 1.15;
  const ringCurled = dist(landmarks[16], wrist) < dist(landmarks[14], wrist) * 1.06;
  const pinkyCurled = dist(landmarks[20], wrist) < dist(landmarks[18], wrist) * 1.06;

  if (extendedCount >= 4) return 'Open_Palm';
  if (curledCount >= 4) return 'Closed_Fist';
  if (indexExtended && middleExtended && ringCurled && pinkyCurled) return 'Victory';
  if (thumbExtended && curledCount >= 3 && landmarks[4].y < landmarks[2].y) return 'Thumb_Up';
  return 'Partial';
}

export function mapMediaPipeGesture(categoryName: string, landmarks: RawLandmark[]): HandPose {
  switch (categoryName) {
    case 'Open_Palm':
      return 'Open_Palm';
    case 'Closed_Fist':
      return 'Closed_Fist';
    case 'Victory':
      return 'Victory';
    case 'Thumb_Up':
      return 'Thumb_Up';
    default:
      return inferPoseFromLandmarks(landmarks);
  }
}

export function computePalmCenter(landmarks: RawLandmark[]): { x: number; y: number } {
  if (landmarks.length < 18) return { x: 0.5, y: 0.5 };
  const indices = [0, 5, 9, 13, 17];
  let sumX = 0;
  let sumY = 0;
  for (const idx of indices) {
    sumX += landmarks[idx].x;
    sumY += landmarks[idx].y;
  }
  return { x: sumX / indices.length, y: sumY / indices.length };
}

export function computeHandVisibility(landmarks: RawLandmark[]): number {
  if (!landmarks.length) return 0;
  let insideCount = 0;
  let visSum = 0;
  for (const lm of landmarks) {
    const inside = lm.x >= 0 && lm.x <= 1 && lm.y >= 0 && lm.y <= 1;
    if (inside) insideCount += 1;
    visSum += typeof lm.visibility === 'number' && lm.visibility > 0 ? lm.visibility : 1;
  }
  const inFrameRatio = insideCount / landmarks.length;
  const avgVis = visSum / landmarks.length;
  return Math.max(0, Math.min(1, Math.min(inFrameRatio, avgVis)));
}

export function selectPrimaryHandDetection(
  detections: RawHandDetection[],
  preferredHand: 'Right' | 'Left' | 'Either',
): RawHandDetection | null {
  if (detections.length === 0) return null;
  if (detections.length === 1) return detections[0];
  if (preferredHand !== 'Either') {
    const matching = detections.filter((d) => d.handedness === preferredHand);
    if (matching.length > 0) {
      return matching.reduce((best, curr) => (curr.confidence > best.confidence ? curr : best));
    }
  }
  return detections.reduce((best, curr) => (curr.confidence > best.confidence ? curr : best));
}

export function toHandFrameInput(
  detection: RawHandDetection | null,
  timestampMs: number,
  mirror: boolean,
): HandFrameInput {
  if (!detection || detection.landmarks.length === 0) {
    return {
      timestampMs,
      handPresent: false,
      pose: 'None',
      confidence: 0,
      visibility: 0,
      x: 0.5,
      y: 0.5,
      handedness: 'Right',
    };
  }

  const center = computePalmCenter(detection.landmarks);
  const geoPose = inferPoseFromLandmarks(detection.landmarks);
  const mappedPose = mapMediaPipeGesture(detection.gestureName, detection.landmarks);
  const isCorePose = mappedPose === 'Open_Palm' || mappedPose === 'Closed_Fist';
  const geometryAgrees = isCorePose && geoPose === mappedPose;

  let confidence: number;
  if (detection.gestureName === 'None') {
    confidence = isCorePose ? 0.78 : 0.45;
  } else if (detection.confidence > 0) {
    // When all 21 landmarks geometrically confirm the same Open Palm / Closed Fist,
    // prevent indoor lighting confidence dips (e.g. 0.48–0.62) from blocking arming.
    confidence =
      geometryAgrees && detection.confidence >= 0.45
        ? Math.max(detection.confidence, 0.65)
        : detection.confidence;
  } else {
    confidence = isCorePose ? 0.78 : 0.45;
  }

  return {
    timestampMs,
    handPresent: true,
    pose: mappedPose,
    confidence,
    visibility: computeHandVisibility(detection.landmarks),
    // Mirror x so physical right swipe matches user's mirrored perspective.
    x: mirror ? 1 - center.x : center.x,
    y: center.y,
    handedness: detection.handedness,
  };
}

/**
 * MediaPipe's Emscripten WASM runtime writes harmless C++ INFO stderr lines
 * (such as XNNPACK CPU delegate creation) through console.error.
 * Returns true only for those known benign informational lines so real errors
 * are never suppressed.
 */
export function isBenignTfliteInfoLog(args: unknown[]): boolean {
  if (args.length === 0) return false;
  const first = args[0];
  if (typeof first !== 'string') return false;
  const trimmed = first.trim();
  return (
    /^INFO:\s+Created TensorFlow Lite XNNPACK delegate for CPU\.?$/i.test(trimmed) ||
    /^INFO:\s+Created TensorFlow Lite .* delegate\b/i.test(trimmed) ||
    /^I\d{4}\s+\d{2}:\d{2}:\d+\.\d+\s+\d+\s+/.test(trimmed)
  );
}

