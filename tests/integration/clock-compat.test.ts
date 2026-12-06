import { describe, expect, it, vi } from 'vitest';
import { Clock } from '../../apps/web/src/services/threeClockCompat.js';

describe('threeClockCompat Clock (THREE.Timer adapter)', () => {
  it('implements THREE.Clock timing API without emitting THREE.Clock deprecation warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const clock = new Clock();
      expect(clock.autoStart).toBe(true);
      expect(clock.running).toBe(false);

      // First getDelta auto-starts and returns 0
      expect(clock.getDelta()).toBe(0);
      expect(clock.running).toBe(true);

      // Subsequent delta returns non-negative finite seconds & advances elapsedTime
      const d = clock.getDelta();
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(clock.getElapsedTime()).toBeGreaterThanOrEqual(0);

      // External reset compatible with @react-three/fiber setFrameloop
      clock.stop();
      clock.elapsedTime = 0;
      expect(clock.running).toBe(false);
      expect(clock.autoStart).toBe(false);
      clock.start();
      expect(clock.running).toBe(true);

      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
