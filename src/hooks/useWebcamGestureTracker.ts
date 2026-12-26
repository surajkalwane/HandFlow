import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HAND_CONNECTIONS,
  isBenignTfliteInfoLog,
  selectPrimaryHandDetection,
  toHandFrameInput,
  type RawHandDetection,
} from '../engine/mediapipeAdapter';
import type { HandFrameInput, HandPose } from '../types/handflow';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

let tfliteFilterRefCount = 0;
let originalConsoleError: typeof console.error | null = null;

function retainTfliteInfoFilter() {
  if (tfliteFilterRefCount === 0) {
    originalConsoleError = console.error;
    const saved = originalConsoleError;
    console.error = (...args: unknown[]) => {
      if (isBenignTfliteInfoLog(args)) {
        console.info(...args);
        return;
      }
      saved(...args);
    };
  }
  tfliteFilterRefCount += 1;
}

function releaseTfliteInfoFilter() {
  if (tfliteFilterRefCount <= 0) return;
  tfliteFilterRefCount -= 1;
  if (tfliteFilterRefCount === 0 && originalConsoleError) {
    console.error = originalConsoleError;
    originalConsoleError = null;
  }
}

export type TrackerStatus = 'off' | 'loading_camera' | 'loading_model' | 'live' | 'error';

export interface LiveHandSummary {
  handPresent: boolean;
  pose: HandPose;
  confidence: number;
  visibility: number;
  handedness: 'Left' | 'Right' | null;
  x: number;
  y: number;
}

interface UseWebcamGestureTrackerOptions {
  resolution: '480x270' | '640x360' | '960x540';
  mirror: boolean;
  preferredHand: 'Right' | 'Left' | 'Either';
  paused: boolean;
  stateColor: string;
  machineState: string;
  holdProgress: number;
  onFrame: (frame: HandFrameInput) => void;
  onCameraAvailabilityChange: (available: boolean, error?: string) => void;
}

