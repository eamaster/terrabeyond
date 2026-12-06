import {
  AU_KM,
  type ConsumablesBudget,
  type ManoeuvreLedgerEntry,
  type MassBudget,
  type MissionPhase,
  type MissionScenario,
  type PowerBudget,
  SOLAR_CONSTANT_1AU_W_M2,
  SPACECRAFT_SOLVER_CONFIG,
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

/** Build ordered non-overlapping mission phases conserving `totalMissionDays` exactly. */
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
    ['Pre-injection checkout simplified into parking departure interval.'],
    true,
  );

  const manoeuvreDays = Math.min(
    1,
    Math.max(0.1, (scenario.outboundTransitDays - depOrbitDays) * 0.05),
  );
  pushPhase(
    'departure_manoeuvre',
    'Departure Injection Manoeuvre',
    manoeuvreDays,
    'Patched-Conic Asymptote (ECLIPJ2000)',
    'Impulsive hyperbolic excess velocity split + Oberth departure delta-v.',
    ['Finite-burn gravity losses omitted by impulsive assumption.'],
    true,
  );

  const outboundCruiseDays = Math.max(
    0,
    scenario.outboundTransitDays - depOrbitDays - manoeuvreDays,
  );
  pushPhase(
    'interplanetary_transfer',
    'Outbound Transfer Cruise',
    outboundCruiseDays,
    'Heliocentric Ecliptic J2000',
    'Propagated Keplerian two-body universal-variable transfer state.',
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
      'Target ephemeris state + educational default daily eclipse duty cycle.',
      ['Uses user-configured daily eclipse assumption rather than 3D eclipse-cone ephemeris.'],
      true,
    );
  }

  if (scenario.surfaceStayDays > 0) {
    pushPhase(
      'surface_operations',
      'Destination Surface Operations',
      scenario.surfaceStayDays,
      `${scenario.destinationBodyId.toUpperCase()} Body-Fixed Surface`,
      'Surface stay consumables & GCR radiation exposure accounting.',
      ['Surface dust optical depth transients are evaluated via sensitivity sweeps only.'],
      true,
    );
  }

  if (scenario.returnTransitDays > 0) {
    const returnBurnDays = Math.min(1, scenario.returnTransitDays * 0.05);
    pushPhase(
      'return_departure',
      `Return Departure (${scenario.destinationBodyId.toUpperCase()} -> ${scenario.departureBodyId.toUpperCase()})`,
      returnBurnDays,
      'Patched-Conic Return Asymptote',
      'Independent two-body return escape burn from target parking orbit.',
      ['Gravity losses omitted by impulsive assumption; return window governed by stay epoch.'],
      true,
    );
    pushPhase(
      'return_transfer',
      `Inbound Return Cruise to ${scenario.departureBodyId.toUpperCase()}`,
      Math.max(0, scenario.returnTransitDays - returnBurnDays),
      'Heliocentric Ecliptic J2000',
      'Independent Keplerian universal-variable propagation back to departure body.',
      ['Direct atmospheric entry TPS heating at return arrival excluded from mass ledger.'],
      true,
    );
  }

  pushPhase(
    'mission_termination',
    scenario.returnTransitDays > 0
      ? `${scenario.departureBodyId.toUpperCase()} Return / End of Simulation`
      : 'End of Mission Phase',
    0,
    'ICRF / ECLIPJ2000',
    'Terminal ledger audit checkpoint.',
    ['Post-mission disposal / entry capsule recovery is outside orbital simulation scope.'],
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

export interface BatteryIntegrationInput {
  currentSocWh: number;
  solarGenerationW: number;
  auxiliaryNuclearGenerationW: number;
  demandW: number;
  capacityWh: number;
  reserveSocFloorWh: number;
  chargeEfficiency: number;
  dischargeEfficiency: number;
  eclipseHoursPerDay: number;
  dtDays: number;
}

export interface BatteryIntegrationResult {
  nextSocWh: number;
  minSocWh: number;
  generatedWh: number;
  demandWh: number;
  batteryChargedWh: number;
  batteryDischargedWh: number;
  curtailedWh: number;
  unmetDemandWh: number;
  energyConservationResidualWh: number;
}

/**
 * Conserve electrical energy rigorously across daily sunlit and eclipse cycles within a time
 * step (`dtDays` stepped day-by-day so multi-day intervals never collapse into one continuous
 * eclipse), accounting for negative daytime balances, round-trip efficiencies, and unmet demand.
 */
export function integrateBatteryStep(input: BatteryIntegrationInput): BatteryIntegrationResult {
  const dtDays = Math.max(0, input.dtDays);
  let soc = Math.max(0, Math.min(input.capacityWh, input.currentSocWh));
  let minSocWh = soc;
  let generatedWh = 0;
  let demandWh = 0;
  let batteryChargedWh = 0;
  let batteryDischargedWh = 0;
  let curtailedWh = 0;
  let unmetDemandWh = 0;

  const fullDays = Math.floor(dtDays);
  const remDays = dtDays - fullDays;
  const cycleSlices = remDays > 1e-12 ? fullDays + 1 : fullDays;

  for (let d = 0; d < cycleSlices; d++) {
    const sliceDays = d < fullDays ? 1 : remDays;
    const dtSunlitH = (24 - input.eclipseHoursPerDay) * sliceDays;
    const dtEclipseH = input.eclipseHoursPerDay * sliceDays;

    const genSunlitWh = (input.solarGenerationW + input.auxiliaryNuclearGenerationW) * dtSunlitH;
    const genEclipseWh = input.auxiliaryNuclearGenerationW * dtEclipseH;
    generatedWh += genSunlitWh + genEclipseWh;

    const demandSunlitWh = input.demandW * dtSunlitH;
    const demandEclipseWh = input.demandW * dtEclipseH;
    demandWh += demandSunlitWh + demandEclipseWh;

    // 1. Sunlit window (handles BOTH surplus charging and negative daytime deficit discharging)
    const daytimeBalanceWh = genSunlitWh - demandSunlitWh;
    if (daytimeBalanceWh >= 0) {
      const headroomWh = Math.max(0, input.capacityWh - soc);
      const maxInputToFillWh = headroomWh / input.chargeEfficiency;
      const busToChargeWh = Math.min(daytimeBalanceWh, maxInputToFillWh);
      const storedWh = busToChargeWh * input.chargeEfficiency;
      soc += storedWh;
      batteryChargedWh += storedWh;
      curtailedWh += daytimeBalanceWh - busToChargeWh;
    } else {
      const daytimeShortfallWh = -daytimeBalanceWh;
      const maxDeliverableWh = soc * input.dischargeEfficiency;
      const deliveredWh = Math.min(daytimeShortfallWh, maxDeliverableWh);
      const drawnFromBattWh = deliveredWh / input.dischargeEfficiency;
      soc -= drawnFromBattWh;
      batteryDischargedWh += drawnFromBattWh;
      unmetDemandWh += daytimeShortfallWh - deliveredWh;
    }
    minSocWh = Math.min(minSocWh, soc);

    // 2. Eclipse window (nuclear auxiliary offsets demand; remainder drawn from battery)
    const eclipseShortfallWh = Math.max(0, demandEclipseWh - genEclipseWh);
    if (eclipseShortfallWh > 0) {
      const maxDeliverableWh = soc * input.dischargeEfficiency;
      const deliveredWh = Math.min(eclipseShortfallWh, maxDeliverableWh);
      const drawnFromBattWh = deliveredWh / input.dischargeEfficiency;
      soc -= drawnFromBattWh;
      batteryDischargedWh += drawnFromBattWh;
      unmetDemandWh += eclipseShortfallWh - deliveredWh;
    }
    minSocWh = Math.min(minSocWh, soc);
  }

  const busChargedWh = batteryChargedWh / input.chargeEfficiency;
  const busDischargedWh = batteryDischargedWh * input.dischargeEfficiency;
  const energyConservationResidualWh = Math.abs(
    generatedWh + busDischargedWh + unmetDemandWh - (demandWh + busChargedWh + curtailedWh),
  );

  return {
    nextSocWh: Math.max(0, soc),
    minSocWh: Math.max(0, minSocWh),
    generatedWh,
    demandWh,
    batteryChargedWh,
    batteryDischargedWh,
    curtailedWh,
    unmetDemandWh,
    energyConservationResidualWh,
  };
}

/**
 * Compute single-day coupled power generation, battery storage cycle, unmet demand, and
 * strict feasibility at `heliocentricDistanceAu`.
 */
export function computePowerAndEnergyBudget(
  scenario: MissionScenario,
  heliocentricDistanceAu: number,
  elapsedYears: number,
  startingSocWh = scenario.spacecraft.energyStorage.totalCapacityWh,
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

  const capacityWh = scenario.spacecraft.energyStorage.totalCapacityWh;
  const reserveSocFloorWh = capacityWh * scenario.spacecraft.energyStorage.minReserveSocFraction;
  const usableStorageWh = Math.max(0, capacityWh - reserveSocFloorWh);

  const eclipseNetLoadW = Math.max(0, nominalDemandW - auxiliaryNuclearGenerationW);
  const eclipseEnergyDeficitWh =
    (eclipseNetLoadW * scenario.eclipseDurationHoursPerDay) /
    scenario.spacecraft.energyStorage.dischargeEfficiency;

  const step = integrateBatteryStep({
    currentSocWh: startingSocWh,
    solarGenerationW: instantaneousSolarGenerationW,
    auxiliaryNuclearGenerationW,
    demandW: nominalDemandW,
    capacityWh,
    reserveSocFloorWh,
    chargeEfficiency: scenario.spacecraft.energyStorage.chargeEfficiency,
    dischargeEfficiency: scenario.spacecraft.energyStorage.dischargeEfficiency,
    eclipseHoursPerDay: scenario.eclipseDurationHoursPerDay,
    dtDays: 1,
  });

  const powerState =
    instantaneousNetPowerW >= 0 && step.unmetDemandWh <= 1e-6
      ? 'satisfied_within_model'
      : 'unsatisfied';

  const energyStorageState =
    step.unmetDemandWh <= 1e-6 &&
    step.minSocWh >= reserveSocFloorWh - 1e-6 &&
    eclipseEnergyDeficitWh <= usableStorageWh + 1e-6
      ? 'satisfied_within_model'
      : 'unsatisfied';

  return {
    heliocentricDistanceAu: rAu,
    solarFluxWM2,
    instantaneousSolarGenerationW,
    auxiliaryNuclearGenerationW,
    totalGenerationW,
    nominalDemandW,
    instantaneousNetPowerW,
    dailyEnergyGeneratedWh: step.generatedWh,
    dailyEnergyDemandWh: step.demandWh,
    eclipseEnergyDeficitWh,
    batteryChargedWh: step.batteryChargedWh,
    batteryDischargedWh: step.batteryDischargedWh,
    curtailedGenerationWh: step.curtailedWh,
    unmetDemandWh: step.unmetDemandWh,
    storageCapacityWh: capacityWh,
    usableStorageWh,
    reserveSocFloorWh,
    minBatterySocWh: Math.min(startingSocWh, step.minSocWh),
    eclipseBasisDisclosure: `Educational user-configured daily eclipse budget (${scenario.eclipseDurationHoursPerDay} h/d) — not dynamic orbital shadow geometry.`,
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
  receiverCapabilitiesStatus: 'unknown';
  operationalLinkFeasibility: 'unknown';
  achievableDataRateBps: null;
  solarConjunctionAnalysisStatus: 'unmodeled';
  limitationNote: string;
}

/**
 * Compute geometric light time, Friis free-space path loss, and transmitter EIRP without arbitrary
 * input floors or false operational link-closure claims (receiver & weather remain `unknown`).
 */
export function computeCommunicationsLinkBudget(
  band: 'S' | 'X' | 'Ka',
  transmitPowerW: number,
  antennaDiameterM: number,
  distanceKm: number,
): CommunicationsLinkBudget {
  if (!Number.isFinite(transmitPowerW) || transmitPowerW <= 0) {
    throw new RangeError('transmitPowerW must be positive and finite');
  }
  if (!Number.isFinite(antennaDiameterM) || antennaDiameterM <= 0) {
    throw new RangeError('antennaDiameterM must be positive and finite');
  }
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    throw new RangeError('distanceKm must be positive and finite');
  }

  const freqGHz = SPACECRAFT_SOLVER_CONFIG.carrierFrequencyGHz[band];
  const wavelengthM = (SPEED_OF_LIGHT_KM_S * 1000) / (freqGHz * 1e9);
  const distanceM = distanceKm * 1000;
  const freeSpacePathLossDb = 20 * Math.log10((4 * Math.PI * distanceM) / wavelengthM);

  const antennaGainLinear =
    SPACECRAFT_SOLVER_CONFIG.apertureEfficiency *
    Math.pow((Math.PI * antennaDiameterM) / wavelengthM, 2);
  const eirpDbW = 10 * Math.log10(transmitPowerW * antennaGainLinear);

  return {
    band,
    carrierFrequencyGHz: freqGHz,
    distanceKm,
    distanceAu: distanceKm / AU_KM,
    oneWayLightTimeSec: distanceKm / SPEED_OF_LIGHT_KM_S,
    freeSpacePathLossDb,
    eirpDbW,
    receiverCapabilitiesStatus: 'unknown',
    operationalLinkFeasibility: 'unknown',
    achievableDataRateBps: null,
    solarConjunctionAnalysisStatus: 'unmodeled',
    limitationNote:
      'Computes geometric light time, FSPL & EIRP only; receiver G/T, system noise temperature, modulation bit rate, atmospheric attenuation, and solar conjunction blackouts are unmodeled (`unknown`).',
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

export interface PlannedManoeuvre {
  id: string;
  phaseId: string;
  day: number;
  epochUtc: string;
  modelId: string;
  deltaVKmS: number;
  assumptions: string[];
  limitations: string[];
}

function summarizeDryLedger(scenario: MissionScenario, consumablesKg: number) {
  let structuralMassKg = 0;
  let subsystemDryMassKg = 0;
  let payloadMassKg = 0;
  let hasPropellantStorageModule = false;

  for (const mod of scenario.spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (!def) continue;
    if (def.category === 'propellant_storage') {
      hasPropellantStorageModule = true;
    }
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

  return {
    structuralMassKg,
    subsystemDryMassKg,
    payloadMassKg,
    dryMassTotalKg,
    reservesAndMarginsKg,
    storedConsumablesKg,
    hasPropellantStorageModule,
  };
}

/**
 * Compute sequential manoeuvre-by-manoeuvre backward Tsiolkovsky propellant consumption,
 * accounting for onboard consumables at each burn epoch and explicit inert reserves.
 */
export function computeManoeuvreMassLedger(
  scenario: MissionScenario,
  plannedManoeuvres: PlannedManoeuvre[] | null,
  consumablesKg: number,
  extraIncompleteReasons: string[] = [],
): { massBudget: MassBudget; manoeuvres: ManoeuvreLedgerEntry[] } {
  const dry = summarizeDryLedger(scenario, consumablesKg);
  const tankDisclosure = dry.hasPropellantStorageModule
    ? 'Tank module contributes fixed structural dry mass only; propellant volume/ullage pressure capacity is not dynamically sized in v3.0. Per-burn reserve reflects +delta-v FPR mass-penalty closure.'
    : 'No active propellant_storage module enabled; propellant tank capacity is unsatisfied.';

  const incompleteReasons = [...extraIncompleteReasons];
  if (!scenario.spacecraft.propulsion.supportsImpulsiveHohmannLambert) {
    incompleteReasons.push(
      `Propulsion regime "${scenario.spacecraft.propulsion.regime}" does not support impulsive Tsiolkovsky propellant closure.`,
    );
  }
  if (plannedManoeuvres === null || plannedManoeuvres.length === 0) {
    incompleteReasons.push('Valid converged impulsive manoeuvre plan is unavailable.');
  }
  if (dry.dryMassTotalKg <= 0) {
    incompleteReasons.push('Dry mass must be strictly positive.');
  }

  if (
    incompleteReasons.length > 0 ||
    plannedManoeuvres === null ||
    plannedManoeuvres.length === 0
  ) {
    return {
      massBudget: {
        structuralMassKg: dry.structuralMassKg,
        subsystemDryMassKg: dry.subsystemDryMassKg,
        payloadMassKg: dry.payloadMassKg,
        dryMassTotalKg: dry.dryMassTotalKg,
        reservesAndMarginsKg: dry.reservesAndMarginsKg,
        storedConsumablesKg: dry.storedConsumablesKg,
        usablePropellantKg: null,
        reservePropellantKg: null,
        propellantMassKg: null,
        wetMassTotalKg: null,
        conservationResidualKg: null,
        tankCapacityDisclosure: tankDisclosure,
        isComplete: false,
        incompleteReasons,
      },
      manoeuvres: [],
    };
  }

  const ordered = [...plannedManoeuvres].sort((a, b) => a.day - b.day);
  const totalMissionDays =
    scenario.outboundTransitDays +
    scenario.orbitalStayDays +
    scenario.surfaceStayDays +
    scenario.returnTransitDays;
  const isp = scenario.spacecraft.propulsion.ispSeconds;
  const reserveFraction = scenario.spacecraft.reservePropellantPct / 100;
  const dryPlusMarginKg = dry.dryMassTotalKg + dry.reservesAndMarginsKg;

  // Exact single-pass backward per-burn Flight Performance Reserve (FPR) closure:
  // applies reserveFraction to per-burn delta-v so Tsiolkovsky mass penalty holds at every stage.
  const propPerBurn = new Array<number>(ordered.length).fill(0);
  const reservePerBurn = new Array<number>(ordered.length).fill(0);
  let cumulativeRemainingProp = 0;
  try {
    for (let k = ordered.length - 1; k >= 0; k--) {
      const burn = ordered[k]!;
      const remFrac = totalMissionDays > 0 ? Math.max(0, 1 - burn.day / totalMissionDays) : 0;
      const onboardConsumablesAtBurn = dry.storedConsumablesKg * remFrac;
      const massAfterBurn = dryPlusMarginKg + onboardConsumablesAtBurn + cumulativeRemainingProp;
      const propNominal = computeTsiolkovskyMass(
        burn.deltaVKmS,
        isp,
        massAfterBurn,
      ).propellantMassKg;
      const propWithFpr = computeTsiolkovskyMass(
        burn.deltaVKmS * (1 + reserveFraction),
        isp,
        massAfterBurn,
      ).propellantMassKg;
      const propReserve = Math.max(0, propWithFpr - propNominal);
      propPerBurn[k] = propNominal;
      reservePerBurn[k] = propReserve;
      cumulativeRemainingProp += propNominal + propReserve;
      if (!Number.isFinite(cumulativeRemainingProp) || cumulativeRemainingProp > 1e12) {
        throw new RangeError(
          'Single-stage impulsive propellant mass exceeds physical closure envelope; requires staging, aerocapture, higher Isp, or lower delta-v.',
        );
      }
    }
  } catch (err) {
    return {
      massBudget: {
        structuralMassKg: dry.structuralMassKg,
        subsystemDryMassKg: dry.subsystemDryMassKg,
        payloadMassKg: dry.payloadMassKg,
        dryMassTotalKg: dry.dryMassTotalKg,
        reservesAndMarginsKg: dry.reservesAndMarginsKg,
        storedConsumablesKg: dry.storedConsumablesKg,
        usablePropellantKg: null,
        reservePropellantKg: null,
        propellantMassKg: null,
        wetMassTotalKg: null,
        conservationResidualKg: null,
        tankCapacityDisclosure: tankDisclosure,
        isComplete: false,
        incompleteReasons: [err instanceof Error ? err.message : 'Tsiolkovsky closure overflow'],
      },
      manoeuvres: [],
    };
  }

  const usablePropellantKg = propPerBurn.reduce((a, b) => a + b, 0);
  const reservePropellantKg = reservePerBurn.reduce((a, b) => a + b, 0);
  const propellantMassKg = usablePropellantKg + reservePropellantKg;

  let remPropCursor = propellantMassKg;
  const ledger: ManoeuvreLedgerEntry[] = ordered.map((burn, k) => {
    const propUsed = propPerBurn[k]!;
    const propReserve = reservePerBurn[k]!;
    const remFrac = totalMissionDays > 0 ? Math.max(0, 1 - burn.day / totalMissionDays) : 0;
    const consumablesAtBurn = dry.storedConsumablesKg * remFrac;
    const massBeforeKg = dryPlusMarginKg + consumablesAtBurn + remPropCursor;
    remPropCursor = Math.max(0, remPropCursor - propUsed - propReserve);
    const massAfterKg = dryPlusMarginKg + consumablesAtBurn + remPropCursor;
    return {
      id: burn.id,
      phaseId: burn.phaseId,
      day: burn.day,
      epochUtc: burn.epochUtc,
      modelId: burn.modelId,
      deltaVKmS: burn.deltaVKmS,
      ispSeconds: isp,
      massBeforeKg,
      massAfterKg,
      propellantUsedKg: propUsed,
      remainingPropellantKg: remPropCursor,
      reservePropellantKg: propReserve,
      assumptions: burn.assumptions,
      limitations: burn.limitations,
    };
  });

  const wetMassTotalKg =
    dry.dryMassTotalKg + dry.reservesAndMarginsKg + dry.storedConsumablesKg + propellantMassKg;
  const sumCheck =
    dry.structuralMassKg +
    dry.subsystemDryMassKg +
    dry.payloadMassKg +
    dry.reservesAndMarginsKg +
    dry.storedConsumablesKg +
    usablePropellantKg +
    reservePropellantKg;
  const conservationResidualKg = Math.abs(wetMassTotalKg - sumCheck);

  return {
    massBudget: {
      structuralMassKg: dry.structuralMassKg,
      subsystemDryMassKg: dry.subsystemDryMassKg,
      payloadMassKg: dry.payloadMassKg,
      dryMassTotalKg: dry.dryMassTotalKg,
      reservesAndMarginsKg: dry.reservesAndMarginsKg,
      storedConsumablesKg: dry.storedConsumablesKg,
      usablePropellantKg,
      reservePropellantKg,
      propellantMassKg,
      wetMassTotalKg,
      conservationResidualKg,
      tankCapacityDisclosure: tankDisclosure,
      isComplete: true,
      incompleteReasons: [],
    },
    manoeuvres: ledger,
  };
}

/**
 * Convenience wrapper delegating single-impulse total delta-v sizing directly to the canonical
 * `computeManoeuvreMassLedger` engine (zero duplicate rocket-equation math).
 */
export function computeCanonicalMassBudget(
  scenario: MissionScenario,
  totalDeltaVKmS: number | null,
  consumablesKg: number,
): MassBudget {
  if (totalDeltaVKmS === null || !Number.isFinite(totalDeltaVKmS) || totalDeltaVKmS < 0) {
    return computeManoeuvreMassLedger(scenario, null, consumablesKg).massBudget;
  }
  return computeManoeuvreMassLedger(
    scenario,
    [
      {
        id: 'equivalent-total-impulse',
        phaseId: 'departure_manoeuvre',
        day: 0,
        epochUtc: `${scenario.departureDateUtc.slice(0, 10)}T00:00:00.000Z`,
        modelId: 'terrabeyond-patched-conic-astrodynamics',
        deltaVKmS: totalDeltaVKmS,
        assumptions: ['Single-impulse equivalent delta-v envelope'],
        limitations: ['Aggregated impulse omits mid-mission consumable mass staging.'],
      },
    ],
    consumablesKg,
  ).massBudget;
}
