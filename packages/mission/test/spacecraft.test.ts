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
  computeManoeuvreMassLedger,
  computePowerAndEnergyBudget,
  computeThermalBudget,
  createDefaultMissionScenario,
  evaluateMissionImpactAssessment,
  getComponentsByCategory,
  getTechnologyById,
  integrateBatteryStep,
  MODEL_CREDIBILITY_RECORDS,
  runDeterministicMissionSimulation,
  runDeterministicMissionSimulationAsync,
  SPACECRAFT_COMPONENTS,
  SPACECRAFT_TECHNOLOGIES,
  validateSpacecraftDependencies,
} from '../src/index.js';

describe('V3.0 Spacecraft Catalog, Credibility & Dependency Engine', () => {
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

  it('rejects unknown components, missing core categories, incompatible technologies, and mixed propulsion regimes', () => {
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

    // Hypergolic + SEP bypass regression check
    const mixedMods = base.spacecraft.modules.concat([
      { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true },
    ]);
    const mixedCfg = buildSpacecraftFromModules('mixed-prop', 'Mixed', mixedMods);
    expect(mixedCfg.propulsion.supportsImpulsiveHohmannLambert).toBe(false);
    const mixedDeps = validateSpacecraftDependencies({ ...base, spacecraft: mixedCfg });
    expect(mixedDeps.some((c) => c.id === 'dep-mixed-propulsion-regimes')).toBe(true);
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

  it('flags SEP low-thrust and gas-giant crewed surface targets as explicitly unsupported without fabricating closure', () => {
    const scenario = createDefaultMissionScenario('mars', 'orbiter');
    const sepModules = scenario.spacecraft.modules.map((m) =>
      m.componentId === 'comp-prop-hypergolic'
        ? { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true }
        : m,
    );
    const sepConfig = buildSpacecraftFromModules('sep-test', 'SEP Test', sepModules);
    const sepSim = runDeterministicMissionSimulation(
      { ...scenario, spacecraft: sepConfig },
      { maxSteps: 24 },
    );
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
});

describe('V3.0 Remediation Regressions: Astrodynamics, Manoeuvres, Power & Observations', () => {
  it('computes independent outbound & return trajectories, varies delta-v with return duration, and returns to configured departureBodyId', () => {
    const base = createDefaultMissionScenario('mars', 'crewed_surface');
    const fastReturn = { ...base, returnTransitDays: 180 };
    const slowReturn = { ...base, returnTransitDays: 310 };

    const simFast = runDeterministicMissionSimulation(fastReturn, { maxSteps: 48 });
    const simSlow = runDeterministicMissionSimulation(slowReturn, { maxSteps: 48 });

    expect(simFast.lifecycle).toBe('completed');
    expect(simSlow.lifecycle).toBe('completed');
    expect(simFast.manoeuvres.length).toBe(4);
    expect(simFast.massBudget.propellantMassKg).not.toBeCloseTo(
      simSlow.massBudget.propellantMassKg!,
      0,
    );
    expect(simFast.solverSettings.returnModel).toContain('Independent Return');

    // Non-Earth departure must return toward configured departureBodyId (Mars -> Venus -> Mars)
    const marsToVenus = {
      ...createDefaultMissionScenario('venus', 'orbiter'),
      departureBodyId: 'mars',
      destinationBodyId: 'venus',
      departureDateUtc: '2029-03-01',
      outboundTransitDays: 220,
      orbitalStayDays: 30,
      surfaceStayDays: 0,
      returnTransitDays: 220,
    };
    const mvSim = runDeterministicMissionSimulation(marsToVenus, { maxSteps: 48 });
    expect(mvSim.lifecycle).toBe('completed');
    const lastSample = mvSim.samples[mvSim.samples.length - 1]!;
    // Mars semi-major axis is ~1.52 AU, never clamped to 1.0 AU Earth!
    expect(lastSample.heliocentricDistanceAu).toBeGreaterThan(1.3);
  });

  it('rejects failed return trajectories cleanly without emitting fabricated telemetry samples or complete mass', () => {
    const base = createDefaultMissionScenario('mars', 'crewed_surface');
    // Return transit <= 10 days violates Lambert minimum duration and must fail honestly
    const brokenReturn = { ...base, returnTransitDays: 5 };
    const sim = runDeterministicMissionSimulation(brokenReturn, { maxSteps: 36 });

    expect(sim.lifecycle).toBe('failed');
    expect(sim.errors.some((e) => e.includes('Return'))).toBe(true);
    expect(sim.samples.length).toBe(0);
    expect(sim.massBudget.isComplete).toBe(false);
    expect(sim.massBudget.propellantMassKg).toBeNull();
  });

  it('derives velocity strictly from propagated velocityEclipticKmS vectors', () => {
    const scenario = createDefaultMissionScenario('mars', 'orbiter');
    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 48 });
    expect(sim.lifecycle).toBe('completed');
    for (const s of sim.samples) {
      const mag = Math.hypot(
        s.velocityEclipticKmS.x,
        s.velocityEclipticKmS.y,
        s.velocityEclipticKmS.z,
      );
      expect(s.velocityKmS).toBeCloseTo(mag, 8);
      expect(s.referenceFrame).toContain('ECLIPJ2000');
    }
  });

  it('maintains sequential manoeuvre mass ledger conservation < 1e-6 kg & phase duration conservation', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 60 });

    expect(sim.lifecycle).toBe('completed');
    expect(sim.massBudget.isComplete).toBe(true);
    expect(sim.massBudget.conservationResidualKg!).toBeLessThan(1e-6);
    expect(sim.massBudget.usablePropellantKg!).toBeGreaterThan(0);
    expect(sim.massBudget.reservePropellantKg!).toBeGreaterThan(0);
    expect(sim.massBudget.propellantMassKg).toBeCloseTo(
      sim.massBudget.usablePropellantKg! + sim.massBudget.reservePropellantKg!,
      6,
    );

    const phases = buildMissionPhases(scenario);
    for (let i = 1; i < phases.length; i++) {
      expect(phases[i]!.startDay).toBeCloseTo(phases[i - 1]!.endDay, 9);
    }
    expect(phases[phases.length - 1]!.endDay).toBeCloseTo(
      sim.consumablesBudget.totalMissionDays,
      9,
    );

    const ledgerTest = computeManoeuvreMassLedger(scenario, null, 1000);
    expect(ledgerTest.massBudget.isComplete).toBe(false);
  });

  it('enforces coupled daytime+eclipse energy conservation, detects negative daytime balance, battery depletion & unmet demand', () => {
    const scenario = createDefaultMissionScenario('mars', 'orbiter');
    const p1 = computePowerAndEnergyBudget(scenario, 1.0, 0);
    const p2 = computePowerAndEnergyBudget(scenario, 2.0, 0);
    const pJup = computePowerAndEnergyBudget(scenario, 5.2, 0);

    expect(p1.solarFluxWM2).toBeCloseTo(SOLAR_CONSTANT_1AU_W_M2, 6);
    expect(p2.solarFluxWM2 / p1.solarFluxWM2).toBeCloseTo(0.25, 6);
    expect(pJup.solarFluxWM2).toBeCloseTo(SOLAR_CONSTANT_1AU_W_M2 / (5.2 * 5.2), 3);

    // Negative daytime power step test: generation (500 W) < demand (1000 W) over 1 day
    const step = integrateBatteryStep({
      currentSocWh: 10_000,
      solarGenerationW: 500,
      auxiliaryNuclearGenerationW: 0,
      demandW: 1000,
      capacityWh: 24_000,
      reserveSocFloorWh: 4800,
      chargeEfficiency: 0.92,
      dischargeEfficiency: 0.9,
      eclipseHoursPerDay: 2,
      dtDays: 1,
    });
    expect(step.energyConservationResidualWh).toBeLessThan(1e-6);
    expect(step.nextSocWh).toBe(0);
    expect(step.unmetDemandWh).toBeGreaterThan(0);

    // Undersized solar/battery bus in simulator triggers unsatisfied energy-storage constraint
    const starvedScenario = {
      ...scenario,
      destinationBodyId: 'jupiter',
      eclipseDurationHoursPerDay: 8,
      outboundTransitDays: 900,
      orbitalStayDays: 90,
    };
    const starvedSim = runDeterministicMissionSimulation(starvedScenario, { maxSteps: 48 });
    expect(starvedSim.totalUnmetEnergyWh).toBeGreaterThan(0);
    expect(
      starvedSim.constraints.some(
        (c) => c.category === 'energy_storage' && c.state === 'unsatisfied',
      ),
    ).toBe(true);
    expect(starvedSim.worstStoragePowerBudget.unmetDemandWh).toBeGreaterThanOrEqual(0);
  });

  it('evaluates Stefan-Boltzmann thermal balance and keeps operational communications status unknown without input floors', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const thermal = computeThermalBudget(scenario, 1.0);
    const expectedRad =
      scenario.spacecraft.thermal.emissivity *
      STEFAN_BOLTZMANN_W_M2_K4 *
      scenario.spacecraft.thermal.radiatorAreaM2 *
      Math.pow(scenario.spacecraft.thermal.radiatorTempK, 4);
    expect(thermal.radiativeRejectionCapacityW).toBeCloseTo(expectedRad, 3);

    const link = computeCommunicationsLinkBudget('Ka', 420, 3.0, 500);
    expect(link.operationalLinkFeasibility).toBe('unknown');
    expect(link.receiverCapabilitiesStatus).toBe('unknown');
    expect(link.distanceKm).toBe(500); // Not silently clamped up to 1000 km
    expect(() => computeCommunicationsLinkBudget('Ka', 0, 3.0, 500)).toThrow(RangeError);

    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 30 });
    const commsConstraint = sim.constraints.find((c) => c.category === 'communications');
    expect(commsConstraint?.state).toBe('unknown');
  });

  it('supports cooperative async cancellation cleanly and reproduces identical replay states', async () => {
    const scenario = createDefaultMissionScenario('moon', 'crewed_surface');
    const r1 = runDeterministicMissionSimulation(scenario, { maxSteps: 48 });
    const r2 = runDeterministicMissionSimulation(scenario, { maxSteps: 48 });
    expect(r1.lifecycle).toBe('completed');
    expect(r1.runId).toBe(r2.runId);
    expect(r1.samples).toEqual(r2.samples);

    // Cooperative mid-run interruption via AbortSignal
    const controller = new AbortController();
    let ticks = 0;
    const asyncCancelled = await runDeterministicMissionSimulationAsync(scenario, {
      maxSteps: 180,
      signal: controller.signal,
      onProgress: () => {
        ticks += 1;
        if (ticks >= 2) controller.abort();
      },
    });
    expect(asyncCancelled.lifecycle).toBe('cancelled');
    expect(asyncCancelled.samples.length).toBe(0);

    // Default Mars crewed mission closes cleanly on conjunction window with realistic wet mass & zero unmet energy
    const defaultMars = runDeterministicMissionSimulation(
      createDefaultMissionScenario('mars', 'crewed_surface'),
      { maxSteps: 96 },
    );
    expect(defaultMars.lifecycle).toBe('completed');
    expect(defaultMars.massBudget.isComplete).toBe(true);
    expect(defaultMars.massBudget.wetMassTotalKg!).toBeGreaterThan(20_000);
    expect(defaultMars.massBudget.wetMassTotalKg!).toBeLessThan(1e7);
    expect(defaultMars.totalUnmetEnergyWh).toBe(0);
    expect(
      defaultMars.constraints.some(
        (c) => c.category === 'energy_storage' && c.state === 'satisfied_within_model',
      ),
    ).toBe(true);

    // Multi-day integrateBatteryStep steps daily cycles so normal eclipses do not collapse into mega-blackouts
    const multiDayStep = integrateBatteryStep({
      currentSocWh: 72_000,
      solarGenerationW: 15_000,
      auxiliaryNuclearGenerationW: 0,
      demandW: 11_585,
      capacityWh: 72_000,
      reserveSocFloorWh: 14_400,
      chargeEfficiency: 0.92,
      dischargeEfficiency: 0.9,
      eclipseHoursPerDay: 1.5,
      dtDays: 10,
    });
    expect(multiDayStep.energyConservationResidualWh).toBeLessThan(1e-6);
    expect(multiDayStep.unmetDemandWh).toBe(0);
    expect(multiDayStep.minSocWh).toBeGreaterThanOrEqual(14_400);

    // Invalid scenario rejected cleanly
    const invalid = runDeterministicMissionSimulation({ ...scenario, outboundTransitDays: -5 });
    expect(invalid.lifecycle).toBe('invalid');

    expect(ALL_CELESTIAL_BODIES.find((b) => b.id === 'mars')).toBeDefined();
    expect(computeCanonicalMassBudget(scenario, -1, 100).isComplete).toBe(false);
  });

  it('couples component quantity sensitivity mass+power, keeps unknown evidence honest, and requires >=2 eligible alternatives for Pareto', () => {
    const scenario = createDefaultMissionScenario('mars', 'crewed_surface');
    const sim = runDeterministicMissionSimulation(scenario, { maxSteps: 36 });
    const impact = evaluateMissionImpactAssessment(scenario, sim);

    // Verify component_quantity solar sweep updates BOTH wetMassKg AND minPowerMarginW!
    const wingSweep = impact.sensitivitySweeps.find((s) => s.sweepKind === 'component_quantity')!;
    expect(wingSweep).toBeDefined();
    expect(wingSweep.points[1]!.wetMassKg!).toBeGreaterThan(wingSweep.points[0]!.wetMassKg!);
    expect(wingSweep.points[1]!.minPowerMarginW).toBeGreaterThan(
      wingSweep.points[0]!.minPowerMarginW,
    );

    // Dataset existence alone on Mercury must NOT produce satisfied evidence sufficiency
    const mercScenario = createDefaultMissionScenario('mercury', 'orbiter');
    const mercSim = runDeterministicMissionSimulation(mercScenario, { maxSteps: 24 });
    const mercImpact = evaluateMissionImpactAssessment(mercScenario, mercSim);
    const mercEnvLink = mercImpact.engineeringLinks.find((l) => l.id === 'obs-mercury-environment');
    expect(mercEnvLink?.state).toBe('unknown');

    // Pareto requires >=2 eligible designs and separates unsatisfied/unsupported
    const altBase = {
      id: 'a',
      runId: sim.runId,
      label: 'Design A',
      savedAtUtc: '2026-12-06T00:00:00Z',
      scenario,
      wetMassKg: 90_000,
      propellantMassKg: 50_000,
      consumablesKg: 8_000,
      totalMissionDays: 600,
      minPowerMarginW: 1000,
      highestMaturityWarningLevel: 'under_development' as const,
      unsatisfiedConstraintCount: 0,
      unsupportedOrUnknownCount: 1,
      evaluationStatus: 'partially_evaluated_unknowns' as const,
      isParetoOptimalMassVsDuration: false,
    };
    const singleOnly = compareDesignAlternatives([altBase]);
    expect(singleOnly[0]!.isParetoOptimalMassVsDuration).toBe(false);

    const multi = compareDesignAlternatives([
      altBase,
      { ...altBase, id: 'b', wetMassKg: 120_000, totalMissionDays: 800 },
      { ...altBase, id: 'c', wetMassKg: 75_000, totalMissionDays: 950 },
      {
        ...altBase,
        id: 'd',
        wetMassKg: null,
        evaluationStatus: 'unsupported',
        unsupportedOrUnknownCount: 2,
      },
    ]);
    expect(multi.find((a) => a.id === 'a')?.isParetoOptimalMassVsDuration).toBe(true);
    expect(multi.find((a) => a.id === 'b')?.isParetoOptimalMassVsDuration).toBe(false);
    expect(multi.find((a) => a.id === 'c')?.isParetoOptimalMassVsDuration).toBe(true);
    expect(multi.find((a) => a.id === 'd')?.isParetoOptimalMassVsDuration).toBe(false);
  });
});
