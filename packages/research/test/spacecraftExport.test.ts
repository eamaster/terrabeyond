import { describe, expect, it } from 'vitest';
import {
  CATALOG_VERSION,
  ENGINE_VERSION,
  type MissionScenario,
  sha256Canonical,
  type SimulationState,
} from '@terrabeyond/domain';
import {
  buildSimulationManifest,
  buildSimulationRunEnvelope,
  exportSimulationManifestJson,
  exportSimulationReportMarkdown,
  exportSimulationSamplesCsv,
  validateImportedSimulationManifest,
} from '../src/spacecraftExport.js';

function createFixtureScenarioAndSim(): { scenario: MissionScenario; sim: SimulationState } {
  const scenario: MissionScenario = {
    id: 'scenario-earth-mars-fixture',
    scenarioRevision: 1,
    name: 'Mars Crewed Reference Manifest Test',
    departureBodyId: 'earth',
    destinationBodyId: 'mars',
    missionClass: 'crewed_surface',
    departureDateUtc: '2028-11-15',
    outboundTransitDays: 210,
    orbitalStayDays: 30,
    surfaceStayDays: 400,
    returnTransitDays: 210,
    crewSize: 4,
    parkingOrbitAltitudeKm: 250,
    arrivalOrbitAltitudeKm: 400,
    eclipseDurationHoursPerDay: 1.5,
    isruWaterReductionPct: 0,
    spacecraft: {
      id: 'preset-crewed-mars',
      name: 'Mars Crewed Vehicle',
      catalogVersion: CATALOG_VERSION,
      modules: [
        { componentId: 'comp-cmd-avionics', quantity: 1, enabled: true },
        { componentId: 'comp-struct-truss', quantity: 2, enabled: true },
        { componentId: 'comp-comms-xka-hga', quantity: 1, enabled: true },
        { componentId: 'comp-prop-methalox', quantity: 1, enabled: true },
        { componentId: 'comp-tanks-cryo', quantity: 1, enabled: true },
        { componentId: 'comp-pwr-solar-rosa', quantity: 2, enabled: true },
        { componentId: 'comp-batt-liion', quantity: 3, enabled: true },
        { componentId: 'comp-therm-radiators', quantity: 2, enabled: true },
        { componentId: 'comp-hab-deep-space', quantity: 1, enabled: true },
        { componentId: 'comp-eclss-closedloop', quantity: 1, enabled: true },
        { componentId: 'comp-rad-water-wall', quantity: 1, enabled: true },
      ],
      propulsion: {
        regime: 'chemical_impulsive',
        ispSeconds: 360,
        propellantTypeLabel: 'Deep-Space Methalox',
        supportsImpulsiveHohmannLambert: true,
      },
      power: {
        solarArrayAreaM2: 120,
        solarCellEfficiency: 0.29,
        pointingCosineFactor: 0.95,
        systemLossFactor: 0.9,
        degradationPerYearPct: 1.5,
        auxiliaryNuclearPowerW: 0,
      },
      energyStorage: {
        totalCapacityWh: 72000,
        chargeEfficiency: 0.92,
        dischargeEfficiency: 0.9,
        minReserveSocFraction: 0.2,
      },
      thermal: {
        radiatorAreaM2: 70,
        emissivity: 0.88,
        radiatorTempK: 280,
        solarAbsorptance: 0.16,
      },
      habitat: {
        crewCapacity: 4,
        shieldingGcm2: 20,
        hasStormShelter: true,
      },
      lifeSupport: {
        waterRecyclingEfficiency: 0.94,
        oxygenRecyclingEfficiency: 0.85,
        sparePartsAllowancePct: 12,
      },
      communications: {
        band: 'Ka',
        transmitPowerW: 420,
        antennaDiameterM: 3.0,
        requiresRelaysAtTarget: false,
      },
      navigation: {
        type: 'dsn_radiometric_optical',
        ephemerisFrame: 'ICRF / J2000 Ecliptic',
        limitationNote: 'DSN radiometrics assumed outside conjunction.',
      },
      scientificPayload: {
        instrumentSummary: 'GPR + NIR spectrometer',
        allocatedMassKg: 850,
        allocatedPowerW: 780,
      },
      isCrewed: true,
      dryMassMarginPct: 15,
      reservePropellantPct: 5,
    },
  };

  const basePower = {
    heliocentricDistanceAu: 1.524,
    solarFluxWM2: 586,
    instantaneousSolarGenerationW: 17400,
    auxiliaryNuclearGenerationW: 0,
    totalGenerationW: 17400,
    nominalDemandW: 11800,
    instantaneousNetPowerW: 5600,
    dailyEnergyGeneratedWh: 391500,
    dailyEnergyDemandWh: 283200,
    eclipseEnergyDeficitWh: 19667,
    batteryChargedWh: 17700,
    batteryDischargedWh: 19667,
    curtailedGenerationWh: 80000,
    unmetDemandWh: 0,
    storageCapacityWh: 72000,
    usableStorageWh: 57600,
    reserveSocFloorWh: 14400,
    minBatterySocWh: 52000,
    eclipseBasisDisclosure: 'Educational daily budget',
    powerState: 'satisfied_within_model' as const,
    energyStorageState: 'satisfied_within_model' as const,
  };

  const sim: SimulationState = {
    runId: `run-1-${sha256Canonical(scenario).slice(0, 12)}`,
    scenarioId: scenario.id,
    scenarioRevision: 1,
    lifecycle: 'completed',
    engineVersion: ENGINE_VERSION,
    catalogVersion: CATALOG_VERSION,
    progressPct: 100,
    phases: [
      {
        id: 'interplanetary_transfer',
        label: 'Outbound Cruise',
        startDay: 0,
        endDay: 210,
        durationDays: 210,
        startEpochUtc: '2028-11-15T00:00:00.000Z',
        endEpochUtc: '2029-06-13T00:00:00.000Z',
        referenceFrame: 'Heliocentric Ecliptic J2000',
        applicablePhysics: 'Lambert patched-conic',
        limitations: ['Two-body impulse approximation'],
        consumablesActive: true,
      },
    ],
    manoeuvres: [
      {
        id: 'man-dep-injection',
        phaseId: 'departure_manoeuvre',
        day: 1,
        epochUtc: '2028-11-16T00:00:00.000Z',
        modelId: 'Patched-Conic Lambert',
        deltaVKmS: 3.8,
        ispSeconds: 360,
        massBeforeKg: 145000,
        massAfterKg: 60000,
        propellantUsedKg: 85000,
        remainingPropellantKg: 23072.5,
        reservePropellantKg: 5146.3,
        assumptions: ['Impulsive departure'],
        limitations: ['No gravity loss'],
      },
    ],
    samples: [
      {
        stepIndex: 0,
        elapsedDays: 0,
        epochUtc: '2028-11-15T00:00:00.000Z',
        phaseId: 'interplanetary_transfer',
        referenceFrame: 'J2000 Ecliptic (ECLIPJ2000)',
        propagationStatus: 'propagated_keplerian',
        positionEclipticAu: { x: 1, y: 0, z: 0 },
        velocityEclipticKmS: { x: 0, y: 32.5, z: 0 },
        velocityKmS: 32.5,
        distanceTravelledAu: 0,
        remainingDays: 850,
        heliocentricDistanceAu: 1.0,
        earthDistanceKm: 6600,
        oneWayLightTimeSec: 0.022,
        powerGeneratedW: 29500,
        powerDemandW: 11800,
        batterySocWh: 72000,
        unmetEnergyWh: 0,
        remainingConsumablesKg: 9500,
        remainingSpacecraftMassKg: 145000,
        cumulativeGcrSv: 0,
      },
    ],
    events: [
      {
        day: 0,
        epochUtc: '2028-11-15T00:00:00.000Z',
        severity: 'info',
        phaseId: 'interplanetary_transfer',
        message: 'Departure started',
      },
    ],
    constraints: [
      {
        id: 'mass-conservation',
        category: 'mass',
        label: 'Wet Mass Closure',
        state: 'satisfied_within_model',
        marginDescription: 'Conserved within 1e-6 kg.',
        remediationHint: 'Margin included.',
        supportingDatasetIds: [],
      },
    ],
    massBudget: {
      structuralMassKg: 2900,
      subsystemDryMassKg: 18500,
      payloadMassKg: 2450,
      dryMassTotalKg: 23850,
      reservesAndMarginsKg: 3577.5,
      storedConsumablesKg: 9500,
      usablePropellantKg: 102926.2,
      reservePropellantKg: 5146.3,
      propellantMassKg: 108072.5,
      wetMassTotalKg: 145000,
      conservationResidualKg: 0,
      tankCapacityDisclosure: 'Fixed dry tank mass only',
      isComplete: true,
      incompleteReasons: [],
    },
    minPowerBudget: basePower,
    worstStoragePowerBudget: basePower,
    thermalBudget: {
      internalHeatLoadW: 11695,
      estimatedAbsorbedSolarHeatW: 1600,
      totalHeatLoadW: 13295,
      radiativeRejectionCapacityW: 21400,
      netThermalMarginW: 8105,
      state: 'satisfied_within_model',
    },
    consumablesBudget: {
      applicable: true,
      totalMissionDays: 850,
      netWaterKg: 2100,
      netOxygenKg: 1100,
      dryFoodKg: 5300,
      sparePartsKg: 1000,
      totalConsumablesKg: 9500,
      estimatedTotalGcrSv: 0.89,
      state: 'satisfied_within_model',
    },
    totalUnmetEnergyWh: 0,
    minBatterySocWh: 52000,
    solverSettings: {
      lambertToleranceAu: 1e-4,
      maxSteps: 180,
      deterministicSeed: 123456,
      outboundModel: 'Patched-Conic Lambert',
      returnModel: 'Independent Return Lambert',
    },
    modelCredibilityIds: ['terrabeyond-patched-conic-astrodynamics'],
    warnings: [],
    errors: [],
    deterministicSeed: 123456,
    completedAtUtc: '2028-11-15T00:00:00.000Z',
  };

  return { scenario, sim };
}

