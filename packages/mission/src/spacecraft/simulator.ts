import { computeHeliocentricStateEqj, equatorialToEclipticJ2000 } from '@terrabeyond/astronomy';
import {
  AU_KM,
  CATALOG_VERSION,
  ENGINE_VERSION,
  type EngineeringConstraint,
  GM_KM3_S2,
  type MassBudget,
  MissionScenarioSchema,
  type MissionScenario,
  requireCelestialBody,
  type SimulationSample,
  type SimulationState,
  SECONDS_PER_DAY,
  SPACECRAFT_SOLVER_CONFIG,
  SPEED_OF_LIGHT_KM_S,
  sha256Canonical,
} from '@terrabeyond/domain';
import {
  AstrodynamicsError,
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  propagateKeplerUniversalKm,
  requireBodyAvailableMetric,
} from '../trajectories.js';
import {
  buildMissionPhases,
  computeCommunicationsLinkBudget,
  computeConsumablesBudget,
  computeManoeuvreMassLedger,
  computePowerAndEnergyBudget,
  computeThermalBudget,
  integrateBatteryStep,
  type PlannedManoeuvre,
} from './budgets.js';
import { MODEL_CREDIBILITY_RECORDS } from './catalog.js';
import { validateSpacecraftDependencies } from './dependencies.js';

const MS_PER_DAY = 86_400_000;

function fnv1aSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function phaseAtDay(phases: ReturnType<typeof buildMissionPhases>, day: number): string {
  for (const p of phases) {
    if (p.durationDays > 0 && day >= p.startDay && day < p.endDay) {
      return p.id;
    }
  }
  return phases[phases.length - 1]?.id ?? 'mission_termination';
}

