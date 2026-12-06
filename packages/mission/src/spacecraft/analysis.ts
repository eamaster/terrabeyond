import rawCuratedDatasets from '../../../../scientific-data/curated-datasets.json' with { type: 'json' };
import rawObservationRules from '../../../../scientific-data/observation-engineering-rules.json' with { type: 'json' };
import { z } from 'zod';
import {
  type DesignAlternative,
  type EngineeringEvidenceRequirement,
  type FeasibilityState,
  type MissionImpactAssessment,
  type MissionScenario,
  type SimulationState,
  SPACECRAFT_SOLVER_CONFIG,
  SpacecraftSubsystemCategorySchema,
  SourceProvenanceSchema,
} from '@terrabeyond/domain';
import { getMissionEvidenceGraphStatus } from '../evidenceGraph.js';
import { getResourcesForBody } from '../resources.js';
import { buildSpacecraftFromModules } from './catalog.js';
import { runDeterministicMissionSimulation } from './simulator.js';

interface CuratedDatasetRef {
  id: string;
  title: string;
  targetBodyIds: string[];
  modality: string;
}

const ObservationRuleSchema = z.object({
  id: z.string().min(1),
  targetBodyId: z.string().min(1),
  environmentalParameter: z.string().min(1),
  measuredQuantity: z.string().min(1),
  subsystemCategory: SpacecraftSubsystemCategorySchema,
  evidenceRelationship: z.enum(['quantitative_model', 'qualitative_research_recommendation']),
  requirementStatement: z.string().min(1),
  uncertaintySource: z.string().min(1),
  recommendedObservationAction: z.string().min(1),
  decisionThresholdNote: z.string().min(1),
  validityLimitations: z.string().min(1),
  supportingDatasetIds: z.array(z.string().min(1)),
  provenance: SourceProvenanceSchema,
});

const OBSERVATION_RULES = z
  .object({
    schemaVersion: z.string().min(1),
    rules: z.array(ObservationRuleSchema),
  })
  .parse(rawObservationRules).rules;

const CURATED_DATASET_REFS = rawCuratedDatasets as unknown as CuratedDatasetRef[];

function datasetsForTarget(bodyId: string): CuratedDatasetRef[] {
  return CURATED_DATASET_REFS.filter((d) => d.targetBodyIds.includes(bodyId));
}

/**
 * Link attributed scientific observation rules, curated archive records, and verified physical
 * models to spacecraft subsystems without conflating dataset presence with evidence sufficiency.
 */
