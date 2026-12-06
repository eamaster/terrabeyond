import { describe, expect, it } from 'vitest';
import fixture from '../../../benchmarks/fixtures/jpl-horizons-de441.json' with { type: 'json' };
import { computeHeliocentricStateEqj } from '../src/index.js';

function angularErrorArcmin(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  const na = Math.hypot(a.x, a.y, a.z);
  const nb = Math.hypot(b.x, b.y, b.z);
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (na * nb);
  const clamped = Math.max(-1, Math.min(1, dot));
  const rad = Math.acos(clamped);
  return ((rad * 180) / Math.PI) * 60;
}

describe('JPL Horizons DE441 astronomical benchmark', () => {
  it('matches all 40 reference heliocentric state vectors within documented tolerances', () => {
    expect(fixture.records.length).toBe(40);
    for (const rec of fixture.records) {
      const calc = computeHeliocentricStateEqj(rec.bodyId, new Date(rec.epochUtc));
      const angArcmin = angularErrorArcmin(calc.positionAu, rec.positionEqjAu);
      const rCalc = Math.hypot(calc.positionAu.x, calc.positionAu.y, calc.positionAu.z);
      const rRef = Math.hypot(rec.positionEqjAu.x, rec.positionEqjAu.y, rec.positionEqjAu.z);
      const relDistErr = Math.abs(rCalc - rRef) / rRef;

      // Documented tolerance: <= 2.0 arcmin heliocentric angle & <= 5e-4 relative distance
      // (accounts for UTC-vs-TDB ~69s offset + VSOP87/DE405 vs DE441)
      expect(angArcmin, `${rec.bodyId} @ ${rec.epochUtc} angle error`).toBeLessThan(2.0);
      expect(relDistErr, `${rec.bodyId} @ ${rec.epochUtc} dist error`).toBeLessThan(5e-4);
    }
  });
});
