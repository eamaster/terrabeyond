import { z } from 'zod';
import {
  QuantifiedValueSchema,
  ScientificClassificationSchema,
  SourceProvenanceSchema,
  Vector3Schema,
} from './schemas.js';

export const TechnologyMaturityLevelSchema = z.enum([
  'demonstrated_relevant_env',
  'demonstrated_limited_env',
  'under_development',
  'experimental',
  'theoretical',
]);
export type TechnologyMaturityLevel = z.infer<typeof TechnologyMaturityLevelSchema>;

export const TechnologyMaturitySchema = z.object({
  level: TechnologyMaturityLevelSchema,
  trlRange: z.string().min(1),
  missionSpecificContext: z.string().min(1),
  humanRatedNote: z.string().min(1),
  disclosure: z.string().min(1),
});
export type TechnologyMaturity = z.infer<typeof TechnologyMaturitySchema>;

export const FeasibilityStateSchema = z.enum([
  'satisfied_within_model',
  'unsatisfied',
  'unknown',
  'unsupported',
  'not_applicable',
]);
export type FeasibilityState = z.infer<typeof FeasibilityStateSchema>;

export const UncertaintyCategorySchema = z.enum([
  'measured_uncertainty',
  'model_uncertainty',
  'numerical_error',
  'engineering_assumption_range',
  'unknown_uncertainty',
]);
export type UncertaintyCategory = z.infer<typeof UncertaintyCategorySchema>;

export const UncertaintyModelSchema = z.object({
  category: UncertaintyCategorySchema,
  relativePlusMinusPct: z.number().nonnegative().nullable(),
  lowerBound: z.number().finite().nullable(),
  upperBound: z.number().finite().nullable(),
  unit: z.string().min(1),
  distributionBasis: z.string().min(1),
  notes: z.string().min(1),
});
export type UncertaintyModel = z.infer<typeof UncertaintyModelSchema>;

export const ModelCredibilityRecordSchema = z.object({
  modelId: z.string().min(1),
  modelVersion: z.string().min(1),
  intendedUse: z.string().min(1),
  mathematicalFormulation: z.string().min(1),
  parameterSources: z.array(z.string().min(1)).min(1),
  verificationStatus: z.enum(['verified_analytical_and_unit', 'verified_regression', 'unverified']),
  independentValidationStatus: z.enum([
    'benchmarked_against_external_reference',
    'partially_benchmarked',
    'unvalidated_conceptual_model',
  ]),
  benchmarkSummary: z.string().min(1),
  numericalUncertainty: z.string().min(1),
  scientificUncertainty: z.string().min(1),
  validityDomain: z.string().min(1),
  unsupportedApplications: z.array(z.string().min(1)).min(1),
  knownLimitations: z.array(z.string().min(1)).min(1),
  formalComplianceClaim: z.literal('unaccredited_open_source_research_software'),
});
export type ModelCredibilityRecord = z.infer<typeof ModelCredibilityRecordSchema>;

export const SpacecraftSubsystemCategorySchema = z.enum([
  'command_navigation',
  'crew_habitat',
  'scientific_payload',
  'communications',
  'propulsion',
  'propellant_storage',
  'power_generation',
  'energy_storage',
  'life_support',
  'thermal_management',
  'radiation_protection',
  'structural_mass',
  'cargo_logistics',
]);
export type SpacecraftSubsystemCategory = z.infer<typeof SpacecraftSubsystemCategorySchema>;

export const PropulsionRegimeSchema = z.enum([
  'chemical_impulsive',
  'solar_electric_low_thrust',
  'nuclear_thermal_conceptual',
  'solar_sail_conceptual',
  'theoretical_concept',
]);
export type PropulsionRegime = z.infer<typeof PropulsionRegimeSchema>;

export const TechnologyDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  subsystemCategory: SpacecraftSubsystemCategorySchema,
  propulsionRegime: PropulsionRegimeSchema.optional(),
  summary: z.string().min(1),
  isConceptualOnly: z.boolean(),
  flightHeritageNote: z.string().min(1),
  maturity: TechnologyMaturitySchema,
  nominalSpecificImpulseS: QuantifiedValueSchema,
  nominalEfficiency: QuantifiedValueSchema,
  operatingConstraints: z.array(z.string().min(1)),
  classification: ScientificClassificationSchema,
  provenance: SourceProvenanceSchema,
});
export type TechnologyDefinition = z.infer<typeof TechnologyDefinitionSchema>;

