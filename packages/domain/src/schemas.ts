import { z } from 'zod';

/**
 * §13 Scientific Trust & Classification taxonomy.
 */
export const ScientificClassificationSchema = z.enum([
  'observed',
  'derived',
  'calculated',
  'modelled',
  'predicted',
  'hypothesised',
  'unknown',
]);
export type ScientificClassification = z.infer<typeof ScientificClassificationSchema>;

export const DeliveryFreshnessStatusSchema = z.enum([
  'near_real_time',
  'recently_published',
  'historical_observation',
  'cached',
  'stale',
  'reference_texture',
  'unavailable',
  'not_applicable',
]);
export type DeliveryFreshnessStatus = z.infer<typeof DeliveryFreshnessStatusSchema>;

export const AvailabilityStatusSchema = z.enum([
  'available',
  'unavailable',
  'unknown',
  'not_applicable',
]);
export type AvailabilityStatus = z.infer<typeof AvailabilityStatusSchema>;

export const UncertaintyDescriptionSchema = z.object({
  plusMinus: z.number().nonnegative().optional(),
  lowerBound: z.number().optional(),
  upperBound: z.number().optional(),
  unit: z.string().min(1),
  sigmaLevel: z.number().positive().optional(),
  notes: z.string().min(1),
});
export type UncertaintyDescription = z.infer<typeof UncertaintyDescriptionSchema>;

export const SourceProvenanceSchema = z.object({
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  attribution: z.string().min(1),
  datasetIdentifier: z.string().min(1).optional(),
  datasetVersion: z.string().min(1).optional(),
  publicationDate: z.string().optional(),
  retrievalTimeUtc: z.string().optional(),
  license: z.string().min(1),
});
export type SourceProvenance = z.infer<typeof SourceProvenanceSchema>;

export const DataQualityAssessmentSchema = z.object({
  processingLevel: z.enum([
    'raw',
    'partially_processed',
    'calibrated',
    'derived',
    'reference_compilation',
    'unknown',
  ]),
  completenessNotes: z.string().min(1),
  validityDomain: z.string().min(1),
  knownBiasesOrCaveats: z.array(z.string()),
});
export type DataQualityAssessment = z.infer<typeof DataQualityAssessmentSchema>;

/**
 * Discriminated union enforcing §12/§13 rule:
 * Never substitute zero for missing, unknown, or non-applicable scientific values.
 */
export const QuantifiedValueSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    value: z.number().finite(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    unit: z.string().min(1),
    condition: z.string().min(1).optional(),
    classification: ScientificClassificationSchema,
    uncertainty: UncertaintyDescriptionSchema.optional(),
    provenance: SourceProvenanceSchema,
  }),
  z.object({
    status: z.enum(['unavailable', 'unknown', 'not_applicable']),
    reason: z.string().min(1),
    classification: ScientificClassificationSchema.default('unknown'),
  }),
]);
export type QuantifiedValue = z.infer<typeof QuantifiedValueSchema>;

export const BodyClassificationSchema = z.enum([
  'star',
  'terrestrial_planet',
  'gas_giant',
  'ice_giant',
  'natural_satellite',
  'dwarf_planet',
  'asteroid',
  'comet',
]);
export type BodyClassification = z.infer<typeof BodyClassificationSchema>;

export const BodyCapabilitiesSchema = z.object({
  hasSolidSurface: z.boolean(),
  supportsLandingAnalysis: z.boolean(),
  hasAtmosphere: z.boolean(),
  hasIntrinsicMagnetosphere: z.boolean(),
  hasRingSystem: z.boolean(),
  supportsSurfaceOverlays: z.boolean(),
  supportsAtmosphericLayers: z.boolean(),
  supportsObserverHorizon: z.boolean(),
});
export type BodyCapabilities = z.infer<typeof BodyCapabilitiesSchema>;

