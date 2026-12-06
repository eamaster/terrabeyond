import {
  AU_KM,
  type ConsumablesBudget,
  type MassBudget,
  type MissionPhase,
  type MissionScenario,
  type PowerBudget,
  SOLAR_CONSTANT_1AU_W_M2,
  SPEED_OF_LIGHT_KM_S,
  STEFAN_BOLTZMANN_W_M2_K4,
  type ThermalBudget,
} from '@terrabeyond/domain';
import { evaluateHumanSurvivalScenario } from '../humanSurvival.js';
import { computeTsiolkovskyMass } from '../trajectories.js';
import { getComponentById } from './catalog.js';

const MS_PER_DAY = 86_400_000;

function addDaysIso(startUtc: string, daysOffset: number): string {
  const baseMs = Date.parse(`${startUtc.slice(0, 10)}T00:00:00Z`);
  return new Date(baseMs + daysOffset * MS_PER_DAY).toISOString();
}

/** Build ordered non-overlapping mission phases covering departure, transfer, stay, and return. */
export function buildMissionPhases(scenario: MissionScenario): MissionPhase[] {
  const phases: MissionPhase[] = [];
  let cursorDay = 0;

  const pushPhase = (
    id: MissionPhase['id'],
    label: string,
    durationDays: number,
    referenceFrame: string,
    applicablePhysics: string,
    limitations: string[],
    consumablesActive: boolean,
  ) => {
    const startDay = cursorDay;
    const endDay = cursorDay + durationDays;
    phases.push({
      id,
      label,
      startDay,
      endDay,
      durationDays,
      startEpochUtc: addDaysIso(scenario.departureDateUtc, startDay),
      endEpochUtc: addDaysIso(scenario.departureDateUtc, endDay),
      referenceFrame,
      applicablePhysics,
      limitations,
      consumablesActive,
    });
    cursorDay = endDay;
  };

  const depOrbitDays = Math.min(1, scenario.outboundTransitDays * 0.05);
  pushPhase(
    'departure_orbit',
    `Parking Orbit (${scenario.departureBodyId.toUpperCase()} ${scenario.parkingOrbitAltitudeKm} km)`,
    depOrbitDays,
    'Body-Centric Equatorial J2000',
    'Circular parking orbit baseline before departure injection.',
    ['Pre-injection countdown & checkout simplified into parking departure arc.'],
    true,
  );

  const manoeuvreDays = Math.min(
    1,
    Math.max(0.1, (scenario.outboundTransitDays - depOrbitDays) * 0.05),
  );
  pushPhase(
    'departure_manoeuvre',
    'Hyperbolic Departure Injection Burn',
    manoeuvreDays,
    'Patched-Conic Asymptote (ECLIPJ2000)',
    'Impulsive hyperbolic excess velocity vis-viva split + Oberth departure delta-v.',
    ['Finite-burn gravity losses omitted by impulsive assumption.'],
    true,
  );

  const outboundCruiseDays = Math.max(
    0,
    scenario.outboundTransitDays - depOrbitDays - manoeuvreDays,
  );
  pushPhase(
    'interplanetary_transfer',
    'Outbound Interplanetary Coast & TCM Windows',
    outboundCruiseDays,
    'Heliocentric Ecliptic J2000',
    'Keplerian two-body universal-variable transfer ellipse with inverse-square solar irradiance.',
    ['Excludes planetary third-body perturbations and solar radiation pressure trajectory drift.'],
    true,
  );

  const arrivalDurationDays =
    scenario.orbitalStayDays > 0 ? Math.min(1, scenario.orbitalStayDays * 0.1) : 0;
  pushPhase(
    'arrival',
    scenario.missionClass === 'flyby'
      ? `Closest Approach Flyby (${scenario.destinationBodyId})`
      : `Arrival & Capture (${scenario.arrivalOrbitAltitudeKm} km)`,
    arrivalDurationDays,
    `${scenario.destinationBodyId.toUpperCase()} Body-Centric`,
    scenario.missionClass === 'flyby'
      ? 'Zero-capture flyby (deltaV_capture = 0 km/s).'
      : 'Impulsive periapsis capture burn into circular target orbit.',
    ['Omits aerocapture/EDL thermal entry loads for landers.'],
    true,
  );

  const orbitalOpsDays = Math.max(0, scenario.orbitalStayDays - arrivalDurationDays);
  if (orbitalOpsDays > 0) {
    pushPhase(
      'orbital_operations',
      'Target Orbital Science & Relay Operations',
      orbitalOpsDays,
      `${scenario.destinationBodyId.toUpperCase()} Body-Centric`,
      'Ephemeris tracking around destination heliocentric distance + eclipse duty cycle.',
      ['Assumes fixed daily eclipse budget rather than full beta-angle orbital precession.'],
      true,
    );
  }

  if (scenario.surfaceStayDays > 0) {
    pushPhase(
      'surface_operations',
      'Destination Surface Operations',
      scenario.surfaceStayDays,
      `${scenario.destinationBodyId.toUpperCase()} Body-Fixed Surface`,
      'Surface duration consumables & GCR radiation exposure accounting.',
      [
        'Surface dust optical depth transients require sensitivity sweeps (not weather-forecasted).',
      ],
      true,
    );
  }

  if (scenario.returnTransitDays > 0) {
    const returnBurnDays = Math.min(1, scenario.returnTransitDays * 0.05);
    pushPhase(
      'return_departure',
      'Trans-Earth Injection Departure',
      returnBurnDays,
      'Patched-Conic Return Asymptote',
      'Impulsive escape burn from target parking orbit.',
      ['Requires real planetary synodic alignment; simplified return symmetry warning applies.'],
      true,
    );
    pushPhase(
      'return_transfer',
      'Inbound Interplanetary Cruise to Earth',
      Math.max(0, scenario.returnTransitDays - returnBurnDays),
      'Heliocentric Ecliptic J2000',
      'Heliocentric cruise back to 1 AU.',
      ['Direct Earth atmospheric reentry TPS heating excluded from mass ledger.'],
      true,
    );
  }

  pushPhase(
    'mission_termination',
    scenario.returnTransitDays > 0 ? 'Earth Arrival / End of Simulation' : 'End of Mission Phase',
    0,
    'ICRF / ECLIPJ2000',
    'Terminal ledger audit checkpoint.',
    ['Post-mission disposal / Earth entry capsule recovery is outside orbital simulation scope.'],
    false,
  );

  return phases;
}

