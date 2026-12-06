import { Timer } from 'three';

export * from 'three';

/**
 * Drop-in `THREE.Clock` replacement backed by `THREE.Timer` (`r183+`) so third-party
 * dependencies such as `@react-three/fiber` avoid `THREE.Clock` deprecation warnings
 * without altering timing semantics or mutating console output.
 */
export class Clock {
  autoStart: boolean;
  startTime = 0;
  oldTime = 0;
  elapsedTime = 0;
  running = false;
  private timer: Timer;

  constructor(autoStart = true) {
    this.autoStart = autoStart;
    this.timer = new Timer();
  }

  start(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.timer = new Timer();
    this.startTime = now;
    this.oldTime = now;
    this.elapsedTime = 0;
    this.running = true;
  }

  stop(): void {
    this.getElapsedTime();
    this.running = false;
    this.autoStart = false;
  }

  getElapsedTime(): number {
    this.getDelta();
    return this.elapsedTime;
  }

  getDelta(): number {
    let diff = 0;
    if (this.autoStart && !this.running) {
      this.start();
      return 0;
    }
    if (this.running) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.timer.update(now);
      diff = this.timer.getDelta();
      this.oldTime = now;
      this.elapsedTime += diff;
    }
    return diff;
  }
}
