import { requireCelestialBody } from '@terrabeyond/domain';

export interface MissionPhaseDurations {
  outboundTransitDays: number;
  orbitalStayDays: number;
  surfaceStayDays: number;
  returnTransitDays: number;
}

export interface HumanSurvivalInput {
  destinationBodyId: string;
  crewSize: number;
  /** Either supply explicit phaseDurations or legacy missionDurationDays (mapped to outboundTransitDays). */
  phaseDurations?: MissionPhaseDurations;
  missionDurationDays?: number;
  waterRecyclingEfficiency: number; // 0..0.98
  oxygenRecyclingEfficiency: number; // 0..0.95
  habitatShieldingGcm2: number; // 0..100 g/cm^2 Al equivalent areal density
}

export interface HumanSurvivalRequirement {
  parameter: string;
  valueDisplay: string;
  evidenceBasis:
    'direct_human_flight_evidence' | 'experimental_ground_research' | 'engineering_assumption';
  notes: string;
}

export interface HumanSurvivalAssessment {
  destinationBodyId: string;
  phaseDurations: MissionPhaseDurations;
  totalMissionDays: number;
  totalMetabolicWaterKg: number;
  netMakeupWaterKg: number;
  totalOxygenKg: number;
  netMakeupOxygenKg: number;
  dryFoodMassKg: number;
  totalConsumablesNetKg: number;
  transitGcrSv: number;
  orbitalGcrSv: number | null;
  surfaceGcrSv: number | null;
  estimatedGcrDoseSv: number | null;
  sparePartsAndMaintenanceNote: string;
  requirements: HumanSurvivalRequirement[];
  unresolvedRisks: string[];
  safetyDisclaimer: string;
}

function assertBoundedFinite(
  value: number,
  min: number,
  max: number,
  field: string,
  mustBeInteger = false,
): number {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(
      `Invalid human-exploration input "${field}": expected [${min}, ${max}], got ${value}.`,
    );
  }
  if (mustBeInteger && !Number.isInteger(value)) {
    throw new Error(`Invalid human-exploration input "${field}": must be an integer.`);
  }
  return value;
}

/**
 * Parameterised human exploration life-support and consumables sizing
 * based on NASA Baseline Values and Assumptions Document (BVAD, NASA/TP-2015-218570).
 * Separates transit, orbital, and surface GCR exposure regimes and rejects out-of-range inputs
 * cleanly instead of silently clamping. Explicitly omits fabricated survival probabilities.
 */
