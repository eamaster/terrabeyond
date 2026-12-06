import { describe, expect, it } from 'vitest';
import {
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  computeMarsIceOverburdenSensitivity,
  computeTsiolkovskyMass,
  evaluateHumanSurvivalScenario,
  getMissionEvidenceGraph,
  getResourcesForBody,
  traceEvidenceGraphImpact,
  validateMissionCapability,
} from '../src/index.js';

describe('@terrabeyond/mission astrodynamics, survival, resources, and evidence graph', () => {
  it('computes classic Earth->Mars Hohmann transfer (~259 days, ~5.59 km/s heliocentric dv)', () => {
    const h = computeHohmannTransfer('earth', 'mars', new Date('2026-10-15T00:00:00Z'), {
      ispSeconds: 380,
      dryMassKg: 25000,
    });
    expect(h.transferTimeDays).toBeCloseTo(258.9, 0);
    expect(h.totalHeliocentricDeltaVKmS).toBeGreaterThan(5.4);
    expect(h.totalHeliocentricDeltaVKmS).toBeLessThan(5.8);
    expect(h.propellantMassKg).toBeGreaterThan(0);
  });

  it('solves 3D heliocentric Lambert transfer Earth->Mars with small endpoint residual', () => {
    const lambert = computeLambertMissionTransfer(
      'earth',
      'mars',
      new Date('2026-11-01T00:00:00Z'),
      new Date('2027-05-30T00:00:00Z'),
      { ispSeconds: 380, dryMassKg: 25000 },
    );
    expect(lambert.converged).toBe(true);
    expect(lambert.endpointPositionResidualAu).toBeLessThan(1e-4);
    expect(lambert.trajectoryEclipticAu.length).toBe(129);
    expect(lambert.c3DepartureKm2S2).toBeGreaterThan(5);
    expect(lambert.c3DepartureKm2S2).toBeLessThan(40);
    expect(lambert.oneWayLightTimeMaxSec).toBeGreaterThan(lambert.oneWayLightTimeMinSec);
  });

  it('disables surface landing on gas/ice giants and Sun', () => {
    for (const id of ['jupiter', 'saturn', 'uranus', 'neptune', 'sun']) {
      expect(validateMissionCapability(id, 'crewed_surface').valid).toBe(false);
      expect(validateMissionCapability(id, 'robotic_lander').valid).toBe(false);
      expect(validateMissionCapability(id, 'orbiter').valid).toBe(true);
    }
  });

  it('computes Tsiolkovsky mass conservation, BVAD consumables, resources, and evidence graph traversal', () => {
    const { propellantMassKg, wetMassKg } = computeTsiolkovskyMass(4.0, 450, 10000);
    expect(wetMassKg).toBeCloseTo(10000 + propellantMassKg, 6);

    const bvad = evaluateHumanSurvivalScenario({
      destinationBodyId: 'mars',
      crewSize: 4,
      missionDurationDays: 500,
      waterRecyclingEfficiency: 0.94,
      oxygenRecyclingEfficiency: 0.85,
      habitatShieldingGcm2: 20,
    });
    expect(bvad.dryFoodMassKg).toBeCloseTo(4 * 500 * 0.62, 6);
    expect(bvad.safetyDisclaimer).toContain('never fabricates human survival probabilities');

    expect(getResourcesForBody('moon').length).toBeGreaterThanOrEqual(2);
    const graph = getMissionEvidenceGraph('mars');
    const trace = traceEvidenceGraphImpact(graph, 'unc-overburden-depth');
    expect(trace.downstreamNodeIds).toContain('obj-mars-return');
    expect(computeMarsIceOverburdenSensitivity(10).estimatedExtractionPowerKwe).toBeGreaterThan(
      computeMarsIceOverburdenSensitivity(1).estimatedExtractionPowerKwe,
    );
  });
});