/** Sum steady nominal electrical demand (W) across enabled catalog components. */
export function computeNominalPowerDemandW(scenario: MissionScenario): number {
  let demandW = 0;
  for (const mod of scenario.spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (def) demandW += def.powerDemandW * mod.quantity;
  }
  return demandW;
}

/** Sum internal heat load (W) across enabled catalog components. */
export function computeInternalHeatLoadW(scenario: MissionScenario): number {
  let heatW = 0;
  for (const mod of scenario.spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (def) heatW += def.heatLoadW * mod.quantity;
  }
  return heatW;
}

/**
 * Compute steady-state solar + auxiliary nuclear power balance and daily eclipse energy
 * conservation at a specified heliocentric distance `heliocentricDistanceAu`.
 */
export function computePowerAndEnergyBudget(
  scenario: MissionScenario,
  heliocentricDistanceAu: number,
  elapsedYears: number,
): PowerBudget {
  if (!Number.isFinite(heliocentricDistanceAu) || heliocentricDistanceAu <= 0) {
    throw new RangeError('heliocentricDistanceAu must be positive and finite');
  }
  const rAu = heliocentricDistanceAu;
  const solarFluxWM2 = SOLAR_CONSTANT_1AU_W_M2 / (rAu * rAu);
  const degradationFactor = Math.pow(
    Math.max(0.1, 1 - scenario.spacecraft.power.degradationPerYearPct / 100),
    Math.max(0, elapsedYears),
  );

  const instantaneousSolarGenerationW =
    solarFluxWM2 *
    scenario.spacecraft.power.solarArrayAreaM2 *
    scenario.spacecraft.power.solarCellEfficiency *
    scenario.spacecraft.power.pointingCosineFactor *
    scenario.spacecraft.power.systemLossFactor *
    degradationFactor;

  const auxiliaryNuclearGenerationW = scenario.spacecraft.power.auxiliaryNuclearPowerW;
  const totalGenerationW = instantaneousSolarGenerationW + auxiliaryNuclearGenerationW;
  const nominalDemandW = computeNominalPowerDemandW(scenario);
  const instantaneousNetPowerW = totalGenerationW - nominalDemandW;

  const eclipseHours = scenario.eclipseDurationHoursPerDay;
  const sunlitHours = 24 - eclipseHours;
  const eclipseNetLoadW = Math.max(0, nominalDemandW - auxiliaryNuclearGenerationW);
  const eclipseEnergyDeficitWh =
    (eclipseNetLoadW * eclipseHours) / scenario.spacecraft.energyStorage.dischargeEfficiency;
  const dailyEnergyGeneratedWh =
    instantaneousSolarGenerationW * sunlitHours + auxiliaryNuclearGenerationW * 24;
  // Daily generation target covers sunlit demand, nuclear eclipse offset, and battery round-trip recharge losses.
  const requiredDailyEnergyWh =
    nominalDemandW * sunlitHours +
    Math.min(auxiliaryNuclearGenerationW, nominalDemandW) * eclipseHours +
    eclipseEnergyDeficitWh / scenario.spacecraft.energyStorage.chargeEfficiency;
  const dailyEnergyDemandWh = requiredDailyEnergyWh;

  const storageCapacityWh = scenario.spacecraft.energyStorage.totalCapacityWh;
  const usableStorageWh =
    storageCapacityWh * (1 - scenario.spacecraft.energyStorage.minReserveSocFraction);

  const powerState =
    instantaneousNetPowerW >= 0 && dailyEnergyGeneratedWh >= requiredDailyEnergyWh
      ? 'satisfied_within_model'
      : 'unsatisfied';

  const energyStorageState =
    eclipseEnergyDeficitWh <= usableStorageWh ? 'satisfied_within_model' : 'unsatisfied';

  return {
    heliocentricDistanceAu: rAu,
    solarFluxWM2,
    instantaneousSolarGenerationW,
    auxiliaryNuclearGenerationW,
    totalGenerationW,
    nominalDemandW,
    instantaneousNetPowerW,
    dailyEnergyGeneratedWh,
    dailyEnergyDemandWh,
    eclipseEnergyDeficitWh,
    storageCapacityWh,
    usableStorageWh,
    powerState,
    energyStorageState,
  };
}