export const ComponentGeometryMetaSchema = z.object({
  shape: z.enum(['cylinder', 'box', 'panel', 'dish', 'sphere', 'truss']),
  dimensionsM: z.object({
    x: z.number().positive(),
    y: z.number().positive(),
    z: z.number().positive(),
  }),
  mountZone: z.enum([
    'aft_propulsion',
    'core_bus',
    'forward_payload',
    'port_wing',
    'starboard_wing',
    'dorsal_mast',
    'ventral_radiator',
  ]),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type ComponentGeometryMeta = z.infer<typeof ComponentGeometryMetaSchema>;

export const ComponentDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: SpacecraftSubsystemCategorySchema,
  technologyId: z.string().min(1),
  description: z.string().min(1),
  isFlightQualifiedHardware: z.boolean(),
  dryMassKg: z.number().positive(),
  massMarginPct: z.number().min(0).max(50),
  powerDemandW: z.number().nonnegative(),
  powerGeneration1AuW: z.number().nonnegative(),
  energyCapacityWh: z.number().nonnegative(),
  heatLoadW: z.number().nonnegative(),
  heatRejectionCapacityW: z.number().nonnegative(),
  minCount: z.number().int().min(0).max(8),
  maxCount: z.number().int().min(1).max(8),
  requiresCategories: z.array(SpacecraftSubsystemCategorySchema),
  incompatibleTechnologyIds: z.array(z.string().min(1)),
  propulsionRegime: PropulsionRegimeSchema.optional(),
  specificImpulseS: z.number().positive().optional(),
  radiatorAreaM2: z.number().nonnegative().optional(),
  solarArrayAreaM2: z.number().nonnegative().optional(),
  solarCellEfficiency: z.number().min(0).max(0.5).optional(),
  radiationShieldingGcm2: z.number().nonnegative().optional(),
  communicationsBand: z.enum(['S', 'X', 'Ka']).optional(),
  antennaDiameterM: z.number().nonnegative().optional(),
  geometry: ComponentGeometryMetaSchema,
  maturity: TechnologyMaturitySchema,
  uncertainty: UncertaintyModelSchema,
  knownLimitations: z.array(z.string().min(1)).min(1),
  classification: ScientificClassificationSchema,
  provenance: SourceProvenanceSchema,
});
export type ComponentDefinition = z.infer<typeof ComponentDefinitionSchema>;

export const PropulsionSystemSchema = z.object({
  regime: PropulsionRegimeSchema,
  ispSeconds: z.number().positive(),
  propellantTypeLabel: z.string().min(1),
  supportsImpulsiveHohmannLambert: z.boolean(),
});
export type PropulsionSystem = z.infer<typeof PropulsionSystemSchema>;

export const PowerSystemSchema = z.object({
  solarArrayAreaM2: z.number().nonnegative(),
  solarCellEfficiency: z.number().min(0).max(0.5),
  pointingCosineFactor: z.number().min(0.1).max(1),
  systemLossFactor: z.number().min(0.1).max(1),
  degradationPerYearPct: z.number().min(0).max(20),
  auxiliaryNuclearPowerW: z.number().nonnegative(),
});
export type PowerSystem = z.infer<typeof PowerSystemSchema>;

export const EnergyStorageSystemSchema = z.object({
  totalCapacityWh: z.number().nonnegative(),
  chargeEfficiency: z.number().min(0.1).max(1),
  dischargeEfficiency: z.number().min(0.1).max(1),
  minReserveSocFraction: z.number().min(0).max(0.8),
});
export type EnergyStorageSystem = z.infer<typeof EnergyStorageSystemSchema>;

export const ThermalSystemSchema = z.object({
  radiatorAreaM2: z.number().nonnegative(),
  emissivity: z.number().min(0.05).max(1),
  radiatorTempK: z.number().min(100).max(600),
  solarAbsorptance: z.number().min(0.02).max(1),
});
export type ThermalSystem = z.infer<typeof ThermalSystemSchema>;

export const HabitatSystemSchema = z.object({
  crewCapacity: z.number().int().min(0).max(24),
  shieldingGcm2: z.number().min(0).max(100),
  hasStormShelter: z.boolean(),
});
export type HabitatSystem = z.infer<typeof HabitatSystemSchema>;

