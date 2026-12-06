import { requireCelestialBody } from '@terrabeyond/domain';

export interface HumanSurvivalInput {
  destinationBodyId: string;
  crewSize: number;
  missionDurationDays: number;
  waterRecyclingEfficiency: number; // 0..0.98
  oxygenRecyclingEfficiency: number; // 0..0.95
  habitatShieldingGcm2: number; // Al equivalent areal density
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
  totalMetabolicWaterKg: number;
  netMakeupWaterKg: number;
  totalOxygenKg: number;
  netMakeupOxygenKg: number;
  dryFoodMassKg: number;
  totalConsumablesNetKg: number;
  estimatedGcrDoseSv: number | null;
  requirements: HumanSurvivalRequirement[];
  unresolvedRisks: string[];
  safetyDisclaimer: string;
}

/**
 * Parameterised human exploration life-support and consumables sizing
 * based on NASA Baseline Values and Assumptions Document (BVAD, NASA/TP-2015-218570).
 * Explicitly omits fabricated human survival probabilities (§21).
 */
export function evaluateHumanSurvivalScenario(input: HumanSurvivalInput): HumanSurvivalAssessment {
  const dest = requireCelestialBody(input.destinationBodyId);
  const crew = Math.max(1, Math.min(24, Math.floor(input.crewSize)));
  const days = Math.max(1, input.missionDurationDays);
  const wRec = Math.max(0, Math.min(0.98, input.waterRecyclingEfficiency));
  const oRec = Math.max(0, Math.min(0.95, input.oxygenRecyclingEfficiency));

  // NASA BVAD nominal per-crew-member per-day metabolic baselines:
  // Total water loop (drinking + food hydration + hygiene): ~26.2 kg/CM-day (drinking+hydration ~2.5 kg)
  const grossWaterPerCmDay = 26.2;
  const o2PerCmDay = 0.84;
  const dryFoodPerCmDay = 0.62;

  const totalMetabolicWaterKg = crew * days * grossWaterPerCmDay;
  const netMakeupWaterKg = totalMetabolicWaterKg * (1 - wRec);
  const totalOxygenKg = crew * days * o2PerCmDay;
  const netMakeupOxygenKg = totalOxygenKg * (1 - oRec);
  const dryFoodMassKg = crew * days * dryFoodPerCmDay;
  const totalConsumablesNetKg = netMakeupWaterKg + netMakeupOxygenKg + dryFoodMassKg;

  // Approximate unshielded/lightly shielded GCR annual dose rate (Sv/yr) from MSL RAD & LRO CRaTER
  const annualGcrRateSv =
    dest.id === 'mars'
      ? 0.24
      : dest.id === 'moon'
        ? 0.42
        : dest.id === 'earth'
          ? 0.0024
          : dest.id === 'jupiter'
            ? null
            : 0.65;
  const shieldingFactor = Math.max(0.55, 1 - Math.min(40, input.habitatShieldingGcm2) * 0.008);
  const estimatedGcrDoseSv =
    annualGcrRateSv !== null ? (annualGcrRateSv * days * shieldingFactor) / 365.25 : null;

  const requirements: HumanSurvivalRequirement[] = [
    {
      parameter: 'Closed-loop Water Recovery',
      valueDisplay: `${netMakeupWaterKg.toFixed(0)} kg net (${(wRec * 100).toFixed(0)}% loop closure)`,
      evidenceBasis: 'direct_human_flight_evidence',
      notes:
        'ISS ECLSS achieved ~98% urine/condensate recovery; planetary regolith brine/dust contamination remains unvalidated.',
    },
    {
      parameter: 'Oxygen Generation & Sabatier Closure',
      valueDisplay: `${netMakeupOxygenKg.toFixed(0)} kg net (${(oRec * 100).toFixed(0)}% recovery)`,
      evidenceBasis: 'direct_human_flight_evidence',
      notes:
        'Long-duration multi-year reliability without resupply spare parts remains a primary NASA HRP risk.',
    },
    {
      parameter: 'Dry Food Mass (0.62 kg/CM-day)',
      valueDisplay: `${dryFoodMassKg.toFixed(0)} kg`,
      evidenceBasis: 'engineering_assumption',
      notes:
        'Assumes pre-packaged shelf-stable rations; vitamin stability beyond 36 months requires validation.',
    },
    {
      parameter: 'Chronic GCR Radiation Exposure',
      valueDisplay:
        estimatedGcrDoseSv !== null
          ? `~${estimatedGcrDoseSv.toFixed(2)} Sv over ${days} d (at ${input.habitatShieldingGcm2} g/cm^2)`
          : 'Not quantified (extreme trapped Jovian belt exceeds human tolerance)',
      evidenceBasis:
        dest.id === 'mars' || dest.id === 'moon'
          ? 'experimental_ground_research'
          : 'engineering_assumption',
      notes:
        'Excludes acute Solar Particle Event (SPE) storms requiring dedicated storm-shelter water walls.',
    },
  ];

  const unresolvedRisks = [
    `Partial gravity (${dest.physical.surfaceGravityMS2.status === 'available' ? dest.physical.surfaceGravityMS2.value : 'unknown'} m/s^2) physiological adaptation over > 180 days lacks human longitudinal flight evidence.`,
    'Dust toxicity (lunar silicate shards / Martian perchlorates) and multi-month communication delay autonomy (up to 44 min round-trip at Mars).',
    ...dest.knownUncertainties,
  ];

  return {
    destinationBodyId: dest.id,
    totalMetabolicWaterKg,
    netMakeupWaterKg,
    totalOxygenKg,
    netMakeupOxygenKg,
    dryFoodMassKg,
    totalConsumablesNetKg,
    estimatedGcrDoseSv,
    requirements,
    unresolvedRisks,
    safetyDisclaimer:
      'Parameterised research calculation only. TerraBeyond does NOT declare any mission or habitat safe and never fabricates human survival probabilities.',
  };
}
