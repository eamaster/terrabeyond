import { describe, expect, it } from 'vitest';
import {
  ALL_CELESTIAL_BODIES,
  SOLAR_CONSTANT_1AU_W_M2,
  SpacecraftSubsystemCategorySchema,
  STEFAN_BOLTZMANN_W_M2_K4,
} from '@terrabeyond/domain';
import {
  buildMissionPhases,
  buildSpacecraftFromModules,
  compareDesignAlternatives,
  computeCanonicalMassBudget,
  computeCommunicationsLinkBudget,
  computePowerAndEnergyBudget,
  computeThermalBudget,
  createDefaultMissionScenario,
  evaluateMissionImpactAssessment,
  getComponentsByCategory,
  getTechnologyById,
  MODEL_CREDIBILITY_RECORDS,
  runDeterministicMissionSimulation,
  SPACECRAFT_COMPONENTS,
  SPACECRAFT_TECHNOLOGIES,
  validateSpacecraftDependencies,
} from '../src/index.js';

describe('V3.0/V3.1 Spacecraft Catalog, Credibility & Dependency Engine', () => {
  it('validates every catalog component technology cross-reference & covers all 13 subsystem categories', () => {
    expect(SPACECRAFT_TECHNOLOGIES.length).toBeGreaterThanOrEqual(10);
    expect(SPACECRAFT_COMPONENTS.length).toBeGreaterThanOrEqual(15);
    expect(MODEL_CREDIBILITY_RECORDS.length).toBeGreaterThanOrEqual(4);

    for (const comp of SPACECRAFT_COMPONENTS) {
      expect(getTechnologyById(comp.technologyId)).not.toBeNull();
      expect(comp.isFlightQualifiedHardware).toBe(false);
    }

    for (const cat of SpacecraftSubsystemCategorySchema.options) {
      expect(getComponentsByCategory(cat).length).toBeGreaterThanOrEqual(1);
    }

    for (const rec of MODEL_CREDIBILITY_RECORDS) {
      expect(rec.formalComplianceClaim).toBe('unaccredited_open_source_research_software');
    }
  });

  it('rejects unknown components, missing core categories, incompatible technologies, and underpowered SEP', () => {
    const base = createDefaultMissionScenario('mars', 'orbiter');
    const broken = {
      ...base,
      spacecraft: {
        ...base.spacecraft,
        modules: [
          { componentId: 'comp-unknown-xyz', quantity: 1, enabled: true },
          { componentId: 'comp-prop-methalox', quantity: 1, enabled: true },
          { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true },
        ],
      },
    };

    const constraints = validateSpacecraftDependencies(broken);
    expect(constraints.some((c) => c.id === 'dep-unknown-comp-unknown-xyz')).toBe(true);
    expect(constraints.some((c) => c.id === 'dep-core-command_navigation')).toBe(true);
    expect(constraints.some((c) => c.id.startsWith('dep-incompat-'))).toBe(true);
  });

  it('flags crewed missions lacking habitat, ECLSS, or storm shelter and excessive crew capacity', () => {
    const base = createDefaultMissionScenario('mars', 'orbiter');
    const badCrew = {
      ...base,
      crewSize: 6,
      missionClass: 'crewed_surface' as const,
    };
    const constraints = validateSpacecraftDependencies(badCrew);
    expect(constraints.some((c) => c.id === 'dep-crewed-crew_habitat')).toBe(true);
    expect(constraints.some((c) => c.id === 'dep-crewed-life_support')).toBe(true);
    expect(constraints.some((c) => c.id === 'dep-crewed-radiation_protection')).toBe(true);
    expect(constraints.some((c) => c.id === 'dep-crew-capacity')).toBe(true);
  });

  it('flags SEP low-thrust and unsupported planetary targets explicitly without fabricating solutions', () => {
    const scenario = createDefaultMissionScenario('mars', 'orbiter');
    const sepModules = scenario.spacecraft.modules.map((m) =>
      m.componentId === 'comp-prop-hypergolic'
        ? { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true }
        : m,
    );
    const sepConfig = buildSpacecraftFromModules('sep-test', 'SEP Test', sepModules);
    const sepScenario = { ...scenario, spacecraft: sepConfig };

    const sepSim = runDeterministicMissionSimulation(sepScenario, { maxSteps: 24 });
    expect(sepSim.massBudget.isComplete).toBe(false);
    expect(sepSim.massBudget.propellantMassKg).toBeNull();
    expect(sepSim.massBudget.wetMassTotalKg).toBeNull();
    expect(sepSim.constraints.some((c) => c.state === 'unsupported')).toBe(true);

    const jupCrewed = {
      ...createDefaultMissionScenario('jupiter', 'flyby'),
      missionClass: 'crewed_surface' as const,
      crewSize: 2,
    };
    const jupConstraints = validateSpacecraftDependencies(jupCrewed);
    expect(
      jupConstraints.some(
        (c) => c.id === 'mission-capability-unsupported' && c.state === 'unsupported',
      ),
    ).toBe(true);
  });

  it('rejects SEP lacking 5,000 W 1-AU solar power bus', () => {
    const base = createDefaultMissionScenario('mars', 'orbiter');
    const underpoweredMods = [
      { componentId: 'comp-cmd-avionics', quantity: 1, enabled: true },
      { componentId: 'comp-struct-truss', quantity: 1, enabled: true },
      { componentId: 'comp-comms-xka-hga', quantity: 1, enabled: true },
      { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true },
      { componentId: 'comp-tanks-storable', quantity: 1, enabled: true },
      { componentId: 'comp-pwr-mmrtg', quantity: 1, enabled: true },
      { componentId: 'comp-batt-liion', quantity: 1, enabled: true },
      { componentId: 'comp-therm-radiators', quantity: 1, enabled: true },
    ];
    const cfg = buildSpacecraftFromModules('sep-under', 'SEP Underpowered', underpoweredMods);
    const res = validateSpacecraftDependencies({ ...base, spacecraft: cfg });
    expect(res.some((c) => c.id === 'dep-sep-power' && c.state === 'unsatisfied')).toBe(true);
  });
});