export const LifeSupportSystemSchema = z.object({
  waterRecyclingEfficiency: z.number().min(0).max(0.98),
  oxygenRecyclingEfficiency: z.number().min(0).max(0.95),
  sparePartsAllowancePct: z.number().min(0).max(50),
});
export type LifeSupportSystem = z.infer<typeof LifeSupportSystemSchema>;

export const CommunicationSystemSchema = z.object({
  band: z.enum(['S', 'X', 'Ka']),
  transmitPowerW: z.number().positive(),
  antennaDiameterM: z.number().positive(),
  requiresRelaysAtTarget: z.boolean(),
});
export type CommunicationSystem = z.infer<typeof CommunicationSystemSchema>;

export const NavigationSystemSchema = z.object({
  type: z.enum(['dsn_radiometric_optical', 'autonomous_optical_research_concept']),
  ephemerisFrame: z.string().min(1),
  limitationNote: z.string().min(1),
});
export type NavigationSystem = z.infer<typeof NavigationSystemSchema>;

export const ScientificPayloadSchema = z.object({
  instrumentSummary: z.string().min(1),
  allocatedMassKg: z.number().nonnegative(),
  allocatedPowerW: z.number().nonnegative(),
});
export type ScientificPayload = z.infer<typeof ScientificPayloadSchema>;

export const SpacecraftSubsystemSchema = z.object({
  componentId: z.string().min(1),
  quantity: z.number().int().min(1).max(8),
  enabled: z.boolean(),
});
export type SpacecraftSubsystem = z.infer<typeof SpacecraftSubsystemSchema>;

export const SpacecraftConfigurationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  catalogVersion: z.string().min(1),
  modules: z.array(SpacecraftSubsystemSchema).min(1),
  propulsion: PropulsionSystemSchema,
  power: PowerSystemSchema,
  energyStorage: EnergyStorageSystemSchema,
  thermal: ThermalSystemSchema,
  habitat: HabitatSystemSchema,
  lifeSupport: LifeSupportSystemSchema,
  communications: CommunicationSystemSchema,
  navigation: NavigationSystemSchema,
  scientificPayload: ScientificPayloadSchema,
  isCrewed: z.boolean(),
  dryMassMarginPct: z.number().min(0).max(40),
  reservePropellantPct: z.number().min(0).max(25),
});
export type SpacecraftConfiguration = z.infer<typeof SpacecraftConfigurationSchema>;

export const MissionPhaseSchema = z.object({
  id: z.enum([
    'departure_orbit',
    'departure_manoeuvre',
    'interplanetary_transfer',
    'cruise_corrections',
    'arrival',
    'orbital_operations',
    'surface_operations',
    'return_departure',
    'return_transfer',
    'mission_termination',
  ]),
  label: z.string().min(1),
  startDay: z.number().nonnegative(),
  endDay: z.number().nonnegative(),
  durationDays: z.number().nonnegative(),
  startEpochUtc: z.string().min(1),
  endEpochUtc: z.string().min(1),
  referenceFrame: z.string().min(1),
  applicablePhysics: z.string().min(1),
  limitations: z.array(z.string().min(1)),
  consumablesActive: z.boolean(),
});
export type MissionPhase = z.infer<typeof MissionPhaseSchema>;

export const MissionScenarioSchema = z.object({
  id: z.string().min(1),
  scenarioRevision: z.number().int().min(1),
  name: z.string().min(1),
  departureBodyId: z.string().min(1),
  destinationBodyId: z.string().min(1),
  missionClass: z.enum(['flyby', 'orbiter', 'crewed_surface', 'robotic_lander']),
  departureDateUtc: z.string().min(1),
  outboundTransitDays: z.number().positive(),
  orbitalStayDays: z.number().nonnegative(),
  surfaceStayDays: z.number().nonnegative(),
  returnTransitDays: z.number().nonnegative(),
  crewSize: z.number().int().min(0).max(24),
  parkingOrbitAltitudeKm: z.number().nonnegative(),
  arrivalOrbitAltitudeKm: z.number().nonnegative(),
  eclipseDurationHoursPerDay: z.number().min(0).max(12),
  isruWaterReductionPct: z.number().min(0).max(100),
  spacecraft: SpacecraftConfigurationSchema,
});
export type MissionScenario = z.infer<typeof MissionScenarioSchema>;

