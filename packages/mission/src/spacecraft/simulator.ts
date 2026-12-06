import { computeBodyEphemeris } from '@terrabeyond/astronomy';
import {
  AU_KM,
  CATALOG_VERSION,
  ENGINE_VERSION,
  type EngineeringConstraint,
  MissionScenarioSchema,
  type MissionScenario,
  type SimulationEvent,
  type SimulationSample,
  type SimulationState,
  SPEED_OF_LIGHT_KM_S,
} from '@terrabeyond/domain';
import { MODEL_CREDIBILITY_RECORDS } from './catalog.js';
import { validateSpacecraftDependencies } from './dependencies.js';
import {
  buildMissionPhases,
  computeCanonicalMassBudget,
  computeCommunicationsLinkBudget,
  computeConsumablesBudget,
  computePowerAndEnergyBudget,
  computeThermalBudget,
} from './budgets.js';
import {
  AstrodynamicsError,
  computeHohmannTransfer,
  computeLambertMissionTransfer,
} from '../trajectories.js';

const MS_PER_DAY = 86_400_000;

function fnv1aInt(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function interpolateVec3(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  t: number,
): { x: number; y: number; z: number } {
  const s = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * s,
    y: a.y + (b.y - a.y) * s,
    z: a.z + (b.z - a.z) * s,
  };
}

function interpolatePolarHeliocentric(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  t: number,
): { x: number; y: number; z: number } {
  const s = Math.max(0, Math.min(1, t));
  const ra = Math.hypot(a.x, a.y);
  const rb = Math.hypot(b.x, b.y);
  const ta = Math.atan2(a.y, a.x);
  const tb = Math.atan2(b.y, b.x);
  let dTheta = tb - ta;
  while (dTheta < 0) dTheta += Math.PI * 2;
  if (dTheta < 0.05) dTheta = Math.PI;
  const theta = ta + dTheta * s;
  const r = ra + (rb - ra) * s;
  return {
    x: r * Math.cos(theta),
    y: r * Math.sin(theta),
    z: a.z + (b.z - a.z) * s,
  };
}

function samplePolyline(
  pts: ReadonlyArray<{ x: number; y: number; z: number }>,
  fraction: number,
): { x: number; y: number; z: number } {
  if (pts.length === 0) return { x: 1, y: 0, z: 0 };
  if (pts.length === 1) return pts[0]!;
  const clamped = Math.max(0, Math.min(1, fraction));
  const scaled = clamped * (pts.length - 1);
  const idx = Math.min(pts.length - 2, Math.floor(scaled));
  return interpolateVec3(pts[idx]!, pts[idx + 1]!, scaled - idx);
}