export function evaluateObservationDrivenDesign(
  scenario: MissionScenario,
  simulation: SimulationState,
): EngineeringEvidenceRequirement[] {
  const targetDatasets = datasetsForTarget(scenario.destinationBodyId);
  const resources = getResourcesForBody(scenario.destinationBodyId);
  const evidenceGraphStatus = getMissionEvidenceGraphStatus(scenario.destinationBodyId);
  const datasetIds = targetDatasets.map((d) => d.id);
  const links: EngineeringEvidenceRequirement[] = [];

  const matchedRules = OBSERVATION_RULES.filter(
    (r) => r.targetBodyId === scenario.destinationBodyId,
  );

  if (matchedRules.length > 0) {
    for (const rule of matchedRules) {
      let state: FeasibilityState = 'unknown';
      if (rule.id === 'obs-mars-isru-overburden' && scenario.isruWaterReductionPct > 0) {
        state = 'unsatisfied';
      } else if (
        rule.id === 'obs-moon-psr-thermal-power' &&
        simulation.worstStoragePowerBudget.energyStorageState === 'unsatisfied'
      ) {
        state = 'unsatisfied';
      }
      links.push({
        id: rule.id,
        targetBodyId: rule.targetBodyId,
        environmentalParameter: rule.environmentalParameter,
        measuredQuantity: rule.measuredQuantity,
        subsystemCategory: rule.subsystemCategory,
        evidenceRelationship: rule.evidenceRelationship,
        requirementStatement: rule.requirementStatement,
        uncertaintySource: rule.uncertaintySource,
        recommendedObservationAction: rule.recommendedObservationAction,
        decisionThresholdNote: rule.decisionThresholdNote,
        validityLimitations: rule.validityLimitations,
        supportingDatasetIds: rule.supportingDatasetIds.filter((id) => datasetIds.includes(id)),
        state,
      });
    }
  } else {
    // Never mark satisfied solely because collection metadata exists; keep explicitly unknown.
    links.push({
      id: `obs-${scenario.destinationBodyId}-environment`,
      targetBodyId: scenario.destinationBodyId,
      environmentalParameter: `${scenario.destinationBodyId} environmental & remote-sensing evidence status`,
      measuredQuantity:
        datasetIds.length > 0
          ? `Curated archive collections (${targetDatasets.map((d) => d.modality).join(', ')})`
          : 'No curated local datasets in bundled archive',
      subsystemCategory: 'scientific_payload',
      evidenceRelationship: 'qualitative_research_recommendation',
      requirementStatement:
        evidenceGraphStatus.status === 'unavailable'
          ? evidenceGraphStatus.reason
          : 'Curated macro-scale datasets exist, but local engineering design boundaries remain unvalidated.',
      uncertaintySource:
        'Collection availability in PDS/CMR does not establish spatial/temporal sufficiency for spacecraft engineering sizing.',
      recommendedObservationAction:
        'Acquire targeted orbital spectrometry, thermal inertia, and plasma/radiation characterization prior to Phase-B hardware sizing.',
      decisionThresholdNote:
        'Absence of local engineering measurements keeps evidence sufficiency explicitly `unknown`.',
      validityLimitations:
        'Qualitative research link only; no validated quantitative transformation to subsystem margin exists.',
      supportingDatasetIds: datasetIds,
      state: 'unknown',
    });
  }

  if (resources.length > 0) {
    const res = resources[0]!;
    links.push({
      id: `obs-${scenario.destinationBodyId}-resource-utilization`,
      targetBodyId: scenario.destinationBodyId,
      environmentalParameter: `Remote/localized resource uncertainty (${res.resourceName})`,
      measuredQuantity: `${res.category} (${res.evidenceStage})`,
      subsystemCategory: 'cargo_logistics',
      evidenceRelationship: 'qualitative_research_recommendation',
      requirementStatement: `${res.resourceName} classified as "${res.evidenceStage}"; remote detection is NOT equivalent to confirmed accessible ISRU feedstock.`,
      uncertaintySource: `${res.accessibilitySummary} (${res.extractionEnergyNote})`,
      recommendedObservationAction:
        'Validate deposit purity, overburden, and extraction energy via precursor surface/GPR measurements before reducing Earth-launched consumables.',
      decisionThresholdNote:
        'Unconfirmed feedstock accessibility forces keeping ISRU reduction conservative (0%) in baseline closure.',
      validityLimitations:
        'Qualitative logistics recommendation grounded in NASA resource intelligence catalog.',
      supportingDatasetIds: res.supportingDatasetIds,
      state: 'unknown',
    });
  }

  links.push({
    id: `obs-${scenario.destinationBodyId}-heliocentric-solar`,
    targetBodyId: scenario.destinationBodyId,
    environmentalParameter: `Heliocentric irradiance (${simulation.minPowerBudget.solarFluxWM2.toFixed(1)} W/m^2 at ${simulation.minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU)`,
    measuredQuantity: 'IAU 2015 TSI at 1 AU (1361 W/m^2) scaled by inverse-square orbital radius',
    subsystemCategory: 'power_generation',
    evidenceRelationship: 'quantitative_model',
    requirementStatement: `Solar irradiance scales strictly as 1/r_AU^2 along propagated states; minimum net bus power margin is ${simulation.minPowerBudget.instantaneousNetPowerW.toFixed(0)} W.`,
    uncertaintySource:
      scenario.destinationBodyId === 'mars'
        ? 'Regional/global Mars atmospheric dust optical depth (tau > 2) is omitted from orbital inverse-square scaling.'
        : 'Cell radiation fluence and off-pointing beta-angle losses are parameterized via assumed loss factors.',
    recommendedObservationAction:
      scenario.destinationBodyId === 'mars'
        ? 'Evaluate seasonal Mars dust optical depth climatology for surface solar arrays.'
        : 'Retain conservative degradation factors and evaluate nuclear power beyond 3 AU.',
    decisionThresholdNote:
      'Power margin crosses into unsatisfied whenever total generation falls below nominal bus demand or battery energy depletes.',
    validityLimitations:
      'Quantitative inverse-square orbital flux model; omits local dust storms and terrain shadowing.',
    supportingDatasetIds: datasetIds.slice(0, 2),
    state: simulation.minPowerBudget.powerState,
  });

  return links;
}