export const EngineeringConstraintSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    'dependency',
    'mass',
    'propulsion',
    'power',
    'energy_storage',
    'thermal',
    'communications',
    'life_support',
    'radiation',
    'science_evidence',
  ]),
  label: z.string().min(1),
  state: FeasibilityStateSchema,
  marginDescription: z.string().min(1),
  remediationHint: z.string().min(1),
  supportingDatasetIds: z.array(z.string()),
});
export type EngineeringConstraint = z.infer<typeof EngineeringConstraintSchema>;

export const MassBudgetSchema = z.object({
  structuralMassKg: z.number().nonnegative(),
  subsystemDryMassKg: z.number().nonnegative(),
  payloadMassKg: z.number().nonnegative(),
  dryMassTotalKg: z.number().nonnegative(),
  reservesAndMarginsKg: z.number().nonnegative(),
  storedConsumablesKg: z.number().nonnegative(),
  usablePropellantKg: z.number().nonnegative().nullable(),
  reservePropellantKg: z.number().nonnegative().nullable(),
  propellantMassKg: z.number().nonnegative().nullable(),
  wetMassTotalKg: z.number().positive().nullable(),
  conservationResidualKg: z.number().nonnegative().nullable(),
  tankCapacityDisclosure: z.string().min(1),
  isComplete: z.boolean(),
  incompleteReasons: z.array(z.string()),
});
export type MassBudget = z.infer<typeof MassBudgetSchema>;

export const ManoeuvreLedgerEntrySchema = z.object({
  id: z.string().min(1),
  phaseId: z.string().min(1),
  day: z.number().nonnegative(),
  epochUtc: z.string().min(1),
  modelId: z.string().min(1),
  deltaVKmS: z.number().nonnegative(),
  ispSeconds: z.number().positive(),
  massBeforeKg: z.number().positive(),
  massAfterKg: z.number().positive(),
  propellantUsedKg: z.number().nonnegative(),
  remainingPropellantKg: z.number().nonnegative(),
  reservePropellantKg: z.number().nonnegative(),
  assumptions: z.array(z.string().min(1)).min(1),
  limitations: z.array(z.string().min(1)).min(1),
});
export type ManoeuvreLedgerEntry = z.infer<typeof ManoeuvreLedgerEntrySchema>;

export const PowerBudgetSchema = z.object({
  heliocentricDistanceAu: z.number().positive(),
  solarFluxWM2: z.number().nonnegative(),
  instantaneousSolarGenerationW: z.number().nonnegative(),
  auxiliaryNuclearGenerationW: z.number().nonnegative(),
  totalGenerationW: z.number().nonnegative(),
  nominalDemandW: z.number().nonnegative(),
  instantaneousNetPowerW: z.number().finite(),
  dailyEnergyGeneratedWh: z.number().nonnegative(),
  dailyEnergyDemandWh: z.number().nonnegative(),
  eclipseEnergyDeficitWh: z.number().nonnegative(),
  batteryChargedWh: z.number().nonnegative(),
  batteryDischargedWh: z.number().nonnegative(),
  curtailedGenerationWh: z.number().nonnegative(),
  unmetDemandWh: z.number().nonnegative(),
  storageCapacityWh: z.number().nonnegative(),
  usableStorageWh: z.number().nonnegative(),
  reserveSocFloorWh: z.number().nonnegative(),
  minBatterySocWh: z.number().nonnegative(),
  eclipseBasisDisclosure: z.string().min(1),
  powerState: FeasibilityStateSchema,
  energyStorageState: FeasibilityStateSchema,
});
export type PowerBudget = z.infer<typeof PowerBudgetSchema>;

export const ThermalBudgetSchema = z.object({
  internalHeatLoadW: z.number().nonnegative(),
  estimatedAbsorbedSolarHeatW: z.number().nonnegative(),
  totalHeatLoadW: z.number().nonnegative(),
  radiativeRejectionCapacityW: z.number().nonnegative(),
  netThermalMarginW: z.number().finite(),
  state: FeasibilityStateSchema,
});
export type ThermalBudget = z.infer<typeof ThermalBudgetSchema>;

export const ConsumablesBudgetSchema = z.object({
  applicable: z.boolean(),
  totalMissionDays: z.number().nonnegative(),
  netWaterKg: z.number().nonnegative(),
  netOxygenKg: z.number().nonnegative(),
  dryFoodKg: z.number().nonnegative(),
  sparePartsKg: z.number().nonnegative(),
  totalConsumablesKg: z.number().nonnegative(),
  estimatedTotalGcrSv: z.number().nonnegative().nullable(),
  state: FeasibilityStateSchema,
});
export type ConsumablesBudget = z.infer<typeof ConsumablesBudgetSchema>;

