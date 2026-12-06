/**
 * External mutable simulation clock store so Three.js useFrame animates at 60 FPS
 * with ZERO per-frame React state re-renders (§38).
 */

type Listener = () => void;

const MIN_EPOCH_MS = Date.parse('1700-01-01T00:00:00Z');
const MAX_EPOCH_MS = Date.parse('2200-01-01T00:00:00Z');

class SimulationClockStore {
  private epochMs: number = Date.now();
  private playing = false;
  private speedDaysPerSec = 10;
  private lastNotifyMs = 0;
  private readonly listeners = new Set<Listener>();

  getEpochMs(): number {
    return this.epochMs;
  }

  getEpochDate(): Date {
    return new Date(this.epochMs);
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getSpeedDaysPerSec(): number {
    return this.speedDaysPerSec;
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.notifyImmediate();
  }

  setSpeedDaysPerSec(daysPerSec: number): void {
    this.speedDaysPerSec = daysPerSec;
    this.notifyImmediate();
  }

  setEpochMs(ms: number): void {
    this.epochMs = Math.max(MIN_EPOCH_MS, Math.min(MAX_EPOCH_MS, ms));
    this.notifyImmediate();
  }

  resetToNow(): void {
    this.epochMs = Date.now();
    this.playing = false;
    this.notifyImmediate();
  }

  /** Called inside R3F useFrame; throttles UI listeners to ~5 Hz to avoid React thrash. */
  advanceFrame(deltaSeconds: number): number {
    if (!this.playing) return this.epochMs;
    const clampedDelta = Math.min(deltaSeconds, 0.1);
    const next = this.epochMs + clampedDelta * this.speedDaysPerSec * 86_400_000;
    this.epochMs = Math.max(MIN_EPOCH_MS, Math.min(MAX_EPOCH_MS, next));
    const now = performance.now();
    if (now - this.lastNotifyMs >= 200) {
      this.lastNotifyMs = now;
      for (const fn of this.listeners) fn();
    }
    return this.epochMs;
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private notifyImmediate(): void {
    this.lastNotifyMs = performance.now();
    for (const fn of this.listeners) fn();
  }
}

export const simulationClock = new SimulationClockStore();