export const CelestialBodySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  naifId: z.number().int(),
  pdsTargetUrn: z.string().min(1).optional(),
  astronomyEngineName: z.string().min(1).nullable(),
  parentBodyId: z.string().nullable(),
  classification: BodyClassificationSchema,
  summary: z.string().min(1),
  physical: z.object({
    meanRadiusKm: QuantifiedValueSchema,
    equatorialRadiusKm: QuantifiedValueSchema,
    massKg: QuantifiedValueSchema,
    gmKm3S2: QuantifiedValueSchema,
    meanDensityKgM3: QuantifiedValueSchema,
    surfaceGravityMS2: QuantifiedValueSchema,
    escapeVelocityKmS: QuantifiedValueSchema,
    geometricAlbedo: QuantifiedValueSchema,
    surfacePressureBar: QuantifiedValueSchema,
    surfaceTemperatureK: QuantifiedValueSchema,
    solarIrradianceWM2: QuantifiedValueSchema,
    atmosphereMainSpecies: z.array(
      z.object({
        formula: z.string().min(1),
        name: z.string().min(1),
        volumeFractionPct: QuantifiedValueSchema,
      }),
    ),
    magneticDipoleMomentTM3: QuantifiedValueSchema,
    radiationEnvironmentNote: z.string().min(1),
  }),
  orbital: z.object({
    semiMajorAxisAu: QuantifiedValueSchema,
    eccentricity: QuantifiedValueSchema,
    inclinationDeg: QuantifiedValueSchema,
    siderealOrbitPeriodDays: QuantifiedValueSchema,
    synodicPeriodDays: QuantifiedValueSchema,
    meanOrbitalSpeedKmS: QuantifiedValueSchema,
    referenceFrame: z.string().min(1),
  }),
  rotation: z.object({
    siderealRotationPeriodHours: QuantifiedValueSchema,
    obliquityToOrbitDeg: QuantifiedValueSchema,
    poleRaDeg: z.number().finite(),
    poleDecDeg: z.number().finite(),
    primeMeridianW0Deg: z.number().finite(),
    rotationRateDegPerDay: z.number().finite(),
    orientationModel: z.string().min(1),
    orientationIsApproximation: z.boolean(),
  }),
  rendering: z.object({
    overviewTexturePath: z.string().min(1),
    highResTexturePath: z.string().min(1),
    alternateSurfaceTexturePath: z.string().min(1).optional(),
    ringAlphaTexturePath: z.string().min(1).optional(),
    ringInnerRadiusRatio: z.number().positive().optional(),
    ringOuterRadiusRatio: z.number().positive().optional(),
    accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    atmosphereGlowHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    textureAttribution: z.string().min(1),
    textureImageType: z.enum([
      'true_colour_composite',
      'enhanced_colour_mosaic',
      'radar_false_colour',
      'albedo_mosaic',
    ]),
  }),
  capabilities: BodyCapabilitiesSchema,
  supportedDisciplines: z.array(z.string().min(1)).min(1),
  applicableMissionTypes: z.array(z.string().min(1)).min(1),
  knownUncertainties: z.array(z.string().min(1)).min(1),
  provenance: SourceProvenanceSchema,
});
export type CelestialBody = z.infer<typeof CelestialBodySchema>;

export const ScientificInstrumentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  missionId: z.string().min(1),
  type: z.enum([
    'imaging_spectrometer',
    'radar_sounder',
    'sar_radar',
    'neutron_spectrometer',
    'thermal_radiometer',
    'laser_altimeter',
    'high_res_camera',
    'magnetometer',
    'plasma_analyser',
    'mass_spectrometer',
    'radio_science',
  ]),
  spectralOrFrequencyBand: z.string().min(1),
  typicalSpatialResolutionM: QuantifiedValueSchema,
  targetBodyIds: z.array(z.string().min(1)).min(1),
  pdsContextUrn: z.string().min(1).optional(),
  provenance: SourceProvenanceSchema,
});
export type ScientificInstrument = z.infer<typeof ScientificInstrumentSchema>;

export const SpaceMissionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  agency: z.string().min(1),
  targetBodyIds: z.array(z.string().min(1)).min(1),
  status: z.enum(['active', 'completed', 'en_route', 'planned']),
  launchYear: z.number().int(),
  endYear: z.number().int().nullable(),
  missionType: z.enum(['orbiter', 'lander', 'rover', 'flyby', 'sample_return', 'telescope']),
  summary: z.string().min(1),
  instrumentIds: z.array(z.string().min(1)),
  provenance: SourceProvenanceSchema,
});
export type SpaceMission = z.infer<typeof SpaceMissionSchema>;