export const SimulationLifecycleStateSchema = z.enum([
  'draft',
  'invalid',
  'validated',
  'queued',
  'running',
  'cancelling',
  'cancelled',
  'completed',
  'failed',
  'outdated',
]);
export type SimulationLifecycleState = z.infer<typeof SimulationLifecycleStateSchema>;

export const SimulationEventSchema = z.object({
  day: z.number().nonnegative(),
  epochUtc: z.string().min(1),
  severity: z.enum(['info', 'warning', 'error']),
  phaseId: z.string().min(1),
  message: z.string().min(1),
});
export type SimulationEvent = z.infer<typeof SimulationEventSchema>;

export const SimulationSampleSchema = z.object({
  stepIndex: z.number().int().nonnegative(),
  elapsedDays: z.number().nonnegative(),
  epochUtc: z.string().min(1),
  phaseId: z.string().min(1),
  referenceFrame: z.string().min(1),
  propagationStatus: z.enum([
    'propagated_keplerian',
    'ephemeris_body_bound',
    'geocentric_patched_keplerian',
  ]),
  positionEclipticAu: Vector3Schema,
  velocityEclipticKmS: Vector3Schema,
  velocityKmS: z.number().nonnegative(),
  distanceTravelledAu: z.number().nonnegative(),
  remainingDays: z.number().nonnegative(),
  heliocentricDistanceAu: z.number().nonnegative(),
  earthDistanceKm: z.number().nonnegative(),
  oneWayLightTimeSec: z.number().nonnegative(),
  powerGeneratedW: z.number().nonnegative(),
  powerDemandW: z.number().nonnegative(),
  batterySocWh: z.number().nonnegative(),
  unmetEnergyWh: z.number().nonnegative(),
  remainingConsumablesKg: z.number().nonnegative(),
  remainingSpacecraftMassKg: z.number().positive(),
  cumulativeGcrSv: z.number().nonnegative().nullable(),
});
export type SimulationSample = z.infer<typeof SimulationSampleSchema>;

export const SimulationSolverSettingsSchema = z.object({
  lambertToleranceAu: z.number().positive(),
  maxSteps: z.number().int().positive(),
  deterministicSeed: z.number().int(),
  outboundModel: z.string().min(1),
  returnModel: z.string().min(1).nullable(),
});
export type SimulationSolverSettings = z.infer<typeof SimulationSolverSettingsSchema>;

export const SimulationStateSchema = z.object({
  runId: z.string().min(1),
  scenarioId: z.string().min(1),
  scenarioRevision: z.number().int().min(1),
  lifecycle: SimulationLifecycleStateSchema,
  engineVersion: z.string().min(1),
  catalogVersion: z.string().min(1),
  progressPct: z.number().min(0).max(100),
  phases: z.array(MissionPhaseSchema),
  manoeuvres: z.array(ManoeuvreLedgerEntrySchema),
  samples: z.array(SimulationSampleSchema),
  events: z.array(SimulationEventSchema),
  constraints: z.array(EngineeringConstraintSchema),
  massBudget: MassBudgetSchema,
  minPowerBudget: PowerBudgetSchema,
  worstStoragePowerBudget: PowerBudgetSchema,
  thermalBudget: ThermalBudgetSchema,
  consumablesBudget: ConsumablesBudgetSchema,
  totalUnmetEnergyWh: z.number().nonnegative(),
  minBatterySocWh: z.number().nonnegative(),
  solverSettings: SimulationSolverSettingsSchema,
  modelCredibilityIds: z.array(z.string().min(1)),
  warnings: z.array(z.string()),
  errors: z.array(z.string()),
  deterministicSeed: z.number().int(),
  completedAtUtc: z.string().min(1).nullable(),
});
export type SimulationState = z.infer<typeof SimulationStateSchema>;

export const EngineeringEvidenceRequirementSchema = z.object({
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
  supportingDatasetIds: z.array(z.string()),
  state: FeasibilityStateSchema,
});
export type EngineeringEvidenceRequirement = z.infer<typeof EngineeringEvidenceRequirementSchema>;