describe('V3.0 SHA-256 Reproducible Manifest Export & Hardened Import Validation', () => {
  it('exports SHA-256 manifests and passes round-trip import verification including max-360-step payload size budget', () => {
    const { scenario, sim } = createFixtureScenarioAndSim();
    const env = buildSimulationRunEnvelope(scenario, sim, ['urn:nasa:pds:mro-sharad-swim-mars']);
    expect(env.scenarioDigest).toMatch(/^[0-9a-f]{64}$/);

    const m1 = buildSimulationManifest(scenario, sim, ['urn:nasa:pds:mro-sharad-swim-mars']);
    expect(m1.digestAlgorithm).toBe('SHA-256');
    expect(m1.deterministicContentHash).toMatch(/^[0-9a-f]{64}$/);

    const compactJson = exportSimulationManifestJson(m1);
    const imported = validateImportedSimulationManifest(compactJson);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.hashVerified).toBe(true);
    }

    // Verify maximum 361-sample manifest stays well below 512 KB compact import cap!
    const maxSim = {
      ...sim,
      samples: Array.from({ length: 361 }, (_, i) => ({ ...sim.samples[0]!, stepIndex: i })),
    };
    const maxManifest = buildSimulationManifest(scenario, maxSim, []);
    const maxJson = exportSimulationManifestJson(maxManifest, false);
    expect(new TextEncoder().encode(maxJson).byteLength).toBeLessThan(512 * 1024);
    expect(validateImportedSimulationManifest(maxJson).ok).toBe(true);

    const csv = exportSimulationSamplesCsv(sim);
    expect(csv).toContain('velX_km_s');
    const md = exportSimulationReportMarkdown(m1);
    expect(md).toContain('SHA-256 Content Digest');
  });

  it('rejects cancelled exports, tampered digests, forged derived properties, version mismatches, and malicious JSON', () => {
    const { scenario, sim } = createFixtureScenarioAndSim();

    // Non-completed simulation export rejection
    expect(() =>
      buildSimulationManifest(scenario, { ...sim, lifecycle: 'cancelled' }, []),
    ).toThrow();

    // Oversized / prototype pollution / deep nesting
    expect(validateImportedSimulationManifest(`{"pad":"${'a'.repeat(530_000)}"}`).ok).toBe(false);
    expect(validateImportedSimulationManifest('{"__proto__": {"polluted": true}}').ok).toBe(false);
    expect(validateImportedSimulationManifest('{"constructor": {"prototype": {}}}').ok).toBe(false);

    // Tampered intermediate sample detected by SHA-256
    const manifest = buildSimulationManifest(scenario, sim, []);
    const altered = structuredClone(manifest);
    altered.simulationResultSnapshot.samples[0]!.velocityKmS = 999.0;
    const alteredRes = validateImportedSimulationManifest(JSON.stringify(altered));
    expect(alteredRes.ok).toBe(true);
    if (alteredRes.ok) {
      expect(alteredRes.hashVerified).toBe(false);
    }

    // Forged solarArrayAreaM2 inconsistent with catalog modules rejected
    const forgedArea = structuredClone(manifest);
    forgedArea.scenarioSnapshot.spacecraft.power.solarArrayAreaM2 = 9999;
    expect(validateImportedSimulationManifest(JSON.stringify(forgedArea)).ok).toBe(false);

    // Unsupported engine version rejected
    const badVer = structuredClone(manifest);
    badVer.engineVersion = '99.0.0';
    expect(validateImportedSimulationManifest(JSON.stringify(badVer)).ok).toBe(false);
  });
});