export const ObservationFootprintSchema = z.object({
  id: z.string().min(1),
  targetBodyId: z.string().min(1),
  regionName: z.string().min(1),
  latMinDeg: z.number().min(-90).max(90),
  latMaxDeg: z.number().min(-90).max(90),
  lonMinDeg: z.number().min(-180).max(360),
  lonMaxDeg: z.number().min(-180).max(360),
  spatialResolutionM: z.number().positive().optional(),
  coverageFractionPct: z.number().min(0).max(100).optional(),
  geometryVerification: z
    .enum(['verified_calibrated_footprint', 'approximate_viewing_region', 'nominal_site_region'])
    .default('verified_calibrated_footprint'),
});
export type ObservationFootprint = z.infer<typeof ObservationFootprintSchema>;

export const ScientificMeasurementSchema = z.object({
  id: z.string().min(1),
  quantity: z.string().min(1),
  value: QuantifiedValueSchema,
  observationDateUtc: z.string().min(1),
  referenceFrame: z.string().min(1),
  spatialCoverage: z.string().min(1),
  temporalCoverage: z.string().min(1),
  instrumentId: z.string().min(1),
  missionId: z.string().min(1),
  processingLevel: z.string().min(1),
  datasetId: z.string().min(1),
  datasetVersion: z.string().min(1),
  classification: ScientificClassificationSchema,
  provenance: SourceProvenanceSchema,
});
export type ScientificMeasurement = z.infer<typeof ScientificMeasurementSchema>;

export const ScientificDatasetSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  providerId: z.string().min(1),
  targetBodyIds: z.array(z.string().min(1)).min(1),
  missionIds: z.array(z.string().min(1)),
  instrumentIds: z.array(z.string().min(1)),
  observableQuantities: z.array(z.string().min(1)).min(1),
  modality: z.string().min(1),
  processingLevel: z.enum([
    'raw',
    'partially_processed',
    'calibrated',
    'derived',
    'collection_compilation',
    'unknown',
  ]),
  spatialResolutionM: QuantifiedValueSchema,
  temporalStartUtc: z.string().min(1).nullable(),
  temporalStopUtc: z.string().nullable(),
  spatialCoverageDescription: z.string().min(1),
  footprints: z.array(ObservationFootprintSchema),
  datasetVersion: z.string().min(1).nullable(),
  classification: ScientificClassificationSchema,
  quality: DataQualityAssessmentSchema,
  provenance: SourceProvenanceSchema,
});
export type ScientificDataset = z.infer<typeof ScientificDatasetSchema>;

export const ScientificObservationSchema = z.object({
  id: z.string().min(1),
  datasetId: z.string().min(1),
  targetBodyId: z.string().min(1),
  instrumentId: z.string().min(1),
  missionId: z.string().min(1),
  observationTimestampUtc: z.string().min(1),
  footprint: ObservationFootprintSchema,
  measurements: z.array(ScientificMeasurementSchema),
  classification: ScientificClassificationSchema,
  provenance: SourceProvenanceSchema,
});
export type ScientificObservation = z.infer<typeof ScientificObservationSchema>;

export const Vector3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
export type Vector3 = z.infer<typeof Vector3Schema>;

export const EphemerisSchema = z.object({
  bodyId: z.string().min(1),
  epochUtc: z.string().min(1),
  julianDate: z.number().finite(),
  referenceFrame: z.string().min(1),
  timeSystem: z.string().min(1),
  heliocentricEquatorialAu: Vector3Schema,
  heliocentricEclipticAu: Vector3Schema,
  geocentricGeometricAu: Vector3Schema,
  geocentricApparentEquatorial: z.object({
    raHours: z.number().finite(),
    decDeg: z.number().finite(),
    distanceAu: z.number().nonnegative(),
  }),
  earthToTargetDistanceAu: z.number().nonnegative(),
  earthToTargetDistanceKm: z.number().nonnegative(),
  heliocentricDistanceAu: z.number().nonnegative(),
  oneWayLightTimeSec: z.number().nonnegative(),
  twoWayLightTimeSec: z.number().nonnegative(),
  phaseAngleDeg: z.number().min(0).max(180).nullable(),
  illuminatedFraction: z.number().min(0).max(1).nullable(),
  elongationDeg: z.number().min(0).max(180).nullable(),
  visualMagnitude: z.number().finite().nullable(),
  observerHorizon: z
    .object({
      latitudeDeg: z.number().min(-90).max(90),
      longitudeDeg: z.number().min(-180).max(180),
      altitudeDeg: z.number().finite(),
      azimuthDeg: z.number().finite(),
      isAboveHorizon: z.boolean(),
      nextRiseUtc: z.string().nullable(),
      nextTransitUtc: z.string().nullable(),
      nextSetUtc: z.string().nullable(),
    })
    .nullable(),
  classification: z.literal('calculated'),
  modelName: z.string().min(1),
  limitations: z.array(z.string().min(1)),
});
export type Ephemeris = z.infer<typeof EphemerisSchema>;