export const DesignAlternativeSchema = z.object({
  id: z.string().min(1),
  runId: z.string().min(1),
  label: z.string().min(1),
  savedAtUtc: z.string().min(1),
  scenario: MissionScenarioSchema,
  wetMassKg: z.number().positive().nullable(),
  propellantMassKg: z.number().nonnegative().nullable(),
  consumablesKg: z.number().nonnegative(),
  totalMissionDays: z.number().positive(),
  minPowerMarginW: z.number().finite(),
  highestMaturityWarningLevel: TechnologyMaturityLevelSchema,
  unsatisfiedConstraintCount: z.number().int().nonnegative(),
  unsupportedOrUnknownCount: z.number().int().nonnegative(),
  evaluationStatus: z.enum([
    'feasible_within_model',
    'partially_evaluated_unknowns',
    'unsatisfied',
    'unsupported',
  ]),
  isParetoOptimalMassVsDuration: z.boolean().default(false),
});
export type DesignAlternative = z.infer<typeof DesignAlternativeSchema>;

export const MissionImpactAssessmentSchema = z.object({
  scenarioId: z.string().min(1),
  targetBodyId: z.string().min(1),
  engineeringLinks: z.array(EngineeringEvidenceRequirementSchema),
  sensitivitySweeps: z.array(
    z.object({
      parameterName: z.string().min(1),
      sweepKind: z.enum([
        'component_quantity',
        'engineering_parameter',
        'environmental_degradation',
      ]),
      unit: z.string().min(1),
      baselineValue: z.number().finite(),
      points: z.array(
        z.object({
          inputValue: z.number().finite(),
          wetMassKg: z.number().positive().nullable(),
          minPowerMarginW: z.number().finite(),
          consumablesKg: z.number().nonnegative(),
          feasibleInModel: z.boolean(),
          hasUnknownOperationalConstraints: z.boolean(),
        }),
      ),
      decisionFlipNote: z.string().min(1),
    }),
  ),
  contingencyResults: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      assumptionDisclosure: z.string().min(1),
      state: FeasibilityStateSchema,
      wetMassDeltaKg: z.number().finite().nullable(),
      powerMarginW: z.number().finite(),
      batteryDeficitWh: z.number().nonnegative(),
      affectedRequirements: z.array(z.string()),
    }),
  ),
});
export type MissionImpactAssessment = z.infer<typeof MissionImpactAssessmentSchema>;

export const SimulationRunEnvelopeSchema = z.object({
  runId: z.string().min(1),
  scenarioId: z.string().min(1),
  scenarioRevision: z.number().int().min(1),
  scenarioDigest: z.string().regex(/^[0-9a-f]{64}$/),
  immutableScenarioSnapshot: MissionScenarioSchema,
  engineVersion: z.string().min(1),
  catalogVersion: z.string().min(1),
  modelCredibilityIds: z.array(z.string().min(1)).min(1),
  datasetIds: z.array(z.string()),
  solverSettings: SimulationSolverSettingsSchema,
  simulation: SimulationStateSchema,
  impactAssessment: MissionImpactAssessmentSchema.nullable(),
  createdAtUtc: z.string().min(1),
});
export type SimulationRunEnvelope = z.infer<typeof SimulationRunEnvelopeSchema>;

export const ReproducibleSimulationManifestSchema = z.object({
  manifestType: z.literal('terrabeyond-mission-simulation-v3'),
  schemaVersion: z.string().min(1),
  engineVersion: z.string().min(1),
  catalogVersion: z.string().min(1),
  generatedAtUtc: z.string().min(1),
  digestAlgorithm: z.literal('SHA-256'),
  deterministicContentHash: z.string().regex(/^[0-9a-f]{64}$/),
  integrityNotice: z.string().min(1),
  referenceFrames: z.array(z.string().min(1)).min(1),
  timeSystem: z.literal('UTC'),
  units: z.literal('SI (kg, m, km, s, W, Wh, K, Sv)'),
  solverSettings: SimulationSolverSettingsSchema,
  scenarioSnapshot: MissionScenarioSchema,
  simulationResultSnapshot: SimulationStateSchema,
  modelCredibilityIds: z.array(z.string().min(1)).min(1),
  datasetIds: z.array(z.string()),
  assumptions: z.array(z.string().min(1)).min(1),
  limitations: z.array(z.string().min(1)).min(1),
});
export type ReproducibleSimulationManifest = z.infer<typeof ReproducibleSimulationManifestSchema>;
