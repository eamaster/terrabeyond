import rawCuratedDatasets from '../../../../scientific-data/curated-datasets.json' with { type: 'json' };
import type {
  DesignAlternative,
  EngineeringEvidenceRequirement,
  FeasibilityState,
  MissionImpactAssessment,
  MissionScenario,
  SimulationState,
} from '@terrabeyond/domain';
import { getMissionEvidenceGraphStatus } from '../evidenceGraph.js';
import { getResourcesForBody } from '../resources.js';
import { runDeterministicMissionSimulation } from './simulator.js';

interface CuratedDatasetRef {
  id: string;
  title: string;
  targetBodyIds: string[];
  modality: string;
}

const CURATED_DATASET_REFS = rawCuratedDatasets as unknown as CuratedDatasetRef[];

function datasetsForTarget(bodyId: string): CuratedDatasetRef[] {
  return CURATED_DATASET_REFS.filter((d) => d.targetBodyIds.includes(bodyId));
}

/**
 * Link real scientific archive observations and physical target knowledge gaps directly
 * to spacecraft subsystems (`EngineeringEvidenceRequirement[]`).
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

  if (scenario.destinationBodyId === 'mars') {
    const sharadAndMons = datasetIds.filter(
      (id) =>
        id === 'urn:nasa:pds:mro-sharad-swim-mars' ||
        id === 'urn:nasa:pds:odyssey-mons-hydrogen' ||
        id === 'urn:nasa:pds:mars2020-moxie-o2',
    );
    links.push({
      id: 'obs-mars-isru-overburden',
      targetBodyId: 'mars',
      environmentalParameter: 'Subsurface water-ice overburden depth (1-15 m blind zone)',
      subsystemCategory: 'life_support',
      requirementStatement: `Crewed ECLSS water closure (${(scenario.spacecraft.lifeSupport.waterRecyclingEfficiency * 100).toFixed(0)}%) assumes ${scenario.isruWaterReductionPct}% surface ISRU makeup reduction, which requires resolving 1-15 m ice overburden uncertainty.`,
      uncertaintySource:
        'Odyssey MONS senses <=1 m while SHARAD radar resolves >15 m depth, leaving a 1-15 m dielectric gap.',
      recommendedObservationAction:
        'Deploy orbital 100-300 MHz high-frequency GPR sounder precursor at candidate Arcadia/Deuteronilus ISRU sites.',
      decisionThresholdNote:
        'If overburden exceeds ~5-10 m, excavation mass scales up and closed-loop propellant/ECLSS delivery must carry full baseline makeup.',
      supportingDatasetIds: sharadAndMons,
      state: scenario.isruWaterReductionPct > 0 ? 'unsatisfied' : 'satisfied_within_model',
    });
  } else if (scenario.destinationBodyId === 'moon') {
    const lunarIds = datasetIds.filter(
      (id) =>
        id === 'urn:nasa:pds:lro-lola-south-pole-dem' ||
        id === 'urn:nasa:pds:lro-diviner-polar-thermal' ||
        id === 'urn:nasa:pds:lro-lend-polar-hydrogen',
    );
    links.push({
      id: 'obs-moon-psr-thermal-power',
      targetBodyId: 'moon',
      environmentalParameter:
        'South-polar permanently shadowed crater thermal extremes (~40 K) & illumination cycles',
      subsystemCategory: 'power_generation',
      requirementStatement: `Orbital eclipse (${scenario.eclipseDurationHoursPerDay} h/d) and lunar PSR cold traps drive battery capacity (${scenario.spacecraft.energyStorage.totalCapacityWh} Wh) and radiator heater survival margins.`,
      uncertaintySource:
        'Sub-meter surface boulder slopes and localized PSR regolith ice heterogeneity remain unresolved at rover/lander landing scale.',
      recommendedObservationAction:
        'Target sub-meter stereo illumination & thermal inertia imaging of candidate south-polar ridges before lander sizing.',
      decisionThresholdNote:
        'Eclipse durations above 3-6 days without sunlit ridge tracking invalidate Li-Ion-only energy storage closure.',
      supportingDatasetIds: lunarIds,
      state:
        simulation.minPowerBudget.energyStorageState === 'satisfied_within_model'
          ? 'satisfied_within_model'
          : 'unsatisfied',
    });
  } else {
    links.push({
      id: `obs-${scenario.destinationBodyId}-environment`,
      targetBodyId: scenario.destinationBodyId,
      environmentalParameter: `${scenario.destinationBodyId} environmental & remote-sensing evidence status`,
      subsystemCategory: 'scientific_payload',
      requirementStatement:
        evidenceGraphStatus.status === 'unavailable'
          ? evidenceGraphStatus.reason
          : 'Target environment tracked against curated PDS remote sensing records.',
      uncertaintySource:
        datasetIds.length > 0
          ? 'Curated planetary datasets cover macro-scale properties; local engineering boundary conditions remain sparse.'
          : 'Zero local surface engineering characterization datasets in bundled curated archive.',
      recommendedObservationAction:
        datasetIds.length > 0
          ? 'Prioritize high-SNR orbital spectrometry & plasma/radiation field characterization ahead of capture/lander design.'
          : 'Conduct precursor remote-sensing flyby/orbiter campaign before committing high-TRL surface architectures.',
      decisionThresholdNote:
        'Absence of local radiation belt and compositional evidence forces subsystems into explicit unknown/unsupported states.',
      supportingDatasetIds: datasetIds,
      state: datasetIds.length > 0 ? 'satisfied_within_model' : 'unknown',
    });
  }

  // Always attach radiation & dust/power environmental link grounded in resources or telemetry.
  if (resources.length > 0) {
    const res = resources[0]!;
    links.push({
      id: `obs-${scenario.destinationBodyId}-resource-utilization`,
      targetBodyId: scenario.destinationBodyId,
      environmentalParameter: `Local ISRU feedstock uncertainty (${res.resourceName})`,
      subsystemCategory: 'cargo_logistics',
      requirementStatement: `${res.resourceName} classified as "${res.evidenceStage}"; ${res.missionImplication}`,
      uncertaintySource: `${res.accessibilitySummary} (${res.extractionEnergyNote})`,
      recommendedObservationAction:
        'Acquire higher-resolution precursor dielectric/neutron spectra before committing ISRU cargo mass.',
      decisionThresholdNote:
        'Uncertain feedstock purity shifts system preference between Earth-carried cryogenic consumables and surface ISRU plants.',
      supportingDatasetIds: res.supportingDatasetIds,
      state: 'unknown',
    });
  }

  links.push({
    id: `obs-${scenario.destinationBodyId}-heliocentric-solar`,
    targetBodyId: scenario.destinationBodyId,
    environmentalParameter: `Heliocentric irradiance (${simulation.minPowerBudget.solarFluxWM2.toFixed(1)} W/m^2 at ${simulation.minPowerBudget.heliocentricDistanceAu.toFixed(2)} AU)`,
    subsystemCategory: 'power_generation',
    requirementStatement: `Solar irradiance scales by 1/r_AU^2; worst-case array + MMRTG margin is ${simulation.minPowerBudget.instantaneousNetPowerW.toFixed(0)} W.`,
    uncertaintySource:
      scenario.destinationBodyId === 'mars'
        ? 'Regional/global Mars dust optical depth (tau > 2) can attenuate surface solar flux beyond nominal inverse-square loss.'
        : 'Pointing cosine degradation and radiation fluence vary across orbital beta angles.',
    recommendedObservationAction:
      scenario.destinationBodyId === 'mars'
        ? 'Monitor seasonal Mars dust climatology and incorporate solar degradation margins before surface ops.'
        : 'Maintain conservative system loss factors and nuclear auxiliary backups beyond 3 AU.',
    decisionThresholdNote:
      'Power balance crosses below zero below ~0.9x baseline margin without additional solar wing or nuclear capacity.',
    supportingDatasetIds: datasetIds.slice(0, 2),
    state: simulation.minPowerBudget.powerState,
  });

  return links;
}

/** Sweep key engineering parameters deterministically to locate feasibility decision boundaries. */
export function runEngineeringSensitivitySweep(
  scenario: MissionScenario,
): MissionImpactAssessment['sensitivitySweeps'] {
  const baseArea = Math.max(10, scenario.spacecraft.power.solarArrayAreaM2 || 60);
  const baseIsp = scenario.spacecraft.propulsion.ispSeconds;
  const baseTransit = scenario.outboundTransitDays;

  const sweepSolar = [0.5, 0.75, 1.0, 1.25, 1.5].map((scale) => {
    const area = Math.round(baseArea * scale);
    const modScenario: MissionScenario = {
      ...scenario,
      spacecraft: {
        ...scenario.spacecraft,
        power: { ...scenario.spacecraft.power, solarArrayAreaM2: area },
      },
    };
    const sim = runDeterministicMissionSimulation(modScenario, { maxSteps: 36 });
    return {
      inputValue: area,
      wetMassKg: sim.massBudget.wetMassTotalKg,
      minPowerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: sim.constraints.every(
        (c) => c.state !== 'unsatisfied' && c.state !== 'unsupported',
      ),
    };
  });

  const sweepIsp = [280, 320, baseIsp, Math.max(400, baseIsp + 60), 450].map((isp) => {
    const modScenario: MissionScenario = {
      ...scenario,
      spacecraft: {
        ...scenario.spacecraft,
        propulsion: { ...scenario.spacecraft.propulsion, ispSeconds: isp },
      },
    };
    const sim = runDeterministicMissionSimulation(modScenario, { maxSteps: 36 });
    return {
      inputValue: isp,
      wetMassKg: sim.massBudget.wetMassTotalKg,
      minPowerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: sim.constraints.every(
        (c) => c.state !== 'unsatisfied' && c.state !== 'unsupported',
      ),
    };
  });

  const sweepTransit = [0.75, 0.9, 1.0, 1.25, 1.5].map((scale) => {
    const days = Math.max(2, Math.round(baseTransit * scale));
    const modScenario: MissionScenario = {
      ...scenario,
      outboundTransitDays: days,
    };
    const sim = runDeterministicMissionSimulation(modScenario, { maxSteps: 36 });
    return {
      inputValue: days,
      wetMassKg: sim.massBudget.wetMassTotalKg,
      minPowerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      consumablesKg: sim.consumablesBudget.totalConsumablesKg,
      feasibleInModel: sim.constraints.every(
        (c) => c.state !== 'unsatisfied' && c.state !== 'unsupported',
      ),
    };
  });

  return [
    {
      parameterName: 'Solar Array Area',
      unit: 'm²',
      baselineValue: baseArea,
      points: sweepSolar,
      decisionFlipNote:
        'Crosses into unsatisfied power margin if array area shrinks below worst-case heliocentric load.',
    },
    {
      parameterName: 'Propulsion Specific Impulse (Isp)',
      unit: 's',
      baselineValue: baseIsp,
      points: sweepIsp,
      decisionFlipNote:
        'Higher Isp exponentially decreases Tsiolkovsky propellant fraction; storable vs cryogenic mass dominates.',
    },
    {
      parameterName: 'Outbound Transit Duration',
      unit: 'days',
      baselineValue: baseTransit,
      points: sweepTransit,
      decisionFlipNote:
        'Shorter fast transits elevate delta-v quadratically while reducing crew consumables and GCR dose.',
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
    label: 'Solar Array Dust / Radiation Degradation (-25% Effective Area)',
    assumptionDisclosure: 'Assumed uniform 25% power output reduction; not weather prediction.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        power: {
          ...s.spacecraft.power,
          solarArrayAreaM2: s.spacecraft.power.solarArrayAreaM2 * 0.75,
        },
      },
    }),
  },
  {
    id: 'cont-eclipse-double',
    label: 'Extended Orbital Eclipse (+100% Eclipse Hours/Day)',
    assumptionDisclosure: 'Assumed doubled daily eclipse window (capped at 12 h/day).',
    mutate: (s) => ({
      ...s,
      eclipseDurationHoursPerDay: Math.min(12, Math.max(2, s.eclipseDurationHoursPerDay * 2)),
    }),
  },
  {
    id: 'cont-radiator-loss-30',
    label: 'Thermal Radiator Micrometeroid / Coating Loss (-30% Area)',
    assumptionDisclosure: 'Assumed 30% drop in effective radiative surface area.',
    mutate: (s) => ({
      ...s,
      spacecraft: {
        ...s.spacecraft,
        thermal: {
          ...s.spacecraft.thermal,
          radiatorAreaM2: s.spacecraft.thermal.radiatorAreaM2 * 0.7,
        },
      },
    }),
  },
  {
    id: 'cont-eclss-degraded-75',
    label: 'ECLSS Water Processor Partial Failure (75% Recovery)',
    assumptionDisclosure: 'Assumed closed-loop water recovery drops to 75% mid-mission.',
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
    assumptionDisclosure: 'Assumed 30% longer destination orbital loiter awaiting alignment.',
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
    label: 'Main Engine Mixture Shift / Boiloff (-10% Effective Isp)',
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
    assumptionDisclosure: 'Assumed dry mass margin growth from baseline to 25%.',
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
    const sim = runDeterministicMissionSimulation(mutated, { maxSteps: 30 });
    const failing = sim.constraints
      .filter((c) => c.state === 'unsatisfied' || c.state === 'unsupported')
      .map((c) => c.label);

    const hasUnsupported = sim.constraints.some((c) => c.state === 'unsupported');
    const hasUnsatisfied = sim.constraints.some((c) => c.state === 'unsatisfied');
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
      batteryDeficitWh: Math.max(
        0,
        sim.minPowerBudget.eclipseEnergyDeficitWh - sim.minPowerBudget.usableStorageWh,
      ),
      affectedRequirements: failing,
    };
  });
}

/** Compute non-dominated Pareto front across `(wetMassKg, totalMissionDays)` for feasible designs. */
export function compareDesignAlternatives(alternatives: DesignAlternative[]): DesignAlternative[] {
  return alternatives.map((alt) => {
    const isCompleteFeasible =
      alt.wetMassKg !== null &&
      alt.unsatisfiedConstraintCount === 0 &&
      alt.unsupportedOrUnknownCount === 0;
    if (!isCompleteFeasible || alt.wetMassKg === null) {
      return { ...alt, isParetoOptimalMassVsDuration: false };
    }

    const dominated = alternatives.some((other) => {
      if (other.id === alt.id || other.wetMassKg === null) return false;
      if (other.unsatisfiedConstraintCount > 0 || other.unsupportedOrUnknownCount > 0) {
        return false;
      }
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