export function useWebcamGestureTracker({
  resolution,
  mirror,
  preferredHand,
  paused,
  stateColor,
  machineState,
  holdProgress,
  onFrame,
  onCameraAvailabilityChange,
}: UseWebcamGestureTrackerOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognizerRef = useRef<GestureRecognizer | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastInferenceMsRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const lastFrameSentRef = useRef(0);
  const activeSessionRef = useRef(false);
  const trailRef = useRef<Array<{ x: number; y: number; t: number }>>([]);

  const onFrameRef = useRef(onFrame);
  const mirrorRef = useRef(mirror);
  const preferredHandRef = useRef(preferredHand);
  const stateColorRef = useRef(stateColor);
  const machineStateRef = useRef(machineState);
  const holdProgressRef = useRef(holdProgress);
  const onAvailRef = useRef(onCameraAvailabilityChange);

  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);
  useEffect(() => {
    mirrorRef.current = mirror;
  }, [mirror]);
  useEffect(() => {
    preferredHandRef.current = preferredHand;
  }, [preferredHand]);
  useEffect(() => {
    stateColorRef.current = stateColor;
  }, [stateColor]);
  useEffect(() => {
    machineStateRef.current = machineState;
  }, [machineState]);
  useEffect(() => {
    holdProgressRef.current = holdProgress;
  }, [holdProgress]);
  useEffect(() => {
    onAvailRef.current = onCameraAvailabilityChange;
  }, [onCameraAvailabilityChange]);

  const [status, setStatus] = useState<TrackerStatus>('off');
  const [error, setError] = useState('');
  const [liveHand, setLiveHand] = useState<LiveHandSummary>({
    handPresent: false,
    pose: 'None',
    confidence: 0,
    visibility: 0,
    handedness: null,
    x: 0.5,
    y: 0.5,
  });

  const stop = useCallback(() => {
    activeSessionRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    trailRef.current = [];
    setLiveHand({
      handPresent: false,
      pose: 'None',
      confidence: 0,
      visibility: 0,
      handedness: null,
      x: 0.5,
      y: 0.5,
    });
    setStatus('off');
  }, []);

  const filterHeldRef = useRef(false);

  const ensureRecognizer = useCallback(async () => {
    if (recognizerRef.current) return recognizerRef.current;

    if (!filterHeldRef.current) {
      retainTfliteInfoFilter();
      filterHeldRef.current = true;
    }

    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      try {
        const gpuRec = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
        recognizerRef.current = gpuRec;
        return gpuRec;
      } catch {
        const cpuRec = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
        recognizerRef.current = cpuRec;
        return cpuRec;
      }
    } catch (err) {
      if (filterHeldRef.current) {
        releaseTfliteInfoFilter();
        filterHeldRef.current = false;
      }
      throw err;
    }
  }, []);

  const drawLandmarks = useCallback((detection: RawHandDetection | null, w: number, h: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (!detection || !detection.landmarks.length) {
      trailRef.current = [];
      return;
    }
    const pts = detection.landmarks.map((lm) => ({
      x: (mirrorRef.current ? 1 - lm.x : lm.x) * w,
      y: lm.y * h,
    }));

    // Compute palm center in canvas pixels for trail & progress ring.
    const palmIdx = [0, 5, 9, 13, 17];
    let pcx = 0;
    let pcy = 0;
    let count = 0;
    for (const idx of palmIdx) {
      if (pts[idx]) {
        pcx += pts[idx].x;
        pcy += pts[idx].y;
        count += 1;
      }
    }
    const palmX = count > 0 ? pcx / count : pts[0].x;
    const palmY = count > 0 ? pcy / count : pts[0].y;
    const now = performance.now();
    trailRef.current.push({ x: palmX, y: palmY, t: now });
    trailRef.current = trailRef.current.filter((p) => now - p.t <= 550);

    const color = stateColorRef.current;
    const trail = trailRef.current;
    if (trail.length > 1) {
      for (let i = 1; i < trail.length; i += 1) {
        const age = (now - trail[i].t) / 550;
        const alpha = Math.max(0.1, 1 - age);
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha * 0.7;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Draw hold-to-arm progress ring or solid Ready halo around the palm center.
    const isArmed = machineStateRef.current === 'Ready';
    const progress = Math.max(0, Math.min(1, holdProgressRef.current));
    if (isArmed) {
      ctx.beginPath();
      ctx.arc(palmX, palmY, 26, 0, Math.PI * 2);
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (progress > 0.05) {
      ctx.beginPath();
      ctx.arc(palmX, palmY, 26, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(palmX, palmY, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    for (const [a, b] of HAND_CONNECTIONS) {
      if (pts[a] && pts[b]) {
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
    }

    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      ctx.beginPath();
      ctx.arc(p.x, p.y, i === 0 ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? color : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = i === 0 ? '#FFFFFF' : '#111318';
      ctx.stroke();
    }
  }, []);

  const start = useCallback(async () => {
    stop();
    setError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'This browser does not expose local webcam access. Try Chrome/Edge or use the Hand simulator.';
      setError(msg);
      setStatus('error');
      onAvailRef.current(false, msg);
      return;
    }

    activeSessionRef.current = true;
    setStatus('loading_camera');

    let stream: MediaStream;
    try {
      const [width, height] = resolution.split('x').map(Number);
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: width }, height: { ideal: height }, facingMode: 'user' },
        audio: false,
      });
    } catch {
      if (!activeSessionRef.current) return;
      const msg =
        'Camera permission denied or webcam busy. Allow camera access in your browser/Windows settings, close Zoom or Teams, then click Retry.';
      setError(msg);
      setStatus('error');
      onAvailRef.current(false, msg);
      return;
    }

    if (!activeSessionRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        // Autoplay retry handled on user click
      }
    }

    setStatus('loading_model');
    try {
      await ensureRecognizer();
    } catch (err) {
      if (!activeSessionRef.current) return;
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      const msg = `Could not load the MediaPipe Tasks gesture model (gesture_recognizer.task)${detail}. Check your internet connection for the one-time download, then click Retry. You can also run handflow/app.py locally offline.`;
      setError(msg);
      setStatus('error');
      onAvailRef.current(false, msg);
      return;
    }

    if (!activeSessionRef.current) return;

    setStatus('live');
    onAvailRef.current(true);
    lastVideoTimeRef.current = -1;
    lastInferenceMsRef.current = 0;

    const loop = () => {
      if (!activeSessionRef.current) return;
      const video = videoRef.current;
      const recognizer = recognizerRef.current;
      const nowMs = performance.now();

      // Throttle to ~15 FPS for smooth low-CPU tracking on laptops.
      if (
        video &&
        recognizer &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        nowMs - lastInferenceMsRef.current >= 66 &&
        video.currentTime !== lastVideoTimeRef.current
      ) {
        lastInferenceMsRef.current = nowMs;
        lastVideoTimeRef.current = video.currentTime;

        try {
          const result = recognizer.recognizeForVideo(video, nowMs);
          const detections: RawHandDetection[] = (result.landmarks || []).map((lms, idx) => {
            const topGesture = result.gestures?.[idx]?.[0];
            const topHand = result.handedness?.[idx]?.[0];
            return {
              landmarks: lms,
              gestureName: topGesture?.categoryName || 'None',
              confidence: topGesture?.score ?? 0,
              handedness: topHand?.categoryName === 'Left' ? 'Left' : 'Right',
            };
          });

          const primary = selectPrimaryHandDetection(detections, preferredHandRef.current);
          drawLandmarks(primary, video.videoWidth, video.videoHeight);

          const frame = toHandFrameInput(primary, nowMs, mirrorRef.current);
          onFrameRef.current(frame);

          // Update React readout at ~6Hz to keep UI light and responsive.
          if (nowMs - lastFrameSentRef.current >= 160) {
            lastFrameSentRef.current = nowMs;
            setLiveHand({
              handPresent: frame.handPresent,
              pose: frame.pose,
              confidence: frame.confidence,
              visibility: frame.visibility,
              handedness: primary ? primary.handedness : null,
              x: frame.x,
              y: frame.y,
            });
          }
        } catch {
          // Ignore single transient frame error and continue loop.
        }
      }

      rafRef.current = window.requestAnimationFrame(loop);
    };

    rafRef.current = window.requestAnimationFrame(loop);
  }, [drawLandmarks, ensureRecognizer, resolution, stop]);

  useEffect(() => {
    if (paused && status === 'live') {
      stop();
    }
  }, [paused, status, stop]);

  useEffect(() => {
    return () => {
      stop();
      if (recognizerRef.current) {
        try {
          recognizerRef.current.close();
        } catch {
          // Ignore
        }
        recognizerRef.current = null;
      }
      if (filterHeldRef.current) {
        releaseTfliteInfoFilter();
        filterHeldRef.current = false;
      }
    };
  }, [stop]);

  return {
    videoRef,
    canvasRef,
    status,
    error,
    liveHand,
    start,
    stop,
  };
}