/**
 * Compute radiative thermal balance at `minHeliocentricDistanceAu` using Stefan-Boltzmann
 * radiative rejection `eps * sigma * A * T^4`.
 */
export function computeThermalBudget(
  scenario: MissionScenario,
  minHeliocentricDistanceAu: number,
): ThermalBudget {
  if (!Number.isFinite(minHeliocentricDistanceAu) || minHeliocentricDistanceAu <= 0) {
    throw new RangeError('minHeliocentricDistanceAu must be positive and finite');
  }
  const internalHeatLoadW = computeInternalHeatLoadW(scenario);
  const solarFluxWM2 =
    SOLAR_CONSTANT_1AU_W_M2 / (minHeliocentricDistanceAu * minHeliocentricDistanceAu);
  // Conceptual two-sided edge-oriented solar view factor (~0.25 average projected absorption)
  const estimatedAbsorbedSolarHeatW =
    scenario.spacecraft.thermal.radiatorAreaM2 *
    scenario.spacecraft.thermal.solarAbsorptance *
    solarFluxWM2 *
    0.25;
  const totalHeatLoadW = internalHeatLoadW + estimatedAbsorbedSolarHeatW;
  const radiativeRejectionCapacityW =
    scenario.spacecraft.thermal.emissivity *
    STEFAN_BOLTZMANN_W_M2_K4 *
    scenario.spacecraft.thermal.radiatorAreaM2 *
    Math.pow(scenario.spacecraft.thermal.radiatorTempK, 4);

  const netThermalMarginW = radiativeRejectionCapacityW - totalHeatLoadW;
  return {
    internalHeatLoadW,
    estimatedAbsorbedSolarHeatW,
    totalHeatLoadW,
    radiativeRejectionCapacityW,
    netThermalMarginW,
    state: netThermalMarginW >= 0 ? 'satisfied_within_model' : 'unsatisfied',
  };
}

export interface CommunicationsLinkBudget {
  band: 'S' | 'X' | 'Ka';
  carrierFrequencyGHz: number;
  distanceKm: number;
  distanceAu: number;
  oneWayLightTimeSec: number;
  freeSpacePathLossDb: number;
  eirpDbW: number;
  limitationNote: string;
}