export function evaluateHumanSurvivalScenario(input: HumanSurvivalInput): HumanSurvivalAssessment {
  const dest = requireCelestialBody(input.destinationBodyId);
  const crew = assertBoundedFinite(input.crewSize, 1, 24, 'crewSize', true);
  const wRec = assertBoundedFinite(
    input.waterRecyclingEfficiency,
    0,
    0.98,
    'waterRecyclingEfficiency',
  );
  const oRec = assertBoundedFinite(
    input.oxygenRecyclingEfficiency,
    0,
    0.95,
    'oxygenRecyclingEfficiency',
  );
  const shielding = assertBoundedFinite(input.habitatShieldingGcm2, 0, 100, 'habitatShieldingGcm2');

  let phaseDurations: MissionPhaseDurations;
  if (input.phaseDurations) {
    phaseDurations = {
      outboundTransitDays: assertBoundedFinite(
        input.phaseDurations.outboundTransitDays,
        0,
        3650,
        'phaseDurations.outboundTransitDays',
      ),
      orbitalStayDays: assertBoundedFinite(
        input.phaseDurations.orbitalStayDays,
        0,
        3650,
        'phaseDurations.orbitalStayDays',
      ),
      surfaceStayDays: assertBoundedFinite(
        input.phaseDurations.surfaceStayDays,
        0,
        3650,
        'phaseDurations.surfaceStayDays',
      ),
      returnTransitDays: assertBoundedFinite(
        input.phaseDurations.returnTransitDays,
        0,
        3650,
        'phaseDurations.returnTransitDays',
      ),
    };
  } else if (input.missionDurationDays !== undefined) {
    const d = assertBoundedFinite(input.missionDurationDays, 1, 10950, 'missionDurationDays');
    phaseDurations = {
      outboundTransitDays: d,
      orbitalStayDays: 0,
      surfaceStayDays: 0,
      returnTransitDays: 0,
    };
  } else {
    throw new Error('Supply either explicit phaseDurations or missionDurationDays.');
  }

  const totalMissionDays =
    phaseDurations.outboundTransitDays +
    phaseDurations.orbitalStayDays +
    phaseDurations.surfaceStayDays +
    phaseDurations.returnTransitDays;
  if (totalMissionDays <= 0) {
    throw new Error('Total mission duration across phases must be > 0 days.');
  }

  // NASA BVAD (NASA/TP-2015-218570) nominal per-crew-member per-day metabolic baselines:
  const grossWaterPerCmDay = 26.2;
  const o2PerCmDay = 0.84;
  const dryFoodPerCmDay = 0.62;

  const totalMetabolicWaterKg = crew * totalMissionDays * grossWaterPerCmDay;
  const netMakeupWaterKg = totalMetabolicWaterKg * (1 - wRec);
  const totalOxygenKg = crew * totalMissionDays * o2PerCmDay;
  const netMakeupOxygenKg = totalOxygenKg * (1 - oRec);
  const dryFoodMassKg = crew * totalMissionDays * dryFoodPerCmDay;
  const totalConsumablesNetKg = netMakeupWaterKg + netMakeupOxygenKg + dryFoodMassKg;

  // Phase-separated chronic GCR dose rates (Sv/yr, Al-shielding attenuation factor heuristic within 0..40 g/cm^2)
  // Deep-space transit GCR: ~0.66 Sv/yr (MSL RAD cruise, Zeitlin et al. 2013 Science)
  const shieldingFactor = Math.max(0.55, 1 - Math.min(40, shielding) * 0.008);
  const totalTransitDays = phaseDurations.outboundTransitDays + phaseDurations.returnTransitDays;
  const transitGcrSv = (0.66 * totalTransitDays * shieldingFactor) / 365.25;

  // Destination orbital environment: Jupiter/Saturn trapped radiation belts exceed chronic GCR bounds (unavailable/unquantified)
  const orbitalRateSvYr: number | null =
    dest.id === 'jupiter' || dest.id === 'saturn' ? null : dest.id === 'earth' ? 0.15 : 0.66;
  const orbitalGcrSv =
    orbitalRateSvYr !== null
      ? (orbitalRateSvYr * phaseDurations.orbitalStayDays * shieldingFactor) / 365.25
      : null;

  // Destination surface environment: validated only where surface dosimetry exists
  const surfaceRateSvYr: number | null =
    dest.id === 'mars'
      ? 0.24 // MSL RAD Gale Crater (Hassler et al. 2014 Science)
      : dest.id === 'moon'
        ? 0.42 // Chang'e-4 LND & LRO CRaTER (Zhang et al. 2020 Sci. Adv.)
        : dest.id === 'earth'
          ? 0.0024
          : null;
  const surfaceGcrSv =
    surfaceRateSvYr !== null
      ? (surfaceRateSvYr * phaseDurations.surfaceStayDays * shieldingFactor) / 365.25
      : phaseDurations.surfaceStayDays === 0
        ? 0
        : null;

  const estimatedGcrDoseSv =
    orbitalGcrSv !== null && surfaceGcrSv !== null
      ? transitGcrSv + orbitalGcrSv + surfaceGcrSv
      : null;

  const sparePartsAndMaintenanceNote =
    'ECLSS spare-parts mass and mean-time-between-failure logistics remain active research gaps beyond 180-day resupply horizons (NASA HRP).';

  const requirements: HumanSurvivalRequirement[] = [
    {
      parameter: 'Closed-loop Water Recovery',
      valueDisplay: `${netMakeupWaterKg.toFixed(0)} kg net (${(wRec * 100).toFixed(0)}% loop closure, ${totalMissionDays} d)`,
      evidenceBasis: 'direct_human_flight_evidence',
      notes:
        'ISS ECLSS achieved ~98% urine/condensate recovery; planetary regolith brine/dust contamination remains unvalidated.',
    },
    {
      parameter: 'Oxygen Generation & Sabatier Closure',
      valueDisplay: `${netMakeupOxygenKg.toFixed(0)} kg net (${(oRec * 100).toFixed(0)}% recovery)`,
      evidenceBasis: 'direct_human_flight_evidence',
      notes: sparePartsAndMaintenanceNote,
    },
    {
      parameter: 'Dry Food Mass (0.62 kg/CM-day)',
      valueDisplay: `${dryFoodMassKg.toFixed(0)} kg`,
      evidenceBasis: 'engineering_assumption',
      notes:
        'Assumes pre-packaged shelf-stable rations; vitamin stability beyond 36 months requires validation.',
    },
    {
      parameter: 'Phase-Separated Chronic GCR Radiation',
      valueDisplay:
        estimatedGcrDoseSv !== null && orbitalGcrSv !== null && surfaceGcrSv !== null
          ? `~${estimatedGcrDoseSv.toFixed(2)} Sv total (transit ${transitGcrSv.toFixed(2)}, orbital ${orbitalGcrSv.toFixed(2)}, surface ${surfaceGcrSv.toFixed(2)} Sv at ${shielding} g/cm^2)`
          : 'Unquantified (trapped belt or unmeasured destination radiation exceeds model domain)',
      evidenceBasis:
        dest.id === 'mars' || dest.id === 'moon' || dest.id === 'earth'
          ? 'experimental_ground_research'
          : 'engineering_assumption',
      notes:
        'Separates transit (~0.66 Sv/yr), orbital, and surface exposure; excludes acute Solar Particle Events (SPE) requiring storm shelters.',
    },
  ];

  const unresolvedRisks = [
    `Partial gravity (${dest.physical.surfaceGravityMS2.status === 'available' ? dest.physical.surfaceGravityMS2.value : 'unknown'} m/s^2) physiological adaptation over > 180 days lacks human longitudinal flight evidence.`,
    'Dust toxicity (lunar silicate shards / Martian perchlorates) and multi-month communication delay autonomy.',
    sparePartsAndMaintenanceNote,
    ...dest.knownUncertainties,
  ];

  return {
    destinationBodyId: dest.id,
    phaseDurations,
    totalMissionDays,
    totalMetabolicWaterKg,
    netMakeupWaterKg,
    totalOxygenKg,
    netMakeupOxygenKg,
    dryFoodMassKg,
    totalConsumablesNetKg,
    transitGcrSv,
    orbitalGcrSv,
    surfaceGcrSv,
    estimatedGcrDoseSv,
    sparePartsAndMaintenanceNote,
    requirements,
    unresolvedRisks,
    safetyDisclaimer:
      'Parameterised research calculation only. TerraBeyond does NOT declare any mission or habitat safe and never fabricates human survival probabilities.',
  };
}