function distanceAu(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function getBodyEclipticStateKm(
  bodyId: string,
  epoch: Date,
): { rKm: { x: number; y: number; z: number }; vKmS: { x: number; y: number; z: number } } {
  const eq = computeHeliocentricStateEqj(bodyId, epoch);
  const rAu = equatorialToEclipticJ2000(eq.positionAu);
  const vKmS = equatorialToEclipticJ2000({
    x: (eq.velocityAuPerDay.x * AU_KM) / SECONDS_PER_DAY,
    y: (eq.velocityAuPerDay.y * AU_KM) / SECONDS_PER_DAY,
    z: (eq.velocityAuPerDay.z * AU_KM) / SECONDS_PER_DAY,
  });
  return {
    rKm: { x: rAu.x * AU_KM, y: rAu.y * AU_KM, z: rAu.z * AU_KM },
    vKmS,
  };
}

function normalizeVec(v: {
  x: number;
  y: number;
  z: number;
}): { x: number; y: number; z: number } | null {
  const m = Math.hypot(v.x, v.y, v.z);
  return Number.isFinite(m) && m > 1e-12 ? { x: v.x / m, y: v.y / m, z: v.z / m } : null;
}

function crossVec(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Propagate Earth–Moon patched two-body Keplerian position & velocity in ICRF/ECLIPJ2000 using
 * universal-variable Kepler propagation inside the instantaneous Earth–Moon orbital plane.
 */
function propagateGeocentricCislunarEcliptic(
  depBodyId: string,
  arrBodyId: string,
  fraction: number,
  parkingAltKm: number,
  epoch: Date,
): { rAu: { x: number; y: number; z: number }; vKmS: { x: number; y: number; z: number } } {
  const earthBody = requireCelestialBody('earth');
  const rEarthKm = requireBodyAvailableMetric(
    earthBody.physical.equatorialRadiusKm,
    'Earth',
    'equatorialRadiusKm',
  );
  const muEarth = requireBodyAvailableMetric(earthBody.physical.gmKm3S2, 'Earth', 'gmKm3S2');
  const clampedFrac = Math.max(0, Math.min(1, fraction));
  const rParkKm = rEarthKm + parkingAltKm;
  const rMoonKm = SPACECRAFT_SOLVER_CONFIG.earthMoonMeanDistanceKm;
  const aTransKm = 0.5 * (rParkKm + rMoonKm);
  const vPerigeeKmS = Math.sqrt(muEarth * (2 / rParkKm - 1 / aTransKm));
  const vApogeeKmS = Math.sqrt(muEarth * (2 / rMoonKm - 1 / aTransKm));
  const halfPeriodSec = Math.PI * Math.sqrt((aTransKm * aTransKm * aTransKm) / muEarth);

  const earthState = getBodyEclipticStateKm('earth', epoch);
  const moonState = getBodyEclipticStateKm('moon', epoch);
  const relR = {
    x: moonState.rKm.x - earthState.rKm.x,
    y: moonState.rKm.y - earthState.rKm.y,
    z: moonState.rKm.z - earthState.rKm.z,
  };
  const relV = {
    x: moonState.vKmS.x - earthState.vKmS.x,
    y: moonState.vKmS.y - earthState.vKmS.y,
    z: moonState.vKmS.z - earthState.vKmS.z,
  };
  const moonDir = normalizeVec(relR) ?? { x: 1, y: 0, z: 0 };
  const hHat = normalizeVec(crossVec(relR, relV)) ?? { x: 0, y: 0, z: 1 };
  const isOutbound = depBodyId === 'earth' && arrBodyId === 'moon';
  const uHat = isOutbound ? { x: -moonDir.x, y: -moonDir.y, z: -moonDir.z } : moonDir;
  const vHat = normalizeVec(crossVec(hHat, uHat)) ?? { x: 0, y: 1, z: 0 };

  const r0Mag = isOutbound ? rParkKm : rMoonKm;
  const v0Mag = isOutbound ? vPerigeeKmS : vApogeeKmS;
  const r0Km = { x: r0Mag * uHat.x, y: r0Mag * uHat.y, z: r0Mag * uHat.z };
  const v0KmS = { x: v0Mag * vHat.x, y: v0Mag * vHat.y, z: v0Mag * vHat.z };
  const dtSec = clampedFrac * halfPeriodSec;
  const prop =
    dtSec > 1e-6
      ? propagateKeplerUniversalKm(r0Km, v0KmS, dtSec, muEarth)
      : { rKm: r0Km, vKmS: v0KmS };

  return {
    rAu: {
      x: (earthState.rKm.x + prop.rKm.x) / AU_KM,
      y: (earthState.rKm.y + prop.rKm.y) / AU_KM,
      z: (earthState.rKm.z + prop.rKm.z) / AU_KM,
    },
    vKmS: {
      x: earthState.vKmS.x + prop.vKmS.x,
      y: earthState.vKmS.y + prop.vKmS.y,
      z: earthState.vKmS.z + prop.vKmS.z,
    },
  };
}

export interface SimulationRunOptions {
  runId?: string;
  maxSteps?: number;
  signal?: AbortSignal;
  onProgress?: (progressPct: number) => void;
  completedAtUtc?: string;
}

function buildEmptyFailedState(
  runId: string,
  scenarioId: string,
  scenarioRevision: number,
  lifecycle: 'invalid' | 'cancelled' | 'failed',
  deterministicSeed: number,
  maxSteps: number,
  errors: string[],
  warnings: string[],
  constraints: EngineeringConstraint[],
  massBudget?: MassBudget,
  completedAtUtc: string | null = null,
): SimulationState {
  const zeroPower = {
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
    batteryChargedWh: 0,
    batteryDischargedWh: 0,
    curtailedGenerationWh: 0,
    unmetDemandWh: 0,
    storageCapacityWh: 0,
    usableStorageWh: 0,
    reserveSocFloorWh: 0,
    minBatterySocWh: 0,
    eclipseBasisDisclosure: 'Simulation did not produce telemetry samples.',
    powerState: 'unknown' as const,
    energyStorageState: 'unknown' as const,
  };
  return {
    runId,
    scenarioId,
    scenarioRevision,
    lifecycle,
    engineVersion: ENGINE_VERSION,
    catalogVersion: CATALOG_VERSION,
    progressPct: lifecycle === 'failed' ? 100 : 0,
    phases: [],
    manoeuvres: [],
    samples: [],
    events: [],
    constraints,
    massBudget: massBudget ?? {
      structuralMassKg: 0,
      subsystemDryMassKg: 0,
      payloadMassKg: 0,
      dryMassTotalKg: 0,
      reservesAndMarginsKg: 0,
      storedConsumablesKg: 0,
      usablePropellantKg: null,
      reservePropellantKg: null,
      propellantMassKg: null,
      wetMassTotalKg: null,
      conservationResidualKg: null,
      tankCapacityDisclosure: 'No propulsion solution completed.',
      isComplete: false,
      incompleteReasons: errors.length > 0 ? errors : ['Simulation halted before mass closure.'],
    },
    minPowerBudget: zeroPower,
    worstStoragePowerBudget: zeroPower,
    thermalBudget: {
      internalHeatLoadW: 0,
      estimatedAbsorbedSolarHeatW: 0,
      totalHeatLoadW: 0,
      radiativeRejectionCapacityW: 0,
      netThermalMarginW: 0,
      state: 'unknown',
    },
    consumablesBudget: {
      applicable: false,
      totalMissionDays: 0,
      netWaterKg: 0,
      netOxygenKg: 0,
      dryFoodKg: 0,
      sparePartsKg: 0,
      totalConsumablesKg: 0,
      estimatedTotalGcrSv: null,
      state: 'unknown',
    },
    totalUnmetEnergyWh: 0,
    minBatterySocWh: 0,
    solverSettings: {
      lambertToleranceAu: SPACECRAFT_SOLVER_CONFIG.lambertToleranceAu,
      maxSteps,
      deterministicSeed,
      outboundModel: 'Not solved',
      returnModel: null,
    },
    modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
    warnings,
    errors,
    deterministicSeed,
    completedAtUtc,
  };
}

interface PreparedLegSolutions {
  validScenario: MissionScenario;
  runId: string;
  deterministicSeed: number;
  maxSteps: number;
  baseMs: number;
  isCislunar: boolean;
  phases: ReturnType<typeof buildMissionPhases>;
  consumablesBudget: ReturnType<typeof computeConsumablesBudget>;
  outboundModelName: string;
  returnModelName: string | null;
  outboundLambert: ReturnType<typeof computeLambertMissionTransfer> | null;
  returnLambert: ReturnType<typeof computeLambertMissionTransfer> | null;
  outboundDeltaVs: { depKmS: number; arrKmS: number };
  returnDeltaVs: { depKmS: number; arrKmS: number } | null;
  trajectoryErrors: string[];
  massBudget: MassBudget;
  manoeuvres: ReturnType<typeof computeManoeuvreMassLedger>['manoeuvres'];
  stayEndDay: number;
  totalMissionDays: number;
  dependencyConstraints: EngineeringConstraint[];
}

function prepareSimulationInputs(
  validScenario: MissionScenario,
  options: SimulationRunOptions,
): PreparedLegSolutions {
  const scenarioDigest = sha256Canonical(validScenario);
  const runId =
    options.runId ?? `run-${validScenario.scenarioRevision}-${scenarioDigest.slice(0, 12)}`;
  const deterministicSeed = fnv1aSeed(scenarioDigest);
  const maxSteps = Math.max(
    SPACECRAFT_SOLVER_CONFIG.minAllowedSimulationSteps,
    Math.min(
      SPACECRAFT_SOLVER_CONFIG.maxAllowedSimulationSteps,
      options.maxSteps ?? SPACECRAFT_SOLVER_CONFIG.defaultSimulationMaxSteps,
    ),
  );

  const phases = buildMissionPhases(validScenario);
  const consumablesBudget = computeConsumablesBudget(validScenario);
  const totalMissionDays = consumablesBudget.totalMissionDays;
  const stayEndDay =
    validScenario.outboundTransitDays +
    validScenario.orbitalStayDays +
    validScenario.surfaceStayDays;

  const baseMs = Date.parse(`${validScenario.departureDateUtc.slice(0, 10)}T00:00:00Z`);
  const depEpoch = new Date(baseMs);
  const arrEpoch = new Date(baseMs + validScenario.outboundTransitDays * MS_PER_DAY);
  const returnDepEpoch = new Date(baseMs + stayEndDay * MS_PER_DAY);
  const returnArrEpoch = new Date(baseMs + totalMissionDays * MS_PER_DAY);

  const isCislunar =
    (validScenario.departureBodyId === 'earth' && validScenario.destinationBodyId === 'moon') ||
    (validScenario.departureBodyId === 'moon' && validScenario.destinationBodyId === 'earth');

  const missionClassForTraj = validScenario.missionClass;
  const dryRefKg = Math.max(
    1,
    computeManoeuvreMassLedger(validScenario, null, consumablesBudget.totalConsumablesKg).massBudget
      .dryMassTotalKg,
  );

  let outboundLambert: ReturnType<typeof computeLambertMissionTransfer> | null = null;
  let returnLambert: ReturnType<typeof computeLambertMissionTransfer> | null = null;
  let outboundDeltaVs = { depKmS: 0, arrKmS: 0 };
  let returnDeltaVs: { depKmS: number; arrKmS: number } | null = null;
  let outboundModelName = 'Unavailable';
  let returnModelName: string | null = null;
  const trajectoryErrors: string[] = [];

  // 1. Outbound leg (independent evaluation)
  try {
    if (isCislunar) {
      const hohmannOut = computeHohmannTransfer(
        validScenario.departureBodyId,
        validScenario.destinationBodyId,
        depEpoch,
        {
          ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
          dryMassKg: dryRefKg,
          parkingOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
          arrivalOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
          missionClass: missionClassForTraj,
        },
      );
      outboundModelName = hohmannOut.modelName;
      outboundDeltaVs = {
        depKmS: hohmannOut.deltaVDepartureKmS,
        arrKmS: hohmannOut.deltaVArrivalKmS,
      };
    } else {
      outboundLambert = computeLambertMissionTransfer(
        validScenario.departureBodyId,
        validScenario.destinationBodyId,
        depEpoch,
        arrEpoch,
        {
          ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
          dryMassKg: dryRefKg,
          parkingOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
          arrivalOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
          missionClass: missionClassForTraj,
        },
      );
      outboundModelName = outboundLambert.modelName;
      outboundDeltaVs = {
        depKmS: outboundLambert.deltaVParkingDepKmS,
        arrKmS: outboundLambert.deltaVCaptureArrKmS,
      };
    }
  } catch (err) {
    trajectoryErrors.push(
      err instanceof AstrodynamicsError
        ? `Outbound ${err.code}: ${err.message}`
        : `Outbound trajectory error: ${err instanceof Error ? err.message : 'unknown'}`,
    );
  }

  // 2. Return leg (strictly independent calculation targeting validScenario.departureBodyId!)
  if (validScenario.returnTransitDays > 0) {
    try {
      if (isCislunar) {
        const hohmannRet = computeHohmannTransfer(
          validScenario.destinationBodyId,
          validScenario.departureBodyId,
          returnDepEpoch,
          {
            ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
            dryMassKg: dryRefKg,
            parkingOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
            arrivalOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
            missionClass: missionClassForTraj,
          },
        );
        returnModelName = `Independent Return: ${hohmannRet.modelName}`;
        returnDeltaVs = {
          depKmS: hohmannRet.deltaVDepartureKmS,
          arrKmS: hohmannRet.deltaVArrivalKmS,
        };
      } else {
        returnLambert = computeLambertMissionTransfer(
          validScenario.destinationBodyId,
          validScenario.departureBodyId,
          returnDepEpoch,
          returnArrEpoch,
          {
            ispSeconds: validScenario.spacecraft.propulsion.ispSeconds,
            dryMassKg: dryRefKg,
            parkingOrbitAltitudeKm: validScenario.arrivalOrbitAltitudeKm,
            arrivalOrbitAltitudeKm: validScenario.parkingOrbitAltitudeKm,
            missionClass: missionClassForTraj,
          },
        );
        returnModelName = `Independent Return: ${returnLambert.modelName}`;
        returnDeltaVs = {
          depKmS: returnLambert.deltaVParkingDepKmS,
          arrKmS: returnLambert.deltaVCaptureArrKmS,
        };
      }
    } catch (err) {
      trajectoryErrors.push(
        err instanceof AstrodynamicsError
          ? `Return ${err.code}: ${err.message}`
          : `Return trajectory error: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
  }

  // 3. Build explicit Manoeuvre Plan only when ALL requested legs solved cleanly
  let plannedManoeuvres: PlannedManoeuvre[] | null = null;
  if (
    trajectoryErrors.length === 0 &&
    validScenario.spacecraft.propulsion.supportsImpulsiveHohmannLambert
  ) {
    const depBurnDay = Math.min(1, validScenario.outboundTransitDays * 0.05);
    const plan: PlannedManoeuvre[] = [
      {
        id: 'man-dep-injection',
        phaseId: 'departure_manoeuvre',
        day: depBurnDay,
        epochUtc: new Date(baseMs + depBurnDay * MS_PER_DAY).toISOString(),
        modelId: outboundModelName,
        deltaVKmS: outboundDeltaVs.depKmS,
        assumptions: ['Impulsive hyperbolic departure burn from circular parking orbit.'],
        limitations: ['Omits finite-burn gravity losses.'],
      },
    ];

    if (validScenario.missionClass !== 'flyby' && outboundDeltaVs.arrKmS > 0) {
      plan.push({
        id: 'man-arr-capture',
        phaseId: 'arrival',
        day: validScenario.outboundTransitDays,
        epochUtc: arrEpoch.toISOString(),
        modelId: outboundModelName,
        deltaVKmS: outboundDeltaVs.arrKmS,
        assumptions: ['Impulsive periapsis capture burn into target parking orbit.'],
        limitations: ['Omits aerocapture / EDL descent stages.'],
      });
    }

    if (validScenario.returnTransitDays > 0 && returnDeltaVs) {
      plan.push({
        id: 'man-ret-departure',
        phaseId: 'return_departure',
        day: stayEndDay,
        epochUtc: returnDepEpoch.toISOString(),
        modelId: returnModelName ?? outboundModelName,
        deltaVKmS: returnDeltaVs.depKmS,
        assumptions: [
          `Independent return injection from ${validScenario.destinationBodyId} back to ${validScenario.departureBodyId}.`,
        ],
        limitations: ['Requires synoptic stay timing; finite-burn gravity loss omitted.'],
      });
      if (validScenario.missionClass !== 'flyby' && returnDeltaVs.arrKmS > 0) {
        plan.push({
          id: 'man-ret-capture',
          phaseId: 'return_transfer',
          day: totalMissionDays,
          epochUtc: returnArrEpoch.toISOString(),
          modelId: returnModelName ?? outboundModelName,
          deltaVKmS: returnDeltaVs.arrKmS,
          assumptions: [
            `Impulsive return orbit insertion at ${validScenario.departureBodyId} (${validScenario.parkingOrbitAltitudeKm} km).`,
          ],
          limitations: ['Direct atmospheric entry TPS mass excluded from chemical capture model.'],
        });
      }
    }

    plannedManoeuvres = plan;
  }

  const { massBudget, manoeuvres } = computeManoeuvreMassLedger(
    validScenario,
    plannedManoeuvres,
    consumablesBudget.totalConsumablesKg,
    trajectoryErrors,
  );

  return {
    validScenario,
    runId,
    deterministicSeed,
    maxSteps,
    baseMs,
    isCislunar,
    phases,
    consumablesBudget,
    outboundModelName,
    returnModelName,
    outboundLambert,
    returnLambert,
    outboundDeltaVs,
    returnDeltaVs,
    trajectoryErrors,
    massBudget,
    manoeuvres,
    stayEndDay,
    totalMissionDays,
    dependencyConstraints: validateSpacecraftDependencies(validScenario),
  };
}

function finalizeCompletedState(
  prep: PreparedLegSolutions,
  samples: SimulationSample[],
  events: SimulationState['events'],
  minR: number,
  maxEarthDistSeen: number,
  minPowerBudget: SimulationState['minPowerBudget'],
  worstStoragePowerBudget: SimulationState['worstStoragePowerBudget'],
  totalUnmetEnergyWh: number,
  minBatterySocWh: number,
  options: SimulationRunOptions,
): SimulationState {
  const { validScenario, massBudget, manoeuvres, consumablesBudget, phases } = prep;
  const safeMinR = Number.isFinite(minR) ? minR : 1.0;
  const thermalBudget = computeThermalBudget(validScenario, safeMinR);
  const linkBudget = computeCommunicationsLinkBudget(
    validScenario.spacecraft.communications.band,
    validScenario.spacecraft.communications.transmitPowerW,
    validScenario.spacecraft.communications.antennaDiameterM,
    Math.max(1000, maxEarthDistSeen),
  );

  const reserveFloorWh =
    validScenario.spacecraft.energyStorage.totalCapacityWh *
    validScenario.spacecraft.energyStorage.minReserveSocFraction;
  const storagePass = totalUnmetEnergyWh <= 1e-3 && minBatterySocWh >= reserveFloorWh - 1e-3;

  const constraints: EngineeringConstraint[] = [
    ...prep.dependencyConstraints,
    {
      id: 'mass-conservation',
      category: 'mass',
      label: 'Manoeuvre Mass & Tsiolkovsky Closure',
      state: massBudget.isComplete ? 'satisfied_within_model' : 'unsupported',
      marginDescription: massBudget.isComplete
        ? `Dry ${massBudget.dryMassTotalKg.toFixed(0)} kg, Usable Prop ${(massBudget.usablePropellantKg ?? 0).toFixed(0)} kg, Reserve ${(massBudget.reservePropellantKg ?? 0).toFixed(0)} kg, Wet ${(massBudget.wetMassTotalKg ?? 0).toFixed(0)} kg (residual ${(massBudget.conservationResidualKg ?? 0).toExponential(2)} kg across ${manoeuvres.length} burns).`
        : massBudget.incompleteReasons.join(' '),
      remediationHint: massBudget.tankCapacityDisclosure,
      supportingDatasetIds: [],
    },
    {
      id: 'power-worst-case',
      category: 'power',
      label: `Power Generation Margin (Min @ ${minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU)`,
      state: minPowerBudget.powerState,
      marginDescription: `Generates ${minPowerBudget.totalGenerationW.toFixed(0)} W vs ${minPowerBudget.nominalDemandW.toFixed(0)} W demand (net ${minPowerBudget.instantaneousNetPowerW >= 0 ? '+' : ''}${minPowerBudget.instantaneousNetPowerW.toFixed(0)} W, daily unmet ${minPowerBudget.unmetDemandWh.toFixed(1)} Wh).`,
      remediationHint:
        minPowerBudget.powerState === 'satisfied_within_model'
          ? 'Solar/MMRTG generation covers bus loads under educational daily duty cycle.'
          : 'Increase solar wings, add MMRTG modules, or shed load.',
      supportingDatasetIds: [],
    },
    {
      id: 'energy-storage-eclipse',
      category: 'energy_storage',
      label: 'Coupled Battery SoC & Unmet Demand Check',
      state: storagePass ? 'satisfied_within_model' : 'unsatisfied',
      marginDescription: `Min SoC ${minBatterySocWh.toFixed(0)} Wh (reserve floor ${reserveFloorWh.toFixed(0)} Wh); cumulative unmet energy ${totalUnmetEnergyWh.toFixed(1)} Wh.`,
      remediationHint: storagePass
        ? worstStoragePowerBudget.eclipseBasisDisclosure
        : 'Battery depleted below reserve floor or daytime/eclipse generation failed to sustain bus demand; add storage or solar/MMRTG power.',
      supportingDatasetIds: [],
    },
    {
      id: 'thermal-radiative',
      category: 'thermal',
      label: `Radiative Thermal Rejection (Peak Solar @ ${safeMinR.toFixed(2)} AU)`,
      state: thermalBudget.state,
      marginDescription: `Radiator rejection ${thermalBudget.radiativeRejectionCapacityW.toFixed(0)} W vs heat load ${thermalBudget.totalHeatLoadW.toFixed(0)} W (margin ${thermalBudget.netThermalMarginW >= 0 ? '+' : ''}${thermalBudget.netThermalMarginW.toFixed(0)} W).`,
      remediationHint:
        thermalBudget.state === 'satisfied_within_model'
          ? 'Stefan-Boltzmann radiative rejection balances internal + absorbed solar heat.'
          : 'Add deployable thermal radiator panels.',
      supportingDatasetIds: [],
    },
    {
      id: 'comms-max-range',
      category: 'communications',
      label: `Geometric ${linkBudget.band}-Band Link Telemetry (${linkBudget.distanceAu.toFixed(2)} AU Max)`,
      state: 'unknown',
      marginDescription: `Calculated FSPL ${linkBudget.freeSpacePathLossDb.toFixed(1)} dB, EIRP ${linkBudget.eirpDbW.toFixed(1)} dBW, light time ${linkBudget.oneWayLightTimeSec.toFixed(1)} s; receiver G/T, throughput & conjunction outages remain unknown.`,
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
            : `Net consumables ${consumablesBudget.totalConsumablesKg.toFixed(0)} kg; radiation dose unknown/unmodeled.`,
      remediationHint: 'Chronic GCR estimate omits acute SPE events.',
      supportingDatasetIds: [],
    },
  ];

  const warnings: string[] = [];
  if (minPowerBudget.powerState === 'unsatisfied') {
    warnings.push(
      `Power deficit (${minPowerBudget.instantaneousNetPowerW.toFixed(0)} W) at ${minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU.`,
    );
  }
  if (!storagePass) {
    warnings.push(
      `Battery depletion / unmet energy (${totalUnmetEnergyWh.toFixed(1)} Wh unmet; min SoC ${minBatterySocWh.toFixed(0)} Wh).`,
    );
  }
  if (thermalBudget.state === 'unsatisfied') {
    warnings.push(`Thermal rejection shortfall (${thermalBudget.netThermalMarginW.toFixed(0)} W).`);
  }

  const endEpoch = new Date(prep.baseMs + prep.totalMissionDays * MS_PER_DAY).toISOString();

  return {
    runId: prep.runId,
    scenarioId: validScenario.id,
    scenarioRevision: validScenario.scenarioRevision,
    lifecycle: 'completed',
    engineVersion: ENGINE_VERSION,
    catalogVersion: CATALOG_VERSION,
    progressPct: 100,
    phases,
    manoeuvres,
    samples,
    events,
    constraints,
    massBudget,
    minPowerBudget,
    worstStoragePowerBudget,
    thermalBudget,
    consumablesBudget,
    totalUnmetEnergyWh,
    minBatterySocWh,
    solverSettings: {
      lambertToleranceAu: SPACECRAFT_SOLVER_CONFIG.lambertToleranceAu,
      maxSteps: prep.maxSteps,
      deterministicSeed: prep.deterministicSeed,
      outboundModel: prep.outboundModelName,
      returnModel: prep.returnModelName,
    },
    modelCredibilityIds: MODEL_CREDIBILITY_RECORDS.map((m) => m.modelId),
    warnings,
    errors: [],
    deterministicSeed: prep.deterministicSeed,
    completedAtUtc: options.completedAtUtc ?? endEpoch,
  };
}

function evaluateStepSample(
  prep: PreparedLegSolutions,
  i: number,
  batterySocWh: number,
  previousSamplePos: { x: number; y: number; z: number } | null,
  previousDistanceTravelledAu: number,
  previousPhase: string,
): {
  sample: SimulationSample;
  nextSocWh: number;
  minSocWh: number;
  unmetDemandWh: number;
  powerAtSample: ReturnType<typeof computePowerAndEnergyBudget>;
  newEvent: SimulationState['events'][number] | null;
  distanceTravelledAu: number;
} {
  const { validScenario, totalMissionDays, maxSteps, baseMs, stayEndDay } = prep;
  const elapsedDays = totalMissionDays * (i / maxSteps);
  const dtDays = i === 0 ? 0 : totalMissionDays / maxSteps;
  const epoch = new Date(baseMs + elapsedDays * MS_PER_DAY);
  const epochUtc = epoch.toISOString();
  const phaseId = phaseAtDay(prep.phases, elapsedDays);

  let newEvent: SimulationState['events'][number] | null = null;
  if (phaseId !== previousPhase) {
    newEvent = {
      day: elapsedDays,
      epochUtc,
      severity: 'info',
      phaseId,
      message: `Entered mission phase: ${phaseId.replace(/_/g, ' ')}.`,
    };
  }

  let positionEclipticAu: { x: number; y: number; z: number };
  let velocityEclipticKmS: { x: number; y: number; z: number };
  let propagationStatus: SimulationSample['propagationStatus'];

  if (prep.isCislunar) {
    if (elapsedDays <= validScenario.outboundTransitDays) {
      const frac = elapsedDays / Math.max(1e-6, validScenario.outboundTransitDays);
      const geo = propagateGeocentricCislunarEcliptic(
        validScenario.departureBodyId,
        validScenario.destinationBodyId,
        frac,
        validScenario.parkingOrbitAltitudeKm,
        epoch,
      );
      positionEclipticAu = geo.rAu;
      velocityEclipticKmS = geo.vKmS;
      propagationStatus = 'geocentric_patched_keplerian';
    } else if (elapsedDays <= stayEndDay) {
      const destState = getBodyEclipticStateKm(validScenario.destinationBodyId, epoch);
      positionEclipticAu = {
        x: destState.rKm.x / AU_KM,
        y: destState.rKm.y / AU_KM,
        z: destState.rKm.z / AU_KM,
      };
      velocityEclipticKmS = destState.vKmS;
      propagationStatus = 'ephemeris_body_bound';
    } else {
      const frac = (elapsedDays - stayEndDay) / Math.max(1e-6, validScenario.returnTransitDays);
      const geo = propagateGeocentricCislunarEcliptic(
        validScenario.destinationBodyId,
        validScenario.departureBodyId,
        frac,
        validScenario.parkingOrbitAltitudeKm,
        epoch,
      );
      positionEclipticAu = geo.rAu;
      velocityEclipticKmS = geo.vKmS;
      propagationStatus = 'geocentric_patched_keplerian';
    }
  } else if (elapsedDays <= validScenario.outboundTransitDays && prep.outboundLambert) {
    const tSec = elapsedDays * SECONDS_PER_DAY;
    const prop = propagateKeplerUniversalKm(
      prep.outboundLambert.initialPositionKm,
      prep.outboundLambert.initialVelocityKmS,
      tSec,
      GM_KM3_S2.sun,
    );
    positionEclipticAu = {
      x: prop.rKm.x / AU_KM,
      y: prop.rKm.y / AU_KM,
      z: prop.rKm.z / AU_KM,
    };
    velocityEclipticKmS = prop.vKmS;
    propagationStatus = 'propagated_keplerian';
  } else if (elapsedDays <= stayEndDay) {
    const destState = getBodyEclipticStateKm(validScenario.destinationBodyId, epoch);
    positionEclipticAu = {
      x: destState.rKm.x / AU_KM,
      y: destState.rKm.y / AU_KM,
      z: destState.rKm.z / AU_KM,
    };
    velocityEclipticKmS = destState.vKmS;
    propagationStatus = 'ephemeris_body_bound';
  } else if (prep.returnLambert) {
    const tSec = (elapsedDays - stayEndDay) * SECONDS_PER_DAY;
    const prop = propagateKeplerUniversalKm(
      prep.returnLambert.initialPositionKm,
      prep.returnLambert.initialVelocityKmS,
      tSec,
      GM_KM3_S2.sun,
    );
    positionEclipticAu = {
      x: prop.rKm.x / AU_KM,
      y: prop.rKm.y / AU_KM,
      z: prop.rKm.z / AU_KM,
    };
    velocityEclipticKmS = prop.vKmS;
    propagationStatus = 'propagated_keplerian';
  } else {
    const depState = getBodyEclipticStateKm(validScenario.departureBodyId, epoch);
    positionEclipticAu = {
      x: depState.rKm.x / AU_KM,
      y: depState.rKm.y / AU_KM,
      z: depState.rKm.z / AU_KM,
    };
    velocityEclipticKmS = depState.vKmS;
    propagationStatus = 'ephemeris_body_bound';
  }

  const velocityKmS = Math.hypot(
    velocityEclipticKmS.x,
    velocityEclipticKmS.y,
    velocityEclipticKmS.z,
  );
  const stepDistAu = previousSamplePos ? distanceAu(previousSamplePos, positionEclipticAu) : 0;
  const distanceTravelledAu = previousDistanceTravelledAu + stepDistAu;

  const rAu = Math.hypot(positionEclipticAu.x, positionEclipticAu.y, positionEclipticAu.z);
  const earthState = getBodyEclipticStateKm('earth', epoch);
  const earthAu = {
    x: earthState.rKm.x / AU_KM,
    y: earthState.rKm.y / AU_KM,
    z: earthState.rKm.z / AU_KM,
  };
  const earthDistKm = Math.max(6600, distanceAu(positionEclipticAu, earthAu) * AU_KM);
  const oneWayLightTimeSec = earthDistKm / SPEED_OF_LIGHT_KM_S;

  const capWh = validScenario.spacecraft.energyStorage.totalCapacityWh;
  const reserveFloorWh = capWh * validScenario.spacecraft.energyStorage.minReserveSocFraction;
  const powerAtSample = computePowerAndEnergyBudget(
    validScenario,
    Math.max(1e-4, rAu),
    elapsedDays / 365.25,
    batterySocWh,
  );

  const batteryStep = integrateBatteryStep({
    currentSocWh: batterySocWh,
    solarGenerationW: powerAtSample.instantaneousSolarGenerationW,
    auxiliaryNuclearGenerationW: powerAtSample.auxiliaryNuclearGenerationW,
    demandW: powerAtSample.nominalDemandW,
    capacityWh: capWh,
    reserveSocFloorWh: reserveFloorWh,
    chargeEfficiency: validScenario.spacecraft.energyStorage.chargeEfficiency,
    dischargeEfficiency: validScenario.spacecraft.energyStorage.dischargeEfficiency,
    eclipseHoursPerDay: validScenario.eclipseDurationHoursPerDay,
    dtDays,
  });

  const remainingFrac = totalMissionDays > 0 ? Math.max(0, 1 - elapsedDays / totalMissionDays) : 0;
  const remainingConsumablesKg = prep.consumablesBudget.totalConsumablesKg * remainingFrac;

  let remainingPropKg = prep.massBudget.propellantMassKg ?? 0;
  if (prep.manoeuvres.length > 0) {
    const executed = prep.manoeuvres.filter((m) => m.day <= elapsedDays + 1e-6);
    if (executed.length > 0) {
      remainingPropKg = executed[executed.length - 1]!.remainingPropellantKg;
    }
  }
  const dryPlusReservesKg = prep.massBudget.dryMassTotalKg + prep.massBudget.reservesAndMarginsKg;
  const remainingSpacecraftMassKg = dryPlusReservesKg + remainingConsumablesKg + remainingPropKg;

  const cumulativeGcrSv =
    prep.consumablesBudget.estimatedTotalGcrSv !== null && totalMissionDays > 0
      ? prep.consumablesBudget.estimatedTotalGcrSv * (elapsedDays / totalMissionDays)
      : null;

  return {
    sample: {
      stepIndex: i,
      elapsedDays,
      epochUtc,
      phaseId,
      referenceFrame: 'J2000 Ecliptic (ECLIPJ2000)',
      propagationStatus,
      positionEclipticAu,
      velocityEclipticKmS,
      velocityKmS,
      distanceTravelledAu,
      remainingDays: Math.max(0, totalMissionDays - elapsedDays),
      heliocentricDistanceAu: rAu,
      earthDistanceKm: earthDistKm,
      oneWayLightTimeSec,
      powerGeneratedW: powerAtSample.totalGenerationW,
      powerDemandW: powerAtSample.nominalDemandW,
      batterySocWh: batteryStep.nextSocWh,
      unmetEnergyWh: batteryStep.unmetDemandWh,
      remainingConsumablesKg,
      remainingSpacecraftMassKg,
      cumulativeGcrSv,
    },
    nextSocWh: batteryStep.nextSocWh,
    minSocWh: batteryStep.minSocWh,
    unmetDemandWh: batteryStep.unmetDemandWh,
    powerAtSample,
    newEvent,
    distanceTravelledAu,
  };
}

function validateAndPrepare(
  scenario: MissionScenario,
  options: SimulationRunOptions,
): { earlyReturn: SimulationState | null; prep: PreparedLegSolutions | null } {
  const parsed = MissionScenarioSchema.safeParse(scenario);
  const digest = sha256Canonical(scenario);
  const fallbackRunId =
    options.runId ?? `run-${scenario.scenarioRevision || 1}-${digest.slice(0, 12)}`;
  const seed = fnv1aSeed(digest);
  const maxSteps = Math.max(
    SPACECRAFT_SOLVER_CONFIG.minAllowedSimulationSteps,
    Math.min(
      SPACECRAFT_SOLVER_CONFIG.maxAllowedSimulationSteps,
      options.maxSteps ?? SPACECRAFT_SOLVER_CONFIG.defaultSimulationMaxSteps,
    ),
  );

  if (!parsed.success) {
    return {
      earlyReturn: buildEmptyFailedState(
        fallbackRunId,
        scenario.id || 'invalid-scenario',
        scenario.scenarioRevision || 1,
        'invalid',
        seed,
        maxSteps,
        parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        [],
        [],
      ),
      prep: null,
    };
  }

  if (options.signal?.aborted) {
    return {
      earlyReturn: buildEmptyFailedState(
        fallbackRunId,
        parsed.data.id,
        parsed.data.scenarioRevision,
        'cancelled',
        seed,
        maxSteps,
        [],
        ['Simulation cancelled before start.'],
        validateSpacecraftDependencies(parsed.data),
      ),
      prep: null,
    };
  }

  const prep = prepareSimulationInputs(parsed.data, { ...options, runId: fallbackRunId, maxSteps });

  // CRITICAL SCIENTIFIC GATE (§4, §5): Never publish fabricated samples on trajectory failure!
  if (prep.trajectoryErrors.length > 0) {
    const failState = buildEmptyFailedState(
      prep.runId,
      prep.validScenario.id,
      prep.validScenario.scenarioRevision,
      'failed',
      prep.deterministicSeed,
      prep.maxSteps,
      prep.trajectoryErrors,
      [
        'Trajectory propagation aborted without fabricating delta-v or artificial orbital coordinates.',
      ],
      prep.dependencyConstraints,
      prep.massBudget,
      null,
    );
    failState.phases = prep.phases;
    failState.consumablesBudget = prep.consumablesBudget;
    failState.solverSettings.outboundModel = prep.outboundModelName;
    failState.solverSettings.returnModel = prep.returnModelName;
    return { earlyReturn: failState, prep: null };
  }

  return { earlyReturn: null, prep };
}

function createStepAccumulator(prep: PreparedLegSolutions) {
  const samples: SimulationSample[] = [];
  const events: SimulationState['events'] = [];
  let batterySocWh = prep.validScenario.spacecraft.energyStorage.totalCapacityWh;
  let minBatterySocWh = batterySocWh;
  let totalUnmetEnergyWh = 0;
  let minR = Number.POSITIVE_INFINITY;
  let maxEarthDistSeen = 0;
  let minNetPowerSeen = Number.POSITIVE_INFINITY;
  let minPowerBudget = computePowerAndEnergyBudget(prep.validScenario, 1.0, 0, batterySocWh);
  let worstStoragePowerBudget = minPowerBudget;
  let worstSocGap = Number.NEGATIVE_INFINITY;
  let previousPhase = '';
  let previousPos: { x: number; y: number; z: number } | null = null;
  let distanceTravelledAu = 0;

  return {
    step(i: number) {
      const res = evaluateStepSample(
        prep,
        i,
        batterySocWh,
        previousPos,
        distanceTravelledAu,
        previousPhase,
      );
      samples.push(res.sample);
      if (res.newEvent) {
        events.push(res.newEvent);
        previousPhase = res.sample.phaseId;
      }

      batterySocWh = res.nextSocWh;
      minBatterySocWh = Math.min(minBatterySocWh, res.minSocWh);
      totalUnmetEnergyWh += res.unmetDemandWh;
      previousPos = res.sample.positionEclipticAu;
      distanceTravelledAu = res.distanceTravelledAu;
      minR = Math.min(minR, res.sample.heliocentricDistanceAu);
      maxEarthDistSeen = Math.max(maxEarthDistSeen, res.sample.earthDistanceKm);

      if (res.powerAtSample.instantaneousNetPowerW < minNetPowerSeen) {
        minNetPowerSeen = res.powerAtSample.instantaneousNetPowerW;
        minPowerBudget = res.powerAtSample;
      }

      const storageGapScore =
        res.unmetDemandWh * 1000 + (res.powerAtSample.storageCapacityWh - res.minSocWh);
      if (storageGapScore > worstSocGap) {
        worstSocGap = storageGapScore;
        worstStoragePowerBudget = {
          ...res.powerAtSample,
          minBatterySocWh: res.minSocWh,
          unmetDemandWh: res.unmetDemandWh,
        };
      }
    },
    finalize(options: SimulationRunOptions) {
      return finalizeCompletedState(
        prep,
        samples,
        events,
        minR,
        maxEarthDistSeen,
        minPowerBudget,
        worstStoragePowerBudget,
        totalUnmetEnergyWh,
        minBatterySocWh,
        options,
      );
    },
  };
}

/** Synchronous deterministic simulation over validated mission phases and propagated orbits. */
export function runDeterministicMissionSimulation(
  scenario: MissionScenario,
  options: SimulationRunOptions = {},
): SimulationState {
  const { earlyReturn, prep } = validateAndPrepare(scenario, options);
  if (earlyReturn || !prep) return earlyReturn!;

  const acc = createStepAccumulator(prep);
  for (let i = 0; i <= prep.maxSteps; i++) {
    if (options.signal?.aborted) {
      return buildEmptyFailedState(
        prep.runId,
        prep.validScenario.id,
        prep.validScenario.scenarioRevision,
        'cancelled',
        prep.deterministicSeed,
        prep.maxSteps,
        [],
        ['Simulation cancelled by AbortSignal.'],
        prep.dependencyConstraints,
        prep.massBudget,
      );
    }
    acc.step(i);
    if (
      options.onProgress &&
      (i % SPACECRAFT_SOLVER_CONFIG.cooperativeYieldStepCadence === 0 || i === prep.maxSteps)
    ) {
      options.onProgress(Math.round((i / prep.maxSteps) * 100));
    }
  }

  return acc.finalize(options);
}

/**
 * Cooperative chunked async simulation for Web Workers so incoming `cancel` messages interrupt
 * active work cleanly between bounded step batches without blocking the worker event loop.
 */
export async function runDeterministicMissionSimulationAsync(
  scenario: MissionScenario,
  options: SimulationRunOptions = {},
): Promise<SimulationState> {
  const { earlyReturn, prep } = validateAndPrepare(scenario, options);
  if (earlyReturn || !prep) return earlyReturn!;

  const acc = createStepAccumulator(prep);
  for (let i = 0; i <= prep.maxSteps; i++) {
    if (options.signal?.aborted) {
      return buildEmptyFailedState(
        prep.runId,
        prep.validScenario.id,
        prep.validScenario.scenarioRevision,
        'cancelled',
        prep.deterministicSeed,
        prep.maxSteps,
        [],
        ['Simulation interrupted cooperatively by AbortSignal.'],
        prep.dependencyConstraints,
        prep.massBudget,
      );
    }
    acc.step(i);
    if (i % SPACECRAFT_SOLVER_CONFIG.cooperativeYieldStepCadence === 0) {
      options.onProgress?.(Math.round((i / prep.maxSteps) * 100));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  options.onProgress?.(100);
  return acc.finalize(options);
}