describe('V3.0/V3.1 Subsystem Physics, Conservation & Phase Invariants', () => {
  it('enforces inverse-square solar flux (1 AU, Mars, Jupiter) and daily eclipse battery conservation', () => {
    const scenario = createDefaultMissionScenario('mars', 'orbiter');
    const p1 = computePowerAndEnergyBudget(scenario, 1.0, 0);
    const p2 = computePowerAndEnergyBudget(scenario, 2.0, 0);
    const pJup = computePowerAndEnergyBudget(scenario, 5.2, 0);

    expect(p1.solarFluxWM2).toBeCloseTo(SOLAR_CONSTANT_1AU_W_M2, 6);
    expect(p2.solarFluxWM2 / p1.solarFluxWM2).toBeCloseTo(0.25, 6);
    expect(pJup.solarFluxWM2).toBeCloseTo(SOLAR_CONSTANT_1AU_W_M2 / (5.2 * 5.2), 3);

    const mmrtgMods = scenario.spacecraft.modules.map((m) =>
      m.componentId === 'comp-pwr-solar-rosa'
        ? { componentId: 'comp-pwr-mmrtg', quantity: 2, enabled: true }
        : m,
    );
    const mmrtgScenario = {
      ...scenario,
      spacecraft: buildSpacecraftFromModules('mmrtg', 'MMRTG Bus', mmrtgMods),
    };
    const mm1 = computePowerAndEnergyBudget(mmrtgScenario, 1.0, 0);
    const mm5 = computePowerAndEnergyBudget(mmrtgScenario, 5.2, 0);
    expect(mm1.auxiliaryNuclearGenerationW).toBe(440);
    expect(mm5.auxiliaryNuclearGenerationW).toBe(440);
  });

  it('evaluates Stefan-Boltzmann radiative rejection and Friis X/Ka-band free-space path loss', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const thermal = computeThermalBudget(scenario, 1.0);
    const expectedRad =
      scenario.spacecraft.thermal.emissivity *
      STEFAN_BOLTZMANN_W_M2_K4 *
      scenario.spacecraft.thermal.radiatorAreaM2 *
      Math.pow(scenario.spacecraft.thermal.radiatorTempK, 4);
    expect(thermal.radiativeRejectionCapacityW).toBeCloseTo(expectedRad, 3);
    expect(thermal.state).toBe('satisfied_within_model');

    const link = computeCommunicationsLinkBudget('Ka', 420, 3.0, 225_000_000);
    expect(link.oneWayLightTimeSec).toBeCloseTo(225_000_000 / 299792.458, 2);
    expect(link.freeSpacePathLossDb).toBeGreaterThan(260);
  });

  it('maintains mutually exclusive mass buckets with conservation residual < 1e-6 kg and contiguous phases', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 60 });

    expect(sim.lifecycle).toBe('completed');
    expect(sim.massBudget.isComplete).toBe(true);
    expect(sim.massBudget.conservationResidualKg).not.toBeNull();
    expect(sim.massBudget.conservationResidualKg!).toBeLessThan(1e-6);

    const phases = buildMissionPhases(scenario);
    for (let i = 1; i < phases.length; i++) {
      expect(phases[i]!.startDay).toBeCloseTo(phases[i - 1]!.endDay, 9);
    }
    expect(phases[phases.length - 1]!.endDay).toBeCloseTo(
      sim.consumablesBudget.totalMissionDays,
      9,
    );

    const bodyCheck = ALL_CELESTIAL_BODIES.find((b) => b.id === 'mars');
    expect(bodyCheck).toBeDefined();
  });

  it('handles uncrewed vs crewed consumables cleanly and keeps Jovian surface radiation null/unknown', () => {
    const uncrewed = createDefaultMissionScenario('mars', 'orbiter');
    const uncrewedSim = runDeterministicMissionSimulation(uncrewed, { maxSteps: 30 });
    expect(uncrewedSim.consumablesBudget.applicable).toBe(false);
    expect(uncrewedSim.consumablesBudget.state).toBe('not_applicable');
    expect(uncrewedSim.consumablesBudget.totalConsumablesKg).toBe(0);

    const crewed = createDefaultMissionScenario('mars', 'crewed_surface');
    const crewedSim = runDeterministicMissionSimulation(crewed, { maxSteps: 30 });
    expect(crewedSim.consumablesBudget.applicable).toBe(true);
    expect(crewedSim.consumablesBudget.totalConsumablesKg).toBeGreaterThan(1000);
    expect(crewedSim.consumablesBudget.estimatedTotalGcrSv).toBeGreaterThan(0);

    const baseMass = computeCanonicalMassBudget(crewed, 7.0, 5000);
    expect(baseMass.wetMassTotalKg).toBeGreaterThan(baseMass.dryMassTotalKg);
  });

  it('is strictly deterministic on replay, respects AbortSignal cancellation, and rejects invalid inputs', () => {
    const scenario = createDefaultMissionScenario('moon', 'crewed_surface');
    const r1 = runDeterministicMissionSimulation(scenario, { maxSteps: 48 });
    const r2 = runDeterministicMissionSimulation(scenario, { maxSteps: 48 });

    expect(r1.lifecycle).toBe('completed');
    expect(r1.deterministicSeed).toBe(r2.deterministicSeed);
    expect(r1.samples).toEqual(r2.samples);

    // Non-increasing remaining consumables along samples
    for (let i = 1; i < r1.samples.length; i++) {
      expect(r1.samples[i]!.remainingConsumablesKg).toBeLessThanOrEqual(
        r1.samples[i - 1]!.remainingConsumablesKg + 1e-9,
      );
      expect(r1.samples[i]!.remainingSpacecraftMassKg).toBeGreaterThan(0);
    }

    // AbortSignal cancellation
    const controller = new AbortController();
    controller.abort();
    const cancelled = runDeterministicMissionSimulation(scenario, { signal: controller.signal });
    expect(cancelled.lifecycle).toBe('cancelled');

    // Invalid scenario rejection
    const invalid = runDeterministicMissionSimulation({ ...scenario, outboundTransitDays: -5 });
    expect(invalid.lifecycle).toBe('invalid');
    expect(invalid.errors.length).toBeGreaterThan(0);
  });

  it('generates observation links, 3 sensitivity sweeps, 9 contingencies, and exact Pareto optimality', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 30 });
    const impact = evaluateMissionImpactAssessment(scenario, sim);

    expect(impact.engineeringLinks.length).toBeGreaterThanOrEqual(3);
    expect(impact.sensitivitySweeps.length).toBe(3);
    expect(impact.contingencyResults.length).toBe(9);
    for (const c of impact.contingencyResults) {
      expect(c.assumptionDisclosure.length).toBeGreaterThan(10);
    }

    const altA = {
      id: 'a',
      label: 'Light Fast',
      savedAtUtc: '2026-12-06T00:00:00Z',
      scenario,
      wetMassKg: 90_000,
      propellantMassKg: 50_000,
      consumablesKg: 8_000,
      totalMissionDays: 600,
      minPowerMarginW: 1000,
      highestMaturityWarningLevel: 'under_development' as const,
      unsatisfiedConstraintCount: 0,
      unsupportedOrUnknownCount: 0,
      isParetoOptimalMassVsDuration: false,
    };
    const altB = {
      ...altA,
      id: 'b',
      label: 'Dominated Heavy Slow',
      wetMassKg: 120_000,
      totalMissionDays: 800,
    };
    const altC = {
      ...altA,
      id: 'c',
      label: 'UltraLight Slow',
      wetMassKg: 75_000,
      totalMissionDays: 950,
    };
    const altD = {
      ...altA,
      id: 'd',
      label: 'Incomplete',
      wetMassKg: null,
      unsupportedOrUnknownCount: 1,
    };

    const ranked = compareDesignAlternatives([altA, altB, altC, altD]);
    expect(ranked.find((a) => a.id === 'a')?.isParetoOptimalMassVsDuration).toBe(true);
    expect(ranked.find((a) => a.id === 'b')?.isParetoOptimalMassVsDuration).toBe(false);
    expect(ranked.find((a) => a.id === 'c')?.isParetoOptimalMassVsDuration).toBe(true);
    expect(ranked.find((a) => a.id === 'd')?.isParetoOptimalMassVsDuration).toBe(false);
  });
});