/** Shared scenario variant evaluator used by both sensitivity sweeps and contingency checks. */
export function evaluateScenarioVariant(
  scenario: MissionScenario,
  maxSteps: number = SPACECRAFT_SOLVER_CONFIG.sensitivityMaxSteps,
) {
  const sim = runDeterministicMissionSimulation(scenario, { maxSteps });
  const hasHardFailure =
    sim.lifecycle !== 'completed' ||
    sim.constraints.some((c) => c.state === 'unsatisfied' || c.state === 'unsupported');
  const hasCriticalUnknown = sim.constraints.some(
    (c) => c.state === 'unknown' && c.category !== 'communications',
  );
  const hasUnknownOperationalConstraints = sim.constraints.some((c) => c.state === 'unknown');
  const feasibleInModel = !hasHardFailure && !hasCriticalUnknown;

  return {
    sim,
    feasibleInModel,
    hasHardFailure,
    hasCriticalUnknown,
    hasUnknownOperationalConstraints,
  };
}

/**
 * Run coupled sensitivity sweeps separating hardware component quantity changes (which propagate
 * into structural/dry/wet mass AND power), environmental degradation (power only), and orbit TOF.
 */
export function runEngineeringSensitivitySweep(
  scenario: MissionScenario,
): MissionImpactAssessment['sensitivitySweeps'] {
  const existingSolarMod = scenario.spacecraft.modules.find(
    (m) => m.componentId === 'comp-pwr-solar-rosa',
  );
  const baseSolarCount = existingSolarMod?.enabled ? existingSolarMod.quantity : 1;

  // 1. Component quantity sweep (couples solar wing dry mass + power + propellant mass!)
  const sweepSolarWings = [1, 2, 3, 4].map((wingCount) => {
    const hasEntry = scenario.spacecraft.modules.some(
      (m) => m.componentId === 'comp-pwr-solar-rosa',
    );
    const nextModules = hasEntry
      ? scenario.spacecraft.modules.map((m) =>
          m.componentId === 'comp-pwr-solar-rosa'
            ? { ...m, quantity: wingCount, enabled: true }
            : m,
        )
      : [
          ...scenario.spacecraft.modules,
          { componentId: 'comp-pwr-solar-rosa', quantity: wingCount, enabled: true },
        ];
    const modScenario: MissionScenario = {
      ...scenario,
      spacecraft: buildSpacecraftFromModules(
        scenario.spacecraft.id,
        scenario.spacecraft.name,
        nextModules,
        {
          pointingCosineFactor: scenario.spacecraft.power.pointingCosineFactor,
          systemLossFactor: scenario.spacecraft.power.systemLossFactor,
          degradationPerYearPct: scenario.spacecraft.power.degradationPerYearPct,
          dryMassMarginPct: scenario.spacecraft.dryMassMarginPct,
          reservePropellantPct: scenario.spacecraft.reservePropellantPct,
        },
      ),
    };
    const ev = evaluateScenarioVariant(modScenario);
    return {
      inputValue: wingCount,
      wetMassKg: ev.sim.massBudget.wetMassTotalKg,
      minPowerMarginW: ev.sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: ev.sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: ev.feasibleInModel,
      hasUnknownOperationalConstraints: ev.hasUnknownOperationalConstraints,
    };
  });

  // 2. Environmental degradation sweep (alters effective system loss factor WITHOUT altering hardware mass)
  const baseLoss = scenario.spacecraft.power.systemLossFactor;
  const sweepDegradation = [0.5, 0.65, 0.8, 0.9, 1.0].map((lossFactor) => {
    const modScenario: MissionScenario = {
      ...scenario,
      spacecraft: {
        ...scenario.spacecraft,
        power: { ...scenario.spacecraft.power, systemLossFactor: lossFactor },
      },
    };
    const ev = evaluateScenarioVariant(modScenario);
    return {
      inputValue: lossFactor,
      wetMassKg: ev.sim.massBudget.wetMassTotalKg,
      minPowerMarginW: ev.sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: ev.sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: ev.feasibleInModel,
      hasUnknownOperationalConstraints: ev.hasUnknownOperationalConstraints,
    };
  });

  // 3. Engineering orbit duration sweep (re-solves outbound & return trajectories + consumables)
  const baseTransit = scenario.outboundTransitDays;
  const sweepTransit = [0.8, 0.9, 1.0, 1.15, 1.3].map((scale) => {
    const days = Math.max(2, Math.round(baseTransit * scale));
    const modScenario: MissionScenario = {
      ...scenario,
      outboundTransitDays: days,
    };
    const ev = evaluateScenarioVariant(modScenario);
    return {
      inputValue: days,
      wetMassKg: ev.sim.massBudget.wetMassTotalKg,
      minPowerMarginW: ev.sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: ev.sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: ev.feasibleInModel,
      hasUnknownOperationalConstraints: ev.hasUnknownOperationalConstraints,
    };
  });

  return [
    {
      parameterName: 'Solar Array Wing Quantity (Coupled Mass & Power)',
      sweepKind: 'component_quantity',
      unit: 'wings',
      baselineValue: baseSolarCount,
      points: sweepSolarWings,
      decisionFlipNote:
        'Each added GaAs wing adds +390 kg dry mass (plus margin/propellant) while raising 1-AU solar area by +60 m².',
    },
    {
      parameterName: 'Solar Environmental Transmission / System Factor',
      sweepKind: 'environmental_degradation',
      unit: 'factor',
      baselineValue: baseLoss,
      points: sweepDegradation,
      decisionFlipNote:
        'Represents environmental attenuation (e.g., dust/radiation) without changing spacecraft hardware mass.',
    },
    {
      parameterName: 'Outbound Transit Duration',
      sweepKind: 'engineering_parameter',
      unit: 'days',
      baselineValue: baseTransit,
      points: sweepTransit,
      decisionFlipNote:
        'Alters real Lambert outbound & return planetary phasing, manoeuvre delta-v, consumables, and GCR dose.',
    },
  ];
}

