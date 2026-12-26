"""Adaptive frame scheduling and camera hot-plug recovery for HandFlow (Stage 6).

Designed to keep laptop CPU and battery usage low during quiet background use:
- Ramps inference down cleanly when no hand is in view (24 -> 10 -> 5 FPS).
- Automatically backs off slightly if inference takes longer than target frame budget.
- Uses capped exponential backoff when recovering from disconnected webcams.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SchedulerConfig:
    active_fps: float = 24.0
    idle_fps: float = 10.0
    deep_idle_fps: float = 5.0
    idle_after_ms: int = 2000
    deep_idle_after_ms: int = 15000
    max_cpu_duty_ratio: float = 0.65


class AdaptiveFrameScheduler:
    """Computes ideal delay between webcam inference ticks based on activity and CPU time."""

    def __init__(self, config: SchedulerConfig = SchedulerConfig()) -> None:
        self._config = config
        self._last_hand_seen_ms: int = 0
        self._avg_inference_ms: float = 0.0
        self._samples: int = 0

    def record_inference(self, duration_ms: float, hand_present: bool, now_ms: int) -> None:
        safe_dur = max(0.0, duration_ms)
        if self._samples == 0:
            self._avg_inference_ms = safe_dur
        else:
            # Exponential moving average keeps adaptation smooth without oscillation.
            self._avg_inference_ms = 0.8 * self._avg_inference_ms + 0.2 * safe_dur
        self._samples += 1
        if hand_present:
            self._last_hand_seen_ms = now_ms

    @property
    def avg_inference_ms(self) -> float:
        return self._avg_inference_ms

    def target_fps(self, now_ms: int, *, paused: bool = False, hand_present: bool = False) -> float:
        if paused:
            return 0.0
        if hand_present:
            self._last_hand_seen_ms = now_ms
            base_fps = self._config.active_fps
        else:
            idle_ms = max(0, now_ms - self._last_hand_seen_ms)
            if idle_ms >= self._config.deep_idle_after_ms:
                base_fps = self._config.deep_idle_fps
            elif idle_ms >= self._config.idle_after_ms:
                base_fps = self._config.idle_fps
            else:
                base_fps = self._config.active_fps

        # Back off if the CPU is busy so inference never hogs more than max_cpu_duty_ratio.
        if self._avg_inference_ms > 0.0:
            budget_ms = self._avg_inference_ms / max(0.2, self._config.max_cpu_duty_ratio)
            cpu_safe_fps = 1000.0 / max(1.0, budget_ms)
            return max(3.0, min(base_fps, cpu_safe_fps))
        return base_fps

    def recommended_sleep_ms(self, now_ms: int, *, paused: bool = False, hand_present: bool = False) -> int:
        if paused:
            return 100
        fps = self.target_fps(now_ms, paused=False, hand_present=hand_present)
        if fps <= 0:
            return 100
        return max(16, min(250, int(round(1000.0 / fps))))


class CameraHealthMonitor:
    """Capped exponential backoff controller for webcam hot-plug / disconnect recovery."""

    def __init__(self, initial_backoff_ms: int = 1000, max_backoff_ms: int = 8000) -> None:
        self._initial = max(250, initial_backoff_ms)
        self._max = max(self._initial, max_backoff_ms)
        self._failures = 0
        self._next_retry_ms = 0

    @property
    def consecutive_failures(self) -> int:
        return self._failures

    def record_success(self) -> None:
        self._failures = 0
        self._next_retry_ms = 0

    def record_failure(self, now_ms: int) -> int:
        self._failures += 1
        delay = min(self._max, self._initial * (2 ** min(self._failures - 1, 6)))
        self._next_retry_ms = now_ms + delay
        return delay

    def should_retry(self, now_ms: int) -> bool:
        return self._failures > 0 and now_ms >= self._next_retry_ms


def get_process_rss_mb() -> float:
    """Return current process resident memory in MB (best-effort, zero extra dependencies)."""
    try:
        import resource  # POSIX / Linux

        usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        # Linux reports kilobytes.
        return round(usage / 1024.0, 2)
    except Exception:
        return 0.0