export const EnvironmentalConditionSchema = z.object({
  id: z.string().min(1),
  bodyId: z.string().min(1),
  parameter: z.string().min(1),
  value: QuantifiedValueSchema,
  humanRiskRelevance: z.string().min(1),
  classification: ScientificClassificationSchema,
});
export type EnvironmentalCondition = z.infer<typeof EnvironmentalConditionSchema>;

export const EvidenceRequirementSchema = z.object({
  id: z.string().min(1),
  targetBodyId: z.string().min(1),
  region: z.string().min(1),
  observableQuantity: z.string().min(1),
  requiredSpatialResolutionM: z.number().positive(),
  requiredTemporalSpanDays: z.number().nonnegative(),
  spectralOrModalityRequirements: z.array(z.string().min(1)).min(1),
  maxAcceptableUncertaintyDescription: z.string().min(1),
  observationGeometryRequirement: z.string().min(1),
  criticality: z.enum(['critical', 'high', 'medium']),
});
export type EvidenceRequirement = z.infer<typeof EvidenceRequirementSchema>;

export const ScientificHypothesisSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  status: z.enum(['supported', 'contested', 'untested', 'insufficient_data']),
  supportingDatasetIds: z.array(z.string()),
  conflictingNotes: z.string().optional(),
});
export type ScientificHypothesis = z.infer<typeof ScientificHypothesisSchema>;

export const ScientificQuestionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  question: z.string().min(1),
  targetBodyId: z.string().min(1),
  region: z.string().min(1),
  discipline: z.string().min(1),
  explorationObjective: z.string().min(1),
  isExample: z.boolean().default(false),
  requirements: z.array(EvidenceRequirementSchema).min(1),
  hypotheses: z.array(ScientificHypothesisSchema),
  archiveSearchCompleteness: z.enum(['comprehensive_indexed', 'partial_indexed', 'unsearched']),
});
export type ScientificQuestion = z.infer<typeof ScientificQuestionSchema>;

export const EvidenceRecordSchema = z.object({
  requirementId: z.string().min(1),
  status: z.enum(['satisfied', 'partially_satisfied', 'contradictory', 'unsatisfied', 'unknown']),
  matchingDatasetIds: z.array(z.string()),
  bestAchievedResolutionM: QuantifiedValueSchema,
  resolutionSufficient: z.boolean(),
  temporalCoverageSufficient: z.boolean(),
  modalitySufficient: z.boolean(),
  rationale: z.string().min(1),
  classification: ScientificClassificationSchema,
});
export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;

export const EvidenceGapSchema = z.object({
  id: z.string().min(1),
  requirementId: z.string().min(1),
  targetBodyId: z.string().min(1),
  region: z.string().min(1),
  gapType: z.enum([
    'missing_observation',
    'insufficient_resolution',
    'missing_modality',
    'missing_temporal_baseline',
    'conflicting_evidence',
    'incomplete_archive_search',
  ]),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  description: z.string().min(1),
  uncertaintyImpact: z.string().min(1),
  canArchivalSearchHelp: z.boolean(),
});
export type EvidenceGap = z.infer<typeof EvidenceGapSchema>;

