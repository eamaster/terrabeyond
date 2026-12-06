import { describe, expect, it } from 'vitest';
import {
  CATALOG_VERSION,
  ENGINE_VERSION,
  type MissionScenario,
  type SimulationState,
} from '@terrabeyond/domain';
import {
  buildSimulationManifest,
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

  const sim: SimulationState = {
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
    samples: [
      {
        stepIndex: 0,
        elapsedDays: 0,
        epochUtc: '2028-11-15T00:00:00.000Z',
        phaseId: 'interplanetary_transfer',
        positionEclipticAu: { x: 1, y: 0, z: 0 },
        velocityKmS: 32.5,
        distanceTravelledAu: 0,
        remainingDays: 850,
        heliocentricDistanceAu: 1.0,
        earthDistanceKm: 6600,
        oneWayLightTimeSec: 0.022,
        powerGeneratedW: 29500,
        powerDemandW: 11800,
        batterySocWh: 72000,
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
      propellantMassKg: 108072.5,
      wetMassTotalKg: 145000,
      conservationResidualKg: 0,
      isComplete: true,
      incompleteReasons: [],
    },
    minPowerBudget: {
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
      storageCapacityWh: 72000,
      usableStorageWh: 57600,
      powerState: 'satisfied_within_model',
      energyStorageState: 'satisfied_within_model',
    },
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
    modelCredibilityIds: ['terrabeyond-patched-conic-astrodynamics'],
    warnings: [],
    errors: [],
    deterministicSeed: 123456,
    completedAtUtc: '2028-11-15T00:00:00.000Z',
  };

  return { scenario, sim };
}

describe('V3.0/V3.1 Reproducible Simulation Manifest Export & Import Validation', () => {
  it('exports deterministic JSON/CSV/Markdown manifests and passes strict import verification', () => {
    const { scenario, sim } = createFixtureScenarioAndSim();

    const m1 = buildSimulationManifest(scenario, sim, ['urn:nasa:pds:mro-sharad-swim-mars']);
    const m2 = buildSimulationManifest(scenario, sim, ['urn:nasa:pds:mro-sharad-swim-mars']);
    expect(m1.deterministicContentHash).toBe(m2.deterministicContentHash);

    const jsonText = exportSimulationManifestJson(m1);
    const imported = validateImportedSimulationManifest(jsonText);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.hashVerified).toBe(true);
      expect(imported.manifest.engineVersion).toBe(sim.engineVersion);
    }

    const csv = exportSimulationSamplesCsv(sim);
    expect(csv.split('\n').length).toBe(sim.samples.length + 2);
    expect(csv).toContain('oneWayLightTime_s');

    const md = exportSimulationReportMarkdown(m1);
    expect(md).toContain(m1.deterministicContentHash);
    expect(md).toContain('NOT flight design certification');
  });

  it('rejects oversized (>512 KB), prototype pollution keys, excessive depth (>12), invalid syntax, and unknown component IDs', () => {
    const huge = `{"pad":"${'a'.repeat(530_000)}"}`;
    expect(validateImportedSimulationManifest(huge).ok).toBe(false);

    expect(validateImportedSimulationManifest('{not valid json').ok).toBe(false);
    expect(validateImportedSimulationManifest('{"__proto__": {"polluted": true}}').ok).toBe(false);
    expect(validateImportedSimulationManifest('{"constructor": {"prototype": {}}}').ok).toBe(false);

    const deep = '{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":{"a":1}}}}}}}}}}}}}';
    expect(validateImportedSimulationManifest(deep).ok).toBe(false);

    const { scenario, sim } = createFixtureScenarioAndSim();
    const manifest = buildSimulationManifest(scenario, sim, []);
    manifest.scenarioSnapshot.spacecraft.modules[0]!.componentId = 'comp-evil-unknown';
    const unknownRes = validateImportedSimulationManifest(JSON.stringify(manifest));
    expect(unknownRes.ok).toBe(false);

    // Tampered hash detection
    const cleanManifest = buildSimulationManifest(scenario, sim, []);
    cleanManifest.deterministicContentHash = 'deadbeefdeadbeef';
    const tampered = validateImportedSimulationManifest(JSON.stringify(cleanManifest));
    expect(tampered.ok).toBe(true);
    if (tampered.ok) {
      expect(tampered.hashVerified).toBe(false);
    }
  });
});