function distanceAu(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function phaseAtDay(phases: ReturnType<typeof buildMissionPhases>, day: number): string {
  for (const p of phases) {
    if (p.durationDays > 0 && day >= p.startDay && day < p.endDay) {
      return p.id;
    }
  }
  return phases[phases.length - 1]?.id ?? 'mission_termination';
}

export interface SimulationRunOptions {
  maxSteps?: number;
  signal?: AbortSignal;
  onProgress?: (progressPct: number) => void;
  completedAtUtc?: string;
}

/**
 * Execute a deterministic, zero-randomness patched-conic + spacecraft systems simulation across
 * explicit mission phases with cancellation, strict constraint classification, and immutable samples.
 */
export function runDeterministicMissionSimulation(
  scenario: MissionScenario,
  options: SimulationRunOptions = {},
): SimulationState {
  const parsed = MissionScenarioSchema.safeParse(scenario);
  const deterministicSeed = fnv1aInt(JSON.stringify(scenario));

  if (!parsed.success) {
    const emptyPhases: SimulationState['phases'] = [];
    const fallbackConsumables = {
      applicable: false,
      totalMissionDays: 0,
      netWaterKg: 0,
      netOxygenKg: 0,
      dryFoodKg: 0,
      sparePartsKg: 0,
      totalConsumablesKg: 0,
      estimatedTotalGcrSv: null,
      state: 'unknown' as const,
    };
    const fallbackMass = {
      structuralMassKg: 0,
      subsystemDryMassKg: 0,
      payloadMassKg: 0,
      dryMassTotalKg: 0,
      reservesAndMarginsKg: 0,
      storedConsumablesKg: 0,
      propellantMassKg: null,
      wetMassTotalKg: null,
      conservationResidualKg: null,
      isComplete: false,
      incompleteReasons: ['Invalid scenario input failed schema validation.'],
    };
    const fallbackPower = {
      heliocentricDistanceAu: 1,
      solarFluxWM2: 1361,
      instantaneousSolarGenerationW: 0,
      auxiliaryNuclearGenerationW: 0,
      totalGenerationW: 0,
      nominalDemandW: 0,
      instantaneousNetPowerW: 0,
      dailyEnergyGeneratedWh: 0,
      dailyEnergyDemandWh: 0,
      eclipseEnergyDeficitWh: 0,
      storageCapacityWh: 0,
      usableStorageWh: 0,
      powerState: 'unknown' as const,
      energyStorageState: 'unknown' as const,
    };
    const fallbackThermal = {
      internalHeatLoadW: 0,
      estimatedAbsorbedSolarHeatW: 0,
      totalHeatLoadW: 0,
      radiativeRejectionCapacityW: 0,
      netThermalMarginW: 0,
      state: 'unknown' as const,
    };

    return {
      scenarioId: scenario.id || 'invalid-scenario',
      scenarioRevision: scenario.scenarioRevision || 1,
      lifecycle: 'invalid',
      engineVersion: ENGINE_VERSION,
      catalogVersion: CATALOG_VERSION,
      progressPct: 0,
      phases: emptyPhases,
      samples: [],
      events: [],
      constraints: [],
      massBudget: fallbackMass,
      minPowerBudget: fallbackPower,
      thermalBudget: fallbackThermal,
      consumablesBudget: fallbackConsumables,
      modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
      warnings: [],
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      deterministicSeed,
      completedAtUtc: null,
    };
  }

  const validScenario = parsed.data;
  const phases = buildMissionPhases(validScenario);
  const consumablesBudget = computeConsumablesBudget(validScenario);
  const totalMissionDays = consumablesBudget.totalMissionDays;
  const maxSteps = Math.max(24, Math.min(360, options.maxSteps ?? 180));

  const baseMs = Date.parse(`${validScenario.departureDateUtc.slice(0, 10)}T00:00:00Z`);
  const depEpoch = new Date(baseMs);
  const arrEpoch = new Date(baseMs + validScenario.outboundTransitDays * MS_PER_DAY);
  const isCislunar =
    (validScenario.departureBodyId === 'earth' && validScenario.destinationBodyId === 'moon') ||
    (validScenario.departureBodyId === 'moon' && validScenario.destinationBodyId === 'earth');
  const missionClassForTraj =
    validScenario.missionClass === 'flyby'
      ? 'flyby'
      : validScenario.missionClass === 'crewed_surface'
        ? 'crewed_surface'
        : validScenario.missionClass === 'robotic_lander'
          ? 'robotic_lander'
          : 'orbiter';

  // Compute reference dry mass for trajectory propellant evaluation.
  const dryMassSeed = Math.max(
    1,
    computeCanonicalMassBudget(validScenario, null, consumablesBudget.totalConsumablesKg)
      .dryMassTotalKg,
  );

  let outboundDeltaVKmS: number | null = null;
  let trajectoryPolyline: Array<{ x: number; y: number; z: number }> = [];
  let trajectoryError: string | null = null;

  try {
    if (isCislunar) {
      const hohmann = computeHohmannTransfer(
        validScenario.departureBodyId,
        validScenario.destinationBodyId,
        depEpoch,
        {
          ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
          dryMassKg: dryMassSeed,
          parkingOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
          arrivalOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
          missionClass: missionClassForTraj,
        },
      );
      outboundDeltaVKmS = hohmann.totalHeliocentricDeltaVKmS;
    } else {
      const lambert = computeLambertMissionTransfer(
        validScenario.departureBodyId,
        validScenario.destinationBodyId,
        depEpoch,
        arrEpoch,
        {
          ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
          dryMassKg: dryMassSeed,
          parkingOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
          arrivalOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
          missionClass: missionClassForTraj,
        },
      );
      outboundDeltaVKmS = lambert.totalPatchedConicDeltaVKmS;
      trajectoryPolyline = lambert.trajectoryEclipticAu;
    }
  } catch (err) {
    trajectoryError =
      err instanceof AstrodynamicsError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Unknown trajectory solver failure';
  }

  const roundTripMultiplier = validScenario.returnTransitDays > 0 ? 1.55 : 1.0;
  const totalDeltaVKmS =
    outboundDeltaVKmS !== null &&
    validScenario.spacecraft.propulsion.supportsImpulsiveHohmannLambert
      ? outboundDeltaVKmS * roundTripMultiplier
      : null;

  const massBudget = computeCanonicalMassBudget(
    validScenario,
    totalDeltaVKmS,
    consumablesBudget.totalConsumablesKg,
  );

  // Sample deterministic trajectory states and track min/max heliocentric distances for worst-case budgets.
  const samples: SimulationSample[] = [];
  const events: SimulationEvent[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  if (trajectoryError) errors.push(trajectoryError);

  let minR = Number.POSITIVE_INFINITY;
  let maxR = 0;
  let minPowerBudget = computePowerAndEnergyBudget(validScenario, 1.0, 0);
  let minNetPowerSeen = Number.POSITIVE_INFINITY;
  let maxEarthDistSeen = 0;
  let batterySocWh = validScenario.spacecraft.energyStorage.totalCapacityWh;
  let previousPhase = '';
  let previousSamplePos: { x: number; y: number; z: number } | null = null;
  let distanceTravelledAu = 0;
  const dryPlusReservesKg = massBudget.dryMassTotalKg + massBudget.reservesAndMarginsKg;
  const initialPropKg = massBudget.propellantMassKg ?? 0;

  if (options.signal?.aborted) {
    return {
      scenarioId: validScenario.id,
      scenarioRevision: validScenario.scenarioRevision,
      lifecycle: 'cancelled',
      engineVersion: ENGINE_VERSION,
      catalogVersion: CATALOG_VERSION,
      progressPct: 0,
      phases,
      samples: [],
      events: [],
      constraints: validateSpacecraftDependencies(validScenario),
      massBudget,
      minPowerBudget,
      thermalBudget: computeThermalBudget(validScenario, 1.0),
      consumablesBudget,
      modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
      warnings,
      errors,
      deterministicSeed,
      completedAtUtc: null,
    };
  }

  for (let i = 0; i <= maxSteps; i++) {
    if (options.signal?.aborted) {
      return {
        scenarioId: validScenario.id,
        scenarioRevision: validScenario.scenarioRevision,
        lifecycle: 'cancelled',
        engineVersion: ENGINE_VERSION,
        catalogVersion: CATALOG_VERSION,
        progressPct: Math.round((i / maxSteps) * 100),
        phases,
        samples,
        events,
        constraints: validateSpacecraftDependencies(validScenario),
        massBudget,
        minPowerBudget,
        thermalBudget: computeThermalBudget(validScenario, Number.isFinite(minR) ? minR : 1.0),
        consumablesBudget,
        modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
        warnings: [...warnings, 'Simulation cancelled by user/worker abort signal.'],
        errors,
        deterministicSeed,
        completedAtUtc: null,
      };
    }

    const elapsedDays = totalMissionDays * (i / maxSteps);
    const epoch = new Date(baseMs + elapsedDays * MS_PER_DAY);
    const epochUtc = epoch.toISOString();
    const phaseId = phaseAtDay(phases, elapsedDays);

    if (phaseId !== previousPhase) {
      events.push({
        day: elapsedDays,
        epochUtc,
        severity: 'info',
        phaseId,
        message: `Entered mission phase: ${phaseId.replace(/_/g, ' ')}.`,
      });
      previousPhase = phaseId;
    }

    const earthEph = computeBodyEphemeris('earth', epoch);
    const depEph = computeBodyEphemeris(validScenario.departureBodyId, epoch);
    const destEph = computeBodyEphemeris(validScenario.destinationBodyId, epoch);

    const stayEndDay =
      validScenario.outboundTransitDays +
      validScenario.orbitalStayDays +
      validScenario.surfaceStayDays;

    let positionEclipticAu: { x: number; y: number; z: number };
    if (isCislunar) {
      positionEclipticAu =
        elapsedDays <= validScenario.outboundTransitDays
          ? interpolateVec3(
              depEph.heliocentricEclipticAu,
              destEph.heliocentricEclipticAu,
              elapsedDays / Math.max(1, validScenario.outboundTransitDays),
            )
          : elapsedDays <= stayEndDay
            ? destEph.heliocentricEclipticAu
            : interpolateVec3(
                destEph.heliocentricEclipticAu,
                depEph.heliocentricEclipticAu,
                (elapsedDays - stayEndDay) / Math.max(1, validScenario.returnTransitDays),
              );
    } else if (elapsedDays <= validScenario.outboundTransitDays) {
      const frac = elapsedDays / Math.max(1, validScenario.outboundTransitDays);
      positionEclipticAu =
        trajectoryPolyline.length > 1
          ? samplePolyline(trajectoryPolyline, frac)
          : interpolatePolarHeliocentric(
              depEph.heliocentricEclipticAu,
              destEph.heliocentricEclipticAu,
              frac,
            );
    } else if (elapsedDays <= stayEndDay) {
      positionEclipticAu = destEph.heliocentricEclipticAu;
    } else {
      const frac = (elapsedDays - stayEndDay) / Math.max(1, validScenario.returnTransitDays);
      positionEclipticAu = interpolatePolarHeliocentric(
        destEph.heliocentricEclipticAu,
        earthEph.heliocentricEclipticAu,
        frac,
      );
    }

    if (previousSamplePos) {
      distanceTravelledAu += distanceAu(previousSamplePos, positionEclipticAu);
    }
    previousSamplePos = positionEclipticAu;

    const rAu = Math.max(
      0.2,
      Math.hypot(positionEclipticAu.x, positionEclipticAu.y, positionEclipticAu.z),
    );
    minR = Math.min(minR, rAu);
    maxR = Math.max(maxR, rAu);

    const earthDistKm = Math.max(
      6600,
      distanceAu(positionEclipticAu, earthEph.heliocentricEclipticAu) * AU_KM,
    );
    maxEarthDistSeen = Math.max(maxEarthDistSeen, earthDistKm);
    const oneWayLightTimeSec = earthDistKm / SPEED_OF_LIGHT_KM_S;

    const powerAtSample = computePowerAndEnergyBudget(validScenario, rAu, elapsedDays / 365.25);
    if (powerAtSample.instantaneousNetPowerW < minNetPowerSeen) {
      minNetPowerSeen = powerAtSample.instantaneousNetPowerW;
      minPowerBudget = powerAtSample;
    }

    // Track deterministic eclipse battery balance scaled by actual simulation step width dtDays.
    const capWh = validScenario.spacecraft.energyStorage.totalCapacityWh;
    const dtDays = i === 0 ? 0 : totalMissionDays / maxSteps;
    const netDailyWh =
      Math.max(0, powerAtSample.instantaneousNetPowerW) *
        (24 - validScenario.eclipseDurationHoursPerDay) *
        validScenario.spacecraft.energyStorage.chargeEfficiency -
      powerAtSample.eclipseEnergyDeficitWh;
    batterySocWh = Math.max(0, Math.min(capWh, batterySocWh + netDailyWh * dtDays));

    const remainingFrac =
      totalMissionDays > 0 ? Math.max(0, 1 - elapsedDays / totalMissionDays) : 0;
    const remainingConsumablesKg = consumablesBudget.totalConsumablesKg * remainingFrac;

    // Step-wise propellant expenditure at major impulsive phases.
    let propRemainingFraction = 1.0;
    if (elapsedDays >= 1) propRemainingFraction -= 0.45;
    if (elapsedDays >= validScenario.outboundTransitDays) propRemainingFraction -= 0.4;
    if (
      validScenario.returnTransitDays > 0 &&
      elapsedDays >= stayEndDay + Math.min(1, validScenario.returnTransitDays * 0.05)
    ) {
      propRemainingFraction = 0.05;
    }
    const remainingPropKg = initialPropKg * Math.max(0, propRemainingFraction);
    const remainingSpacecraftMassKg = dryPlusReservesKg + remainingConsumablesKg + remainingPropKg;

    const cumulativeGcrSv =
      consumablesBudget.estimatedTotalGcrSv !== null && totalMissionDays > 0
        ? consumablesBudget.estimatedTotalGcrSv * (elapsedDays / totalMissionDays)
        : null;

    const velocityKmS = Math.max(3.0, Math.sqrt((1.3271244e11 / (rAu * AU_KM)) * 1.05));

    samples.push({
      stepIndex: i,
      elapsedDays,
      epochUtc,
      phaseId,
      positionEclipticAu,
      velocityKmS,
      distanceTravelledAu,
      remainingDays: Math.max(0, totalMissionDays - elapsedDays),
      heliocentricDistanceAu: rAu,
      earthDistanceKm: earthDistKm,
      oneWayLightTimeSec,
      powerGeneratedW: powerAtSample.totalGenerationW,
      powerDemandW: powerAtSample.nominalDemandW,
      batterySocWh,
      remainingConsumablesKg,
      remainingSpacecraftMassKg,
      cumulativeGcrSv,
    });

    if (options.onProgress && (i % 15 === 0 || i === maxSteps)) {
      options.onProgress(Math.round((i / maxSteps) * 100));
    }
  }

  const safeMinR = Number.isFinite(minR) ? minR : 1.0;
  const thermalBudget = computeThermalBudget(validScenario, safeMinR);
  const linkBudget = computeCommunicationsLinkBudget(
    validScenario.spacecraft.communications.band,
    validScenario.spacecraft.communications.transmitPowerW,
    validScenario.spacecraft.communications.antennaDiameterM,
    maxEarthDistSeen,
  );

  // Assemble all subsystem engineering constraints with strict classification.
  const constraints: EngineeringConstraint[] = [
    ...validateSpacecraftDependencies(validScenario),
    {
      id: 'mass-conservation',
      category: 'mass',
      label: 'Wet Mass & Tsiolkovsky Closure',
      state: massBudget.isComplete ? 'satisfied_within_model' : 'unsupported',
      marginDescription: massBudget.isComplete
        ? `Dry ${massBudget.dryMassTotalKg.toFixed(0)} kg, Propellant ${(massBudget.propellantMassKg ?? 0).toFixed(0)} kg, Wet ${(massBudget.wetMassTotalKg ?? 0).toFixed(0)} kg (residual ${(massBudget.conservationResidualKg ?? 0).toExponential(2)} kg).`
        : massBudget.incompleteReasons.join(' '),
      remediationHint: massBudget.isComplete
        ? 'Dry mass margin (15%) and reserve propellant (5%) accounted.'
        : 'Resolve non-impulsive propulsion or trajectory failure before relying on wet mass.',
      supportingDatasetIds: [],
    },
    {
      id: 'power-worst-case',
      category: 'power',
      label: `Power Generation Margin (Worst-Case ${minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU)`,
      state: minPowerBudget.powerState,
      marginDescription: `Generates ${minPowerBudget.totalGenerationW.toFixed(0)} W vs ${minPowerBudget.nominalDemandW.toFixed(0)} W demand (margin ${minPowerBudget.instantaneousNetPowerW >= 0 ? '+' : ''}${minPowerBudget.instantaneousNetPowerW.toFixed(0)} W).`,
      remediationHint:
        minPowerBudget.powerState === 'satisfied_within_model'
          ? 'Solar/MMRTG output meets nominal demand across sampled ephemerides.'
          : 'Increase solar array wings, add MMRTG modules, or shed payload demand.',
      supportingDatasetIds: [],
    },
    {
      id: 'energy-storage-eclipse',
      category: 'energy_storage',
      label: 'Eclipse Battery Energy Storage Margin',
      state: minPowerBudget.energyStorageState,
      marginDescription: `Usable storage ${minPowerBudget.usableStorageWh.toFixed(0)} Wh vs eclipse deficit ${minPowerBudget.eclipseEnergyDeficitWh.toFixed(0)} Wh.`,
      remediationHint:
        minPowerBudget.energyStorageState === 'satisfied_within_model'
          ? 'Battery bank supports daily eclipse depth with 20% SoC reserve.'
          : 'Add battery packs or shorten target orbital eclipse operational duty.',
      supportingDatasetIds: [],
    },
    {
      id: 'thermal-radiative',
      category: 'thermal',
      label: `Radiative Thermal Rejection (Peak Solar ${safeMinR.toFixed(2)} AU)`,
      state: thermalBudget.state,
      marginDescription: `Radiator capacity ${thermalBudget.radiativeRejectionCapacityW.toFixed(0)} W vs load ${thermalBudget.totalHeatLoadW.toFixed(0)} W (margin ${thermalBudget.netThermalMarginW >= 0 ? '+' : ''}${thermalBudget.netThermalMarginW.toFixed(0)} W).`,
      remediationHint:
        thermalBudget.state === 'satisfied_within_model'
          ? 'Stefan-Boltzmann radiative rejection balances internal + absorbed solar loads.'
          : 'Add deployable thermal radiator panels to avoid overheating.',
      supportingDatasetIds: [],
    },
    {
      id: 'comms-max-range',
      category: 'communications',
      label: `Deep-Space ${linkBudget.band}-Band Link (${linkBudget.distanceAu.toFixed(2)} AU Max)`,
      state: 'satisfied_within_model',
      marginDescription: `FSPL ${linkBudget.freeSpacePathLossDb.toFixed(1)} dB, EIRP ${linkBudget.eirpDbW.toFixed(1)} dBW, one-way light time ${linkBudget.oneWayLightTimeSec.toFixed(1)} s.`,
      remediationHint: linkBudget.limitationNote,
      supportingDatasetIds: [],
    },
    {
      id: 'radiation-consumables',
      category: 'radiation',
      label: 'Human Consumables & Chronic GCR Exposure',
      state: consumablesBudget.state,
      marginDescription:
        validScenario.crewSize === 0
          ? 'Uncrewed spacecraft: metabolic consumables and human dose limits are not applicable.'
          : consumablesBudget.estimatedTotalGcrSv !== null
            ? `Net consumables ${consumablesBudget.totalConsumablesKg.toFixed(0)} kg; estimated chronic GCR ${consumablesBudget.estimatedTotalGcrSv.toFixed(2)} Sv.`
            : `Net consumables ${consumablesBudget.totalConsumablesKg.toFixed(0)} kg; local radiation belt / surface dose is unknown without dedicated transport model.`,
      remediationHint:
        'Chronic GCR estimate omits acute solar particle events; verify destination radiation hazard datasets.',
      supportingDatasetIds: [],
    },
  ];

  if (trajectoryError) {
    constraints.push({
      id: 'trajectory-convergence',
      category: 'propulsion',
      label: 'Lambert / Hohmann Trajectory Solver',
      state: 'unsatisfied',
      marginDescription: trajectoryError,
      remediationHint:
        'Adjust departure date or time-of-flight within converged interplanetary transfer bounds.',
      supportingDatasetIds: [],
    });
  }

  if (minPowerBudget.powerState === 'unsatisfied') {
    warnings.push(
      `Power deficit (${minPowerBudget.instantaneousNetPowerW.toFixed(0)} W) at ${minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU.`,
    );
    events.push({
      day: totalMissionDays,
      epochUtc: samples[samples.length - 1]?.epochUtc ?? validScenario.departureDateUtc,
      severity: 'warning',
      phaseId: 'orbital_operations',
      message: `Minimum power margin dropped to ${minPowerBudget.instantaneousNetPowerW.toFixed(0)} W.`,
    });
  }
  if (thermalBudget.state === 'unsatisfied') {
    warnings.push(`Thermal rejection shortfall (${thermalBudget.netThermalMarginW.toFixed(0)} W).`);
  }

  const endEpoch = new Date(baseMs + totalMissionDays * MS_PER_DAY).toISOString();
  const hasSolverFailure = trajectoryError !== null;

  return {
    scenarioId: validScenario.id,
    scenarioRevision: validScenario.scenarioRevision,
    lifecycle: hasSolverFailure ? 'failed' : 'completed',
    engineVersion: ENGINE_VERSION,
    catalogVersion: CATALOG_VERSION,
    progressPct: 100,
    phases,
    samples,
    events,
    constraints,
    massBudget,
    minPowerBudget,
    thermalBudget,
    consumablesBudget,
    modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
    warnings,
    errors,
    deterministicSeed,
    completedAtUtc: options.completedAtUtc ?? endEpoch,
  };
}