interface ContingencySpec {
  id: string;
  label: string;
  assumptionDisclosure: string;
  mutate: (s: MissionScenario) => MissionScenario;
}

const CONTINGENCY_SPECS: readonly ContingencySpec[] = [
  {
    id: 'cont-solar-degradation-25',
    label: 'Solar Array Dust / Radiation Degradation (-25% Effective Transmission)',
    assumptionDisclosure:
      'Assumed 25% reduction in effective systemLossFactor without changing hardware mass.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        power: {
          ...s.spacecraft.power,
          systemLossFactor: Math.max(0.1, s.spacecraft.power.systemLossFactor * 0.75),
        },
      },
    }),
  },
  {
    id: 'cont-eclipse-double',
    label: 'Extended Orbital Eclipse (+100% Eclipse Hours/Day)',
    assumptionDisclosure: 'Assumed doubled educational daily eclipse window (capped at 12 h/day).',
    mutate: (s) => ({
      ...s,
      eclipseDurationHoursPerDay: Math.min(12, Math.max(2, s.eclipseDurationHoursPerDay * 2)),
    }),
  },
  {
    id: 'cont-radiator-loss-30',
    label: 'Thermal Radiator Micrometeroid / Coating Loss (-30% Effective Emissivity)',
    assumptionDisclosure: 'Assumed 30% drop in radiative coating emissivity without changing mass.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        thermal: {
          ...s.spacecraft.thermal,
          emissivity: Math.max(0.05, s.spacecraft.thermal.emissivity * 0.7),
        },
      },
    }),
  },
  {
    id: 'cont-eclss-degraded-75',
    label: 'ECLSS Water Processor Partial Failure (75% Recovery)',
    assumptionDisclosure: 'Assumed closed-loop water recovery drops to 75% across mission.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        lifeSupport: {
          ...s.spacecraft.lifeSupport,
          waterRecyclingEfficiency: Math.min(
            0.75,
            s.spacecraft.lifeSupport.waterRecyclingEfficiency,
          ),
        },
      },
    }),
  },
  {
    id: 'cont-extended-stay-30pct',
    label: 'Delayed Return Window (+30% Orbital Stay)',
    assumptionDisclosure:
      'Assumed 30% longer orbital loiter; re-solves independent return Lambert.',
    mutate: (s) => ({
      ...s,
      orbitalStayDays: Math.max(10, Math.round(s.orbitalStayDays * 1.3 + 15)),
    }),
  },
  {
    id: 'cont-isru-unavailable',
    label: 'Zero Surface ISRU Availability (0% Makeup Water Offset)',
    assumptionDisclosure: 'Assumed 100% Earth-launched water consumables backup.',
    mutate: (s) => ({
      ...s,
      isruWaterReductionPct: 0,
    }),
  },
  {
    id: 'cont-prop-isp-drop-10pct',
    label: 'Main Engine Mixture Shift (-10% Effective Isp)',
    assumptionDisclosure: 'Assumed 10% degradation in effective specific impulse.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        propulsion: {
          ...s.spacecraft.propulsion,
          ispSeconds: Math.max(180, s.spacecraft.propulsion.ispSeconds * 0.9),
        },
      },
    }),
  },
  {
    id: 'cont-dry-mass-growth-25pct',
    label: 'Phase-A Dry Mass Growth (+25% Margin Allocation)',
    assumptionDisclosure: 'Assumed dry mass engineering margin growth to 25%.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        dryMassMarginPct: 25,
      },
    }),
  },
  {
    id: 'cont-pointing-loss-35pct',
    label: 'Array Gimbal Stiction (Pointing Cosine 0.65)',
    assumptionDisclosure: 'Assumed off-normal solar incidence cosine factor of 0.65.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        power: {
          ...s.spacecraft.power,
          pointingCosineFactor: 0.65,
        },
      },
    }),
  },
];

