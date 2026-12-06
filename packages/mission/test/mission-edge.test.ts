import { describe, expect, it } from 'vitest';
import {
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  computeTsiolkovskyMass,
  evaluateHumanSurvivalScenario,
  getMissionEvidenceGraph,
  propagateKeplerUniversalKm,
  solveLambertUniversalKm,
  traceEvidenceGraphImpact,
  validateMissionCapability,
} from '../src/index.js';
import { GM_KM3_S2 } from '@terrabeyond/domain';

describe('Mission edge branches & error guards', () => {
  it('covers human survival across Mars, Moon, Earth, Jupiter, and Uranus', () => {
    for (const dest of ['mars', 'moon', 'earth', 'jupiter', 'uranus']) {
      const res = evaluateHumanSurvivalScenario({
        destinationBodyId: dest,
        crewSize: 6,
        missionDurationDays: 365.25,
        waterRecyclingEfficiency: 0.9,
        oxygenRecyclingEfficiency: 0.85,
        habitatShieldingGcm2: 15,
      });
      expect(res.totalConsumablesNetKg).toBeGreaterThan(0);
      if (dest === 'jupiter') {
        expect(res.estimatedGcrDoseSv).toBeNull();
      } else {
        expect(res.estimatedGcrDoseSv).toBeGreaterThan(0);
      }
    }
  });

  it('covers Earth-Moon geocentric Hohmann, invalid bodies, and retrograde Lambert', () => {
    const moonH = computeHohmannTransfer('earth', 'moon', new Date('2026-11-01T00:00:00Z'), {
      ispSeconds: 450,
      dryMassKg: 15000,
    });
    expect(moonH.isLaunchWindowAligned).toBe(true);
    expect(moonH.transferTimeDays).toBeLessThan(6);

    expect(() =>
      computeHohmannTransfer('mars', 'mars', new Date('2026-11-01T00:00:00Z'), {
        ispSeconds: 380,
        dryMassKg: 1000,
      }),
    ).toThrow();
    expect(() =>
      computeLambertMissionTransfer(
        'earth',
        'moon',
        new Date('2026-11-01T00:00:00Z'),
        new Date('2026-12-01T00:00:00Z'),
        { ispSeconds: 380, dryMassKg: 1000 },
      ),
    ).toThrow();
    expect(() =>
      computeLambertMissionTransfer(
        'earth',
        'mars',
        new Date('2026-11-01T00:00:00Z'),
        new Date('2026-11-05T00:00:00Z'),
        { ispSeconds: 380, dryMassKg: 1000 },
      ),
    ).toThrow();

    expect(() => computeTsiolkovskyMass(-1, 300, 1000)).toThrow();
    expect(() => computeTsiolkovskyMass(1, 0, 1000)).toThrow();
    expect(() => computeTsiolkovskyMass(1, 300, 0)).toThrow();

    expect(validateMissionCapability('venus', 'crewed_surface').valid).toBe(false);
    expect(validateMissionCapability('venus', 'robotic_lander').valid).toBe(true);
  });

  it('covers Kepler zero-dt, hyperbolic universal propagation, and graph fallback', () => {
    const r0 = { x: 1.5e8, y: 0, z: 0 };
    const v0 = { x: 0, y: 45, z: 0 };
    expect(propagateKeplerUniversalKm(r0, v0, 0, GM_KM3_S2.sun).rKm).toEqual(r0);
    const hyp = propagateKeplerUniversalKm(r0, v0, 86400 * 30, GM_KM3_S2.sun);
    expect(Math.hypot(hyp.rKm.x, hyp.rKm.y, hyp.rKm.z)).toBeGreaterThan(1.5e8);

    // Solve Lambert retrograde branch as well
    const retro = solveLambertUniversalKm(
      { x: 1.5e8, y: 0, z: 0 },
      { x: 0, y: 2.2e8, z: 1e6 },
      200 * 86400,
      GM_KM3_S2.sun,
      false,
    );
    expect(Number.isFinite(retro.v1KmS.x)).toBe(true);

    const unknownTrace = traceEvidenceGraphImpact(getMissionEvidenceGraph('pluto'), 'nonexistent');
    expect(unknownTrace.sensitivitySummary).toContain('Node not found');
  });
});