/** Compute Friis free-space path loss and one-way light time at distance `distanceKm`. */
export function computeCommunicationsLinkBudget(
  band: 'S' | 'X' | 'Ka',
  transmitPowerW: number,
  antennaDiameterM: number,
  distanceKm: number,
): CommunicationsLinkBudget {
  const freqGHz = band === 'S' ? 2.25 : band === 'X' ? 8.4 : 32.0;
  const wavelengthM = 299_792_458 / (freqGHz * 1e9);
  const safeDistanceKm = Math.max(1000, distanceKm);
  const distanceM = safeDistanceKm * 1000;
  const freeSpacePathLossDb = 20 * Math.log10((4 * Math.PI * distanceM) / wavelengthM);

  const apertureEfficiency = 0.6;
  const antennaGainLinear =
    apertureEfficiency * Math.pow((Math.PI * Math.max(0.2, antennaDiameterM)) / wavelengthM, 2);
  const eirpDbW = 10 * Math.log10(Math.max(1, transmitPowerW) * antennaGainLinear);

  return {
    band,
    carrierFrequencyGHz: freqGHz,
    distanceKm: safeDistanceKm,
    distanceAu: safeDistanceKm / AU_KM,
    oneWayLightTimeSec: safeDistanceKm / SPEED_OF_LIGHT_KM_S,
    freeSpacePathLossDb,
    eirpDbW,
    limitationNote:
      'Friis free-space loss only; atmospheric rain fade, DSN pointing losses, and solar conjunction blackouts excluded.',
  };
}

/**
 * Compute crewed consumables & chronic GCR radiation budget by delegating directly to the
 * single authoritative `evaluateHumanSurvivalScenario` engine.
 */
export function computeConsumablesBudget(scenario: MissionScenario): ConsumablesBudget {
  const totalMissionDays =
    scenario.outboundTransitDays +
    scenario.orbitalStayDays +
    scenario.surfaceStayDays +
    scenario.returnTransitDays;

  if (scenario.crewSize === 0) {
    return {
      applicable: false,
      totalMissionDays,
      netWaterKg: 0,
      netOxygenKg: 0,
      dryFoodKg: 0,
      sparePartsKg: 0,
      totalConsumablesKg: 0,
      estimatedTotalGcrSv: null,
      state: 'not_applicable',
    };
  }

  let survival;
  try {
    survival = evaluateHumanSurvivalScenario({
      destinationBodyId: scenario.destinationBodyId,
      crewSize: scenario.crewSize,
      phaseDurations: {
        outboundTransitDays: scenario.outboundTransitDays,
        orbitalStayDays: scenario.orbitalStayDays,
        surfaceStayDays: scenario.surfaceStayDays,
        returnTransitDays: scenario.returnTransitDays,
      },
      waterRecyclingEfficiency: scenario.spacecraft.lifeSupport.waterRecyclingEfficiency,
      oxygenRecyclingEfficiency: scenario.spacecraft.lifeSupport.oxygenRecyclingEfficiency,
      habitatShieldingGcm2: scenario.spacecraft.habitat.shieldingGcm2,
    });
  } catch {
    return {
      applicable: true,
      totalMissionDays,
      netWaterKg: 0,
      netOxygenKg: 0,
      dryFoodKg: 0,
      sparePartsKg: 0,
      totalConsumablesKg: 0,
      estimatedTotalGcrSv: null,
      state: 'unsupported',
    };
  }

  const surfaceFraction = totalMissionDays > 0 ? scenario.surfaceStayDays / totalMissionDays : 0;
  const waterReductionFactor = 1 - (scenario.isruWaterReductionPct / 100) * surfaceFraction;
  const netWaterKg = Math.max(0, survival.netMakeupWaterKg * waterReductionFactor);
  const netOxygenKg = survival.netMakeupOxygenKg;
  const dryFoodKg = survival.dryFoodMassKg;
  const sparePartsKg =
    (netWaterKg + netOxygenKg + dryFoodKg) *
    (scenario.spacecraft.lifeSupport.sparePartsAllowancePct / 100);
  const totalConsumablesKg = netWaterKg + netOxygenKg + dryFoodKg + sparePartsKg;

  return {
    applicable: true,
    totalMissionDays,
    netWaterKg,
    netOxygenKg,
    dryFoodKg,
    sparePartsKg,
    totalConsumablesKg,
    estimatedTotalGcrSv: survival.estimatedGcrDoseSv,
    state: survival.estimatedGcrDoseSv === null ? 'unknown' : 'satisfied_within_model',
  };
}