/** Run all 9 deterministic clearly-disclosed assumed contingency checks against the baseline. */
export function runContingencyScenarios(
  scenario: MissionScenario,
  baseline: SimulationState,
): MissionImpactAssessment['contingencyResults'] {
  const baseWet = baseline.massBudget.wetMassTotalKg;
  return CONTINGENCY_SPECS.map((spec) => {
    const mutated = spec.mutate(scenario);
    const { sim } = evaluateScenarioVariant(mutated, 30);
    const failing = sim.constraints
      .filter((c) => c.state === 'unsatisfied' || c.state === 'unsupported')
      .map((c) => c.label);

    const hasUnsupported = sim.constraints.some((c) => c.state === 'unsupported');
    const hasUnsatisfied =
      sim.lifecycle !== 'completed' || sim.constraints.some((c) => c.state === 'unsatisfied');
    const state: FeasibilityState = hasUnsupported
      ? 'unsupported'
      : hasUnsatisfied
        ? 'unsatisfied'
        : 'satisfied_within_model';

    const wetMassDeltaKg =
      baseWet !== null && sim.massBudget.wetMassTotalKg !== null
        ? sim.massBudget.wetMassTotalKg - baseWet
        : null;

    return {
      id: spec.id,
      label: spec.label,
      assumptionDisclosure: spec.assumptionDisclosure,
      state,
      wetMassDeltaKg,
      powerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      batteryDeficitWh: sim.totalUnmetEnergyWh,
      affectedRequirements: failing,
    };
  });
}

/**
 * Evaluate Pareto non-dominance over `(wetMassKg, totalMissionDays)` while explicitly separating
 * infeasible, unsupported, and partially-evaluated (unknown constraints) alternatives.
 * Requires >= 2 eligible alternatives to mark Pareto trade-front optimality.
 */
export function compareDesignAlternatives(alternatives: DesignAlternative[]): DesignAlternative[] {
  const eligible = alternatives.filter(
    (a) =>
      a.wetMassKg !== null &&
      a.unsatisfiedConstraintCount === 0 &&
      (a.evaluationStatus === 'feasible_within_model' ||
        a.evaluationStatus === 'partially_evaluated_unknowns'),
  );

  return alternatives.map((alt) => {
    if (
      eligible.length < 2 ||
      alt.wetMassKg === null ||
      alt.unsatisfiedConstraintCount > 0 ||
      alt.evaluationStatus === 'unsatisfied' ||
      alt.evaluationStatus === 'unsupported'
    ) {
      return { ...alt, isParetoOptimalMassVsDuration: false };
    }

    const dominated = eligible.some((other) => {
      if (other.id === alt.id || other.wetMassKg === null) return false;
      const noWorse =
        other.wetMassKg <= alt.wetMassKg! && other.totalMissionDays <= alt.totalMissionDays;
      const strictlyBetter =
        other.wetMassKg < alt.wetMassKg! || other.totalMissionDays < alt.totalMissionDays;
      return noWorse && strictlyBetter;
    });

    return { ...alt, isParetoOptimalMassVsDuration: !dominated };
  });
}

/** Build the unified observation-driven engineering analysis, sweeps, and contingency assessment. */
export function evaluateMissionImpactAssessment(
  scenario: MissionScenario,
  simulation: SimulationState,
): MissionImpactAssessment {
  return {
    scenarioId: scenario.id,
    targetBodyId: scenario.destinationBodyId,
    engineeringLinks: evaluateObservationDrivenDesign(scenario, simulation),
    sensitivitySweeps: runEngineeringSensitivitySweep(scenario),
    contingencyResults: runContingencyScenarios(scenario, simulation),
  };
}