export const ObservationOpportunitySchema = z.object({
  id: z.string().min(1),
  targetBodyId: z.string().min(1),
  region: z.string().min(1),
  recommendedAction: z.string().min(1),
  recommendedModality: z.string().min(1),
  candidateInstruments: z.array(z.string().min(1)),
  windowStartUtc: z.string().nullable(),
  windowEndUtc: z.string().nullable(),
  geometryBasis: z.enum([
    'theoretical_opposition_or_elongation',
    'in_situ_orbital_access_required',
    'continuous_remote_sensing',
  ]),
  operationalSchedulingDisclaimer: z.string().min(1),
  feasibilityPassed: z.boolean(),
  feasibilityNotes: z.array(z.string()),
  criteriaScores: z.object({
    uncertaintyReductionPotential: z.number().min(0).max(1),
    geometricFeasibility: z.number().min(0).max(1),
    instrumentSuitability: z.number().min(0).max(1),
    explorationRelevance: z.number().min(0).max(1),
  }),
  compositePriorityIndex: z.number().min(0).max(1),
  scoringClassification: z.literal('modelled'),
  assumptions: z.array(z.string().min(1)).min(1),
  limitations: z.array(z.string().min(1)).min(1),
  supportingDatasetIds: z.array(z.string()),
  missingEvidenceIds: z.array(z.string()),
  explorationRelevanceSummary: z.string().min(1),
});
export type ObservationOpportunity = z.infer<typeof ObservationOpportunitySchema>;

export const MissionConstraintSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    'astrodynamics',
    'radiation',
    'thermal',
    'life_support',
    'surface_operations',
    'communications',
    'planetary_protection',
    'isru',
  ]),
  description: z.string().min(1),
  severity: z.enum(['critical', 'major', 'moderate']),
  affectedBodyId: z.string().min(1),
});
export type MissionConstraint = z.infer<typeof MissionConstraintSchema>;

export const TechnologyGapSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  trlEstimate: z.number().int().min(1).max(9),
  targetBodyId: z.string().min(1),
  limitingScienceUncertainty: z.string().min(1),
  requiredBreakthrough: z.string().min(1),
  provenance: SourceProvenanceSchema,
});
export type TechnologyGap = z.infer<typeof TechnologyGapSchema>;

export const LegacyMissionScenarioSchema = z.object({
  id: z.string().min(1),
  departureBodyId: z.string().min(1),
  destinationBodyId: z.string().min(1),
  departureEpochUtc: z.string().min(1),
  arrivalEpochUtc: z.string().min(1),
  missionType: z.enum(['flyby', 'orbiter', 'crewed_surface', 'robotic_lander']),
  crewSize: z.number().int().nonnegative(),
  ispSeconds: z.number().positive(),
  dryMassKg: z.number().positive(),
  stayDays: z.number().nonnegative(),
  includeReturn: z.boolean(),
  modelName: z.string().min(1),
  referenceFrame: z.string().min(1),
  timeSystem: z.string().min(1),
  validityRange: z.string().min(1),
  assumptions: z.array(z.string().min(1)).min(1),
  omittedPhysics: z.array(z.string().min(1)).min(1),
  disclaimer: z.string().min(1),
});
export type LegacyMissionScenario = z.infer<typeof LegacyMissionScenarioSchema>;

export const ResearchResultSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  engineVersion: z.string().min(1),
  generatedAtUtc: z.string().min(1),
  calculationEpochUtc: z.string().min(1),
  selectedBodyIds: z.array(z.string().min(1)),
  researchQuestion: z.string().min(1),
  referenceFrames: z.array(z.string().min(1)),
  datasets: z.array(
    z.object({
      id: z.string().min(1),
      version: z.string().min(1).nullable(),
      sourceUrl: z.string().url(),
    }),
  ),
  parameters: z.record(z.string(), z.unknown()),
  assumptions: z.array(z.string()),
  limitations: z.array(z.string()),
  results: z.record(z.string(), z.unknown()),
  deterministicInputHash: z.string().min(1),
});
export type ResearchResult = z.infer<typeof ResearchResultSchema>;

export const ProviderCapabilitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum([
    'planetary_archive',
    'astronomy_ephemeris',
    'earth_observation',
    'space_weather',
    'solar_observatory',
    'planetary_mapping',
    'telescope_archive',
    'human_exploration',
    'mars_mission_imagery',
  ]),
  baseUrl: z.string().url(),
  supportedTargetTypes: z.array(z.string().min(1)),
  dataTypes: z.array(z.string().min(1)),
  authRequired: z.boolean(),
  rateLimitPolicy: z.string().min(1),
  licenseAndRedistribution: z.string().min(1),
  cachePolicy: z.object({
    ttlSeconds: z.number().nonnegative(),
    staleIfErrorSeconds: z.number().nonnegative(),
  }),
  responseFormat: z.string().min(1),
  browserEmbeddingAllowed: z.boolean(),
  workerProxyAllowed: z.boolean(),
  verificationStatus: z.enum([
    'contract_verified',
    'build_time_reference_only',
    'probed_unreachable',
    'catalog_metadata_only',
  ]),
  verificationNotes: z.string().min(1),
});
export type ProviderCapability = z.infer<typeof ProviderCapabilitySchema>;