/**
 * Compute mutually exclusive mass ledger across structure, subsystems, payload, reserves,
 * consumables, and Tsiolkovsky propellant, checking exact conservation (`residual < 1e-6 kg`).
 */
export function computeCanonicalMassBudget(
  scenario: MissionScenario,
  totalDeltaVKmS: number | null,
  consumablesKg: number,
): MassBudget {
  let structuralMassKg = 0;
  let subsystemDryMassKg = 0;
  let payloadMassKg = 0;

  for (const mod of scenario.spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (!def) continue;
    const modMass = def.dryMassKg * mod.quantity;
    if (def.category === 'structural_mass') {
      structuralMassKg += modMass;
    } else if (def.category === 'scientific_payload' || def.category === 'cargo_logistics') {
      payloadMassKg += modMass;
    } else {
      subsystemDryMassKg += modMass;
    }
  }

  const dryMassTotalKg = structuralMassKg + subsystemDryMassKg + payloadMassKg;
  const reservesAndMarginsKg = dryMassTotalKg * (scenario.spacecraft.dryMassMarginPct / 100);
  const storedConsumablesKg = Math.max(0, consumablesKg);
  const burnoutMassKg = dryMassTotalKg + reservesAndMarginsKg + storedConsumablesKg;

  const incompleteReasons: string[] = [];
  if (!scenario.spacecraft.propulsion.supportsImpulsiveHohmannLambert) {
    incompleteReasons.push(
      `Propulsion regime "${scenario.spacecraft.propulsion.regime}" does not support impulsive Tsiolkovsky propellant closure.`,
    );
  }
  if (totalDeltaVKmS === null || !Number.isFinite(totalDeltaVKmS) || totalDeltaVKmS < 0) {
    incompleteReasons.push('Valid converged patched-conic delta-v is unavailable.');
  }
  if (dryMassTotalKg <= 0) {
    incompleteReasons.push('Dry mass must be strictly positive.');
  }

  if (incompleteReasons.length > 0 || totalDeltaVKmS === null) {
    return {
      structuralMassKg,
      subsystemDryMassKg,
      payloadMassKg,
      dryMassTotalKg,
      reservesAndMarginsKg,
      storedConsumablesKg,
      propellantMassKg: null,
      wetMassTotalKg: null,
      conservationResidualKg: null,
      isComplete: false,
      incompleteReasons,
    };
  }

  let tsiolkovskyPropKg: number;
  try {
    tsiolkovskyPropKg = computeTsiolkovskyMass(
      totalDeltaVKmS,
      scenario.spacecraft.propulsion.ispSeconds,
      burnoutMassKg,
    ).propellantMassKg;
  } catch (err) {
    return {
      structuralMassKg,
      subsystemDryMassKg,
      payloadMassKg,
      dryMassTotalKg,
      reservesAndMarginsKg,
      storedConsumablesKg,
      propellantMassKg: null,
      wetMassTotalKg: null,
      conservationResidualKg: null,
      isComplete: false,
      incompleteReasons: [err instanceof Error ? err.message : 'Tsiolkovsky closure overflow'],
    };
  }
  const propellantMassKg = tsiolkovskyPropKg * (1 + scenario.spacecraft.reservePropellantPct / 100);
  const wetMassTotalKg = burnoutMassKg + propellantMassKg;
  const sumCheck =
    structuralMassKg +
    subsystemDryMassKg +
    payloadMassKg +
    reservesAndMarginsKg +
    storedConsumablesKg +
    propellantMassKg;
  const conservationResidualKg = Math.abs(wetMassTotalKg - sumCheck);

  return {
    structuralMassKg,
    subsystemDryMassKg,
    payloadMassKg,
    dryMassTotalKg,
    reservesAndMarginsKg,
    storedConsumablesKg,
    propellantMassKg,
    wetMassTotalKg,
    conservationResidualKg,
    isComplete: true,
    incompleteReasons: [],
  };
}