export const LatitudeConventionSchema = z.enum([
  'planetocentric',
  'planetographic',
  'heliographic_stonyhurst',
]);
export type LatitudeConvention = z.infer<typeof LatitudeConventionSchema>;

export const LongitudeConventionSchema = z.enum(['east_180', 'east_360', 'west_360']);
export type LongitudeConvention = z.infer<typeof LongitudeConventionSchema>;

export const PlanetaryReferenceFrameSchema = z.object({
  id: z.string().min(1),
  bodyId: z.string().min(1),
  crsCode: z.string().min(1),
  bodyFixedFrame: z.string().min(1),
  latitudeConvention: LatitudeConventionSchema,
  longitudeConvention: LongitudeConventionSchema,
  equatorialRadiusKm: z.number().positive(),
  polarRadiusKm: z.number().positive(),
  flattening: z.number().min(0).max(0.2),
  primeMeridianDescription: z.string().min(1),
  authority: z.string().min(1),
});
export type PlanetaryReferenceFrame = z.infer<typeof PlanetaryReferenceFrameSchema>;

export const TileMatrixLevelSchema = z.object({
  zoom: z.number().int().min(0).max(16),
  scaleDenominator: z.number().positive(),
  resolutionDegPerPx: z.number().positive(),
  matrixWidth: z.number().int().positive(),
  matrixHeight: z.number().int().positive(),
  tileWidthPx: z.number().int().positive(),
  tileHeightPx: z.number().int().positive(),
});
export type TileMatrixLevel = z.infer<typeof TileMatrixLevelSchema>;

export const TileMatrixDefinitionSchema = z.object({
  id: z.string().min(1),
  matrixSetId: z.string().min(1),
  crs: z.string().min(1),
  topLeftLonDeg: z.number().finite(),
  topLeftLatDeg: z.number().finite(),
  levels: z.array(TileMatrixLevelSchema).min(1),
});
export type TileMatrixDefinition = z.infer<typeof TileMatrixDefinitionSchema>;

export const LayerTimeDimensionSchema = z.object({
  isTimeVarying: z.boolean(),
  startUtc: z.string().nullable(),
  endUtc: z.string().nullable(),
  cadenceLabel: z.string().min(1),
  defaultDateStr: z.string().nullable(),
});
export type LayerTimeDimension = z.infer<typeof LayerTimeDimensionSchema>;

export const FreshnessPolicySchema = z.object({
  updateCadenceSeconds: z.number().nonnegative().nullable(),
  nearRealTimeMaxAgeSeconds: z.number().nonnegative().nullable(),
  cacheTtlSeconds: z.number().nonnegative(),
  staleAfterSeconds: z.number().nonnegative().nullable(),
  isNearRealTimeEligible: z.boolean(),
});
export type FreshnessPolicy = z.infer<typeof FreshnessPolicySchema>;

export const LayerCapabilitySchema = z.object({
  sourceFormat: z.enum(['wmts', 'wms', 'static_webp', 'observation_feed']),
  supports3DGlobeOverlay: z.boolean(),
  supports2DOpenLayersMap: z.boolean(),
  supportsOpacityControl: z.boolean(),
  supportsMissingTileFallback: z.boolean(),
  browserDirectAllowed: z.boolean(),
  corsSupported: z.boolean(),
});
export type LayerCapability = z.infer<typeof LayerCapabilitySchema>;

export const PlanetaryLayerSchema = z.object({
  id: z.string().min(1),
  targetBodyId: z.string().min(1),
  title: z.string().min(1),
  providerId: z.string().min(1),
  scientificProductId: z.string().min(1),
  category: z.enum([
    'reference_mosaic',
    'natural_colour_imagery',
    'elevation_topography',
    'radar_surface',
    'thermal_radiometry',
    'atmospheric_clouds',
    'solar_euv_corona',
    'solar_magnetogram',
    'cryosphere_ice',
  ]),
  classification: ScientificClassificationSchema,
  deliveryStatus: DeliveryFreshnessStatusSchema,
  referenceFrameId: z.string().min(1),
  crs: z.string().min(1),
  geographicBounds: z.object({
    latMinDeg: z.number().min(-90).max(90),
    latMaxDeg: z.number().min(-90).max(90),
    lonMinDeg: z.number().min(-180).max(360),
    lonMaxDeg: z.number().min(-180).max(360),
  }),
  spatialResolutionDescription: z.string().min(1),
  spatialResolutionM: z.number().positive().nullable(),
  tileMatrixDefinitionId: z.string().nullable(),
  urlTemplate: z.string().min(1),
  wmsParams: z
    .object({
      layers: z.string().min(1),
      version: z.string().min(1),
      srsParam: z.enum(['CRS', 'SRS']),
      crsValue: z.string().min(1),
      format: z.string().min(1),
      styles: z.string(),
    })
    .optional(),
  globe3dGlobalWmsUrlTemplate: z.string().optional(),
  imageMimeType: z.string().min(1),
  minZoom: z.number().int().min(0),
  maxZoom: z.number().int().min(0),
  timeDimension: LayerTimeDimensionSchema,
  processingLevel: z.enum(['raw', 'calibrated', 'derived', 'reference_compilation']),
  freshnessPolicy: FreshnessPolicySchema,
  legendSummary: z.string().min(1),
  accessRestrictions: z.string().min(1),
  limitations: z.array(z.string().min(1)).min(1),
  provenance: SourceProvenanceSchema,
  capabilities: LayerCapabilitySchema,
});
export type PlanetaryLayer = z.infer<typeof PlanetaryLayerSchema>;

export const ObservationProductSchema = z.object({
  id: z.string().min(1),
  providerId: z.string().min(1),
  targetBodyId: z.string().min(1),
  title: z.string().min(1),
  missionName: z.string().min(1),
  instrumentName: z.string().min(1),
  spectralBandOrFilter: z.string().min(1),
  wavelengthNmOrRange: z.string().nullable(),
  observationTimestampUtc: z.string().nullable(),
  publicationTimestampUtc: z.string().nullable(),
  retrievalTimestampUtc: z.string().min(1),
  freshnessExpiresAtUtc: z.string().nullable(),
  processingLevel: z.enum([
    'raw',
    'partially_processed',
    'calibrated',
    'derived',
    'collection_compilation',
    'unknown',
  ]),
  classification: ScientificClassificationSchema,
  deliveryStatus: DeliveryFreshnessStatusSchema,
  colorInterpretation: z.enum([
    'natural_human_visible',
    'enhanced_colour',
    'narrowband_uv_euv',
    'infrared_false_colour',
    'radar_backscatter',
    'magnetogram_scalar',
    'monochrome_greyscale',
  ]),
  colorDisclosure: z.string().min(1),
  geometryType: z.enum([
    'global_mosaic',
    'regional_footprint',
    'disk_hemisphere_image',
    'in_situ_surface_frame',
    'non_georeferenced_preview',
  ]),
  spatialResolutionM: z.number().positive().nullable(),
  footprint: ObservationFootprintSchema.nullable(),
  previewImageUrl: z.string().url().nullable(),
  thumbnailImageUrl: z.string().url().nullable(),
  fullSourceUrl: z.string().url(),
  corsSupportedOnImage: z.boolean(),
  isCalibratedQuantitative: z.boolean(),
  limitations: z.array(z.string().min(1)).min(1),
  provenance: SourceProvenanceSchema,
});
export type ObservationProduct = z.infer<typeof ObservationProductSchema>;

export const TemporalContextSchema = z.object({
  simulationEpochUtc: z.string().min(1),
  observationTimestampUtc: z.string().nullable(),
  publicationTimestampUtc: z.string().nullable(),
  retrievalTimestampUtc: z.string().min(1),
  freshnessExpiresAtUtc: z.string().nullable(),
  deliveryStatus: DeliveryFreshnessStatusSchema,
  epochDivergenceDays: z.number().nonnegative().nullable(),
  divergenceWarning: z.string().nullable(),
});
export type TemporalContext = z.infer<typeof TemporalContextSchema>;
