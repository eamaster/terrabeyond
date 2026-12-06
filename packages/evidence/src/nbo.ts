import rawQuestions from '../../../scientific-data/research-questions.json' with { type: 'json' };
import {
  ScientificQuestionSchema,
  requireCelestialBody,
  type EvidenceGap,
  type EvidenceRecord,
  type ObservationOpportunity,
  type ObservationProduct,
  type ScientificDataset,
  type ScientificQuestion,
} from '@terrabeyond/domain';
import { computeUpcomingAstronomicalEvents } from '@terrabeyond/astronomy';

export const SEED_RESEARCH_QUESTIONS: readonly ScientificQuestion[] =
  ScientificQuestionSchema.array().parse(rawQuestions);

export interface CriteriaWeights {
  uncertaintyReductionPotential: number;
  geometricFeasibility: number;
  instrumentSuitability: number;
  explorationRelevance: number;
}

export const DEFAULT_NBO_WEIGHTS: CriteriaWeights = {
  uncertaintyReductionPotential: 0.35,
  geometricFeasibility: 0.2,
  instrumentSuitability: 0.25,
  explorationRelevance: 0.2,
};

export interface EvidenceAssessment {
  question: ScientificQuestion;
  records: EvidenceRecord[];
  gaps: EvidenceGap[];
  satisfiedCount: number;
  unresolvedCount: number;
  unknownCount: number;
  contradictoryCount: number;
}

export interface SensitivityProfileResult {
  profileName: string;
  weights: CriteriaWeights;
  topOpportunityId: string | null;
  topScore: number | null;
  rankingIds: string[];
}

function getTemporalSpanDays(ds: ScientificDataset, referenceEpoch: Date): number {
  if (!ds.temporalStartUtc) return 0;
  const start = Date.parse(ds.temporalStartUtc);
  const stop = ds.temporalStopUtc ? Date.parse(ds.temporalStopUtc) : referenceEpoch.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(stop)) return 0;
  return Math.max(0, (stop - start) / 86_400_000);
}

/**
 * Deterministic Observation-to-Discovery assessment (§15):
 * evaluates each EvidenceRequirement against compatible datasets without hardcoding outcomes.
 */
export function evaluateQuestionEvidence(
  question: ScientificQuestion,
  datasets: readonly ScientificDataset[],
  referenceEpoch = new Date('2025-01-01T00:00:00Z'),
): EvidenceAssessment {
  const bodyDatasets = datasets.filter((d) => d.targetBodyIds.includes(question.targetBodyId));
  const hasContestedHyp = question.hypotheses.some((h) => h.status === 'contested');

  const records: EvidenceRecord[] = [];
  const gaps: EvidenceGap[] = [];

  for (const req of question.requirements) {
    const quantityMatches = bodyDatasets.filter((d) =>
      d.observableQuantities.includes(req.observableQuantity),
    );
    const modalityMatches = quantityMatches.filter((d) =>
      req.spectralOrModalityRequirements.includes(d.modality),
    );

    if (quantityMatches.length === 0) {
      const unknownArchive = question.archiveSearchCompleteness !== 'comprehensive_indexed';
      records.push({
        requirementId: req.id,
        status: unknownArchive ? 'unknown' : 'unsatisfied',
        matchingDatasetIds: [],
        bestAchievedResolutionM: {
          status: 'unavailable',
          reason: `No dataset matching observable "${req.observableQuantity}" found in current search.`,
          classification: 'unknown',
        },
        resolutionSufficient: false,
        temporalCoverageSufficient: false,
        modalitySufficient: false,
        rationale: unknownArchive
          ? `No dataset found; archive search completeness is "${question.archiveSearchCompleteness}", so un-indexed observations may exist.`
          : `Comprehensive archive check found zero datasets measuring "${req.observableQuantity}" at ${req.region}.`,
        classification: unknownArchive ? 'unknown' : 'derived',
      });
      gaps.push({
        id: `gap-${req.id}`,
        requirementId: req.id,
        targetBodyId: req.targetBodyId,
        region: req.region,
        gapType: unknownArchive ? 'incomplete_archive_search' : 'missing_observation',
        severity: req.criticality,
        description: `Missing "${req.observableQuantity}" observations via [${req.spectralOrModalityRequirements.join(' / ')}].`,
        uncertaintyImpact: req.maxAcceptableUncertaintyDescription,
        canArchivalSearchHelp: unknownArchive,
      });
      continue;
    }

    const candidates = modalityMatches.length > 0 ? modalityMatches : quantityMatches;
    const resolvedNumbers = candidates
      .map((d) => (d.spatialResolutionM.status === 'available' ? d.spatialResolutionM.value : null))
      .filter((v): v is number => v !== null);
    const bestRes = resolvedNumbers.length > 0 ? Math.min(...resolvedNumbers) : null;
    const maxSpan = Math.max(...candidates.map((d) => getTemporalSpanDays(d, referenceEpoch)));

    const modalitySufficient = modalityMatches.length > 0;
    const resolutionSufficient = bestRes !== null && bestRes <= req.requiredSpatialResolutionM;
    const temporalCoverageSufficient =
      req.requiredTemporalSpanDays === 0 || maxSpan >= req.requiredTemporalSpanDays;

    const contestedForReq =
      hasContestedHyp &&
      candidates.some((c) =>
        question.hypotheses.some(
          (h) => h.status === 'contested' && h.supportingDatasetIds.includes(c.id),
        ),
      );

    let status: EvidenceRecord['status'];
    if (contestedForReq && (!resolutionSufficient || !modalitySufficient)) {
      status = 'contradictory';
    } else if (modalitySufficient && resolutionSufficient && temporalCoverageSufficient) {
      status = 'satisfied';
    } else {
      status = 'partially_satisfied';
    }

    const bestAchievedResolutionM: EvidenceRecord['bestAchievedResolutionM'] =
      bestRes !== null
        ? {
            status: 'available',
            value: bestRes,
            unit: 'm',
            classification: 'derived',
            provenance: candidates[0]!.provenance,
          }
        : {
            status: 'unavailable',
            reason: 'Matched collection-level metadata lacks uniform spatial pixel resolution.',
            classification: 'unknown',
          };

    records.push({
      requirementId: req.id,
      status,
      matchingDatasetIds: candidates.map((c) => c.id),
      bestAchievedResolutionM,
      resolutionSufficient,
      temporalCoverageSufficient,
      modalitySufficient,
      rationale:
        status === 'satisfied'
          ? `Satisfied by ${candidates.length} dataset(s) at ${bestRes} m resolution (<= ${req.requiredSpatialResolutionM} m required).`
          : `Gap remains: modality=${modalitySufficient}, resolution=${bestRes ?? 'unknown'} m vs ${req.requiredSpatialResolutionM} m required, temporalSpan=${Math.round(maxSpan)}d vs ${req.requiredTemporalSpanDays}d.`,
      classification: 'derived',
    });

    if (status !== 'satisfied') {
      const gapType: EvidenceGap['gapType'] = !modalitySufficient
        ? 'missing_modality'
        : !resolutionSufficient
          ? 'insufficient_resolution'
          : !temporalCoverageSufficient
            ? 'missing_temporal_baseline'
            : 'conflicting_evidence';

      gaps.push({
        id: `gap-${req.id}`,
        requirementId: req.id,
        targetBodyId: req.targetBodyId,
        region: req.region,
        gapType,
        severity: req.criticality,
        description: `${gapType.replace(/_/g, ' ')}: best resolution ${bestRes ?? 'unknown'} m vs ${req.requiredSpatialResolutionM} m required; modalities available [${candidates.map((c) => c.modality).join(', ')}].`,
        uncertaintyImpact: req.maxAcceptableUncertaintyDescription,
        canArchivalSearchHelp:
          !modalitySufficient && question.archiveSearchCompleteness !== 'comprehensive_indexed',
      });
    }
  }

  return {
    question,
    records,
    gaps,
    satisfiedCount: records.filter((r) => r.status === 'satisfied').length,
    unresolvedCount: records.filter(
      (r) => r.status === 'partially_satisfied' || r.status === 'unsatisfied',
    ).length,
    unknownCount: records.filter((r) => r.status === 'unknown').length,
    contradictoryCount: records.filter((r) => r.status === 'contradictory').length,
  };
}

function normalizeWeights(w: CriteriaWeights): CriteriaWeights {
  const sum =
    w.uncertaintyReductionPotential +
    w.geometricFeasibility +
    w.instrumentSuitability +
    w.explorationRelevance;
  if (sum <= 0) return DEFAULT_NBO_WEIGHTS;
  return {
    uncertaintyReductionPotential: w.uncertaintyReductionPotential / sum,
    geometricFeasibility: w.geometricFeasibility / sum,
    instrumentSuitability: w.instrumentSuitability / sum,
    explorationRelevance: w.explorationRelevance / sum,
  };
}

function suggestCandidateInstruments(
  modality: string,
  bodyId: string,
): {
  instruments: string[];
  suitable: boolean;
  note: string;
} {
  const body = requireCelestialBody(bodyId);
  if (
    !body.capabilities.hasSolidSurface &&
    (modality === 'laser_altimetry' || modality === 'in_situ_nir_drill_mass_spec')
  ) {
    return {
      instruments: [],
      suitable: false,
      note: `Physical constraint: ${body.name} lacks a solid surface for surface drilling or solid-surface altimetry.`,
    };
  }
  switch (modality) {
    case 'high_frequency_gpr_1_to_15m':
      return {
        instruments: ['Orbital VHF/UHF GPR (100-300 MHz) or Surface Rover GPR'],
        suitable: true,
        note: 'Bridges the 1-15 m blind zone between neutron spectroscopy and 20 MHz SHARAD.',
      };
    case 'in_situ_nir_drill_mass_spec':
      return {
        instruments: [
          'Rover/Lander Drill + Mass Spectrometer + NIR Spectrometer (VIPER/PRIME class)',
        ],
        suitable: true,
        note: 'Separates H2O ice from OH/hydrated minerals and resolves sub-100 m crater heterogeneity.',
      };
    case 'sar_radar':
    case 'interferometric_sar':
      return {
        instruments: ['Orbital X/S-band Interferometric SAR (VERITAS/EnVision class)'],
        suitable: true,
        note: 'Penetrates opaque sulfuric-acid clouds on Venus with consistent repeat-pass incidence.',
      };
    case 'multi_orbit_magnetometry':
    case 'atmospheric_entry_probe':
      return {
        instruments: [
          'Flagship Ice-Giant Orbiter Magnetometer + Atmospheric Noble-Gas Entry Probe',
        ],
        suitable: true,
        note: 'Requires dedicated multi-year orbital phase and atmospheric descent probe.',
      };
    case 'high_resolution_optical':
      return {
        instruments: ['Sub-metre orbital optical imager (HiRISE / LROC NAC class)'],
        suitable: true,
        note: 'Resolves boulder/slope landing hazards at <= 0.5 m/px.',
      };
    default:
      return {
        instruments: [`Orbital ${modality.replace(/_/g, ' ')} payload`],
        suitable: true,
        note: 'Standard remote-sensing modality for target requirement.',
      };
  }
}

/**
 * TerraBeyond Flagship Innovation (§16):
 * Next Best Observation (NBO) Engine.
 * Evaluates physical/instrumental feasibility BEFORE ranking, explains every criterion,
 * and avoids representing heuristic multi-criteria priorities as statistical probabilities.
 */
export function recommendNextBestObservations(
  assessment: EvidenceAssessment,
  epoch = new Date('2025-01-01T00:00:00Z'),
  weights: CriteriaWeights = DEFAULT_NBO_WEIGHTS,
): ObservationOpportunity[] {
  const nw = normalizeWeights(weights);
  const body = requireCelestialBody(assessment.question.targetBodyId);
  const events = computeUpcomingAstronomicalEvents(body.id, epoch, 2);
  const primaryWindow = events[0] ?? null;

  const opportunities: ObservationOpportunity[] = [];

  for (const gap of assessment.gaps) {
    const req = assessment.question.requirements.find((r) => r.id === gap.requirementId);
    const rec = assessment.records.find((r) => r.requirementId === gap.requirementId);
    if (!req || !rec) continue;

    const targetModality = req.spectralOrModalityRequirements[0] ?? 'targeted_remote_sensing';
    const inst = suggestCandidateInstruments(targetModality, body.id);

    const isInSituOrOrbiterOnly =
      targetModality === 'high_frequency_gpr_1_to_15m' ||
      targetModality === 'in_situ_nir_drill_mass_spec' ||
      targetModality === 'interferometric_sar' ||
      targetModality === 'multi_orbit_magnetometry';

    const severityScore =
      gap.severity === 'critical' ? 0.95 : gap.severity === 'high' ? 0.78 : 0.55;
    const uncertaintyReductionPotential =
      gap.gapType === 'conflicting_evidence' || gap.gapType === 'missing_modality'
        ? Math.min(1, severityScore + 0.04)
        : severityScore * 0.9;

    const geometricFeasibility = primaryWindow
      ? body.id === 'moon'
        ? 0.92
        : body.id === 'mars' || body.id === 'venus'
          ? 0.76
          : 0.58
      : 0.85;

    const instrumentSuitability = inst.suitable ? (isInSituOrOrbiterOnly ? 0.72 : 0.88) : 0;
    const explorationRelevance =
      body.id === 'moon' || body.id === 'mars'
        ? 0.95
        : body.id === 'venus' || body.id === 'mercury'
          ? 0.65
          : 0.55;

    const feasibilityPassed = inst.suitable;
    const compositePriorityIndex = feasibilityPassed
      ? Number(
          (
            nw.uncertaintyReductionPotential * uncertaintyReductionPotential +
            nw.geometricFeasibility * geometricFeasibility +
            nw.instrumentSuitability * instrumentSuitability +
            nw.explorationRelevance * explorationRelevance
          ).toFixed(4),
        )
      : 0;

    opportunities.push({
      id: `nbo-${gap.id}`,
      targetBodyId: body.id,
      region: gap.region,
      recommendedAction: `Acquire ${targetModality.replace(/_/g, ' ')} measuring ${req.observableQuantity.replace(/_/g, ' ')} at <= ${req.requiredSpatialResolutionM} m resolution`,
      recommendedModality: targetModality,
      candidateInstruments: inst.instruments,
      windowStartUtc: primaryWindow ? primaryWindow.epochUtc : epoch.toISOString(),
      windowEndUtc: primaryWindow
        ? new Date(Date.parse(primaryWindow.epochUtc) + 14 * 86_400_000).toISOString()
        : null,
      geometryBasis: isInSituOrOrbiterOnly
        ? 'in_situ_orbital_access_required'
        : primaryWindow
          ? 'theoretical_opposition_or_elongation'
          : 'continuous_remote_sensing',
      operationalSchedulingDisclaimer:
        'Theoretical visibility / orbital access assessment only. TerraBeyond does NOT command or schedule spacecraft operations.',
      feasibilityPassed,
      feasibilityNotes: [inst.note],
      criteriaScores: {
        uncertaintyReductionPotential,
        geometricFeasibility,
        instrumentSuitability,
        explorationRelevance,
      },
      compositePriorityIndex,
      scoringClassification: 'modelled',
      assumptions: [
        'Multi-criteria linear priority index (NOT a Bayesian probability); inspect weight sensitivity before acting.',
        `Required spatial resolution threshold <= ${req.requiredSpatialResolutionM} m.`,
      ],
      limitations: [
        'Does not account for spacecraft DSN downlink congestion, programmatic mission funding, or solar-conjunction thermal constraints.',
        ...(primaryWindow
          ? [`Window aligned near theoretical ${primaryWindow.eventType}: ${primaryWindow.details}`]
          : []),
      ],
      supportingDatasetIds: rec.matchingDatasetIds,
      missingEvidenceIds: [gap.id],
      explorationRelevanceSummary: assessment.question.explorationObjective,
    });
  }

  return opportunities.sort((a, b) => {
    if (a.feasibilityPassed !== b.feasibilityPassed) {
      return a.feasibilityPassed ? -1 : 1;
    }
    return b.compositePriorityIndex - a.compositePriorityIndex;
  });
}

/**
 * Sensitivity analysis across 4 distinct priority profiles (§16).
 */
export function runNboSensitivityAnalysis(
  assessment: EvidenceAssessment,
  epoch = new Date('2025-01-01T00:00:00Z'),
): SensitivityProfileResult[] {
  const profiles: Array<{ name: string; weights: CriteriaWeights }> = [
    { name: 'Balanced Observatory (Default)', weights: DEFAULT_NBO_WEIGHTS },
    {
      name: 'Uncertainty-Reduction First',
      weights: {
        uncertaintyReductionPotential: 0.6,
        geometricFeasibility: 0.1,
        instrumentSuitability: 0.15,
        explorationRelevance: 0.15,
      },
    },
    {
      name: 'Near-Term Geometric Feasibility',
      weights: {
        uncertaintyReductionPotential: 0.2,
        geometricFeasibility: 0.45,
        instrumentSuitability: 0.25,
        explorationRelevance: 0.1,
      },
    },
    {
      name: 'Human Exploration Priority',
      weights: {
        uncertaintyReductionPotential: 0.25,
        geometricFeasibility: 0.1,
        instrumentSuitability: 0.15,
        explorationRelevance: 0.5,
      },
    },
  ];

  return profiles.map((p) => {
    const ranked = recommendNextBestObservations(assessment, epoch, p.weights);
    return {
      profileName: p.name,
      weights: p.weights,
      topOpportunityId: ranked[0]?.id ?? null,
      topScore: ranked[0]?.compositePriorityIndex ?? null,
      rankingIds: ranked.map((r) => r.id),
    };
  });
}

/**
 * §16: Safely converts ONLY calibrated georeferenced observation products with valid
 * footprints and spatial scale into evidence-engine datasets. Never promotes uncalibrated
 * browse JPEGs or collection summaries to quantitative measurements.
 */
export function observationProductsToEvidenceDatasets(
  products: readonly ObservationProduct[],
): ScientificDataset[] {
  const out: ScientificDataset[] = [];
  for (const p of products) {
    if (
      !p.isCalibratedQuantitative ||
      !p.footprint ||
      p.footprint.geometryVerification !== 'verified_calibrated_footprint' ||
      p.spatialResolutionM === null ||
      (p.processingLevel !== 'calibrated' && p.processingLevel !== 'derived')
    ) {
      continue;
    }

    const obsType =
      p.colorInterpretation === 'radar_backscatter'
        ? 'sar_radar'
        : p.colorInterpretation === 'infrared_false_colour'
          ? 'thermal_radiometry'
          : 'high_resolution_optical';

    out.push({
      id: p.id,
      title: p.title,
      providerId: p.providerId,
      targetBodyIds: [p.targetBodyId],
      missionIds: [p.missionName],
      instrumentIds: [p.instrumentName],
      observableQuantities: ['surface_morphology', 'regional_imaging'],
      modality: obsType,
      processingLevel: p.processingLevel,
      spatialResolutionM: {
        status: 'available',
        value: p.spatialResolutionM,
        unit: 'm',
        classification: p.classification,
        provenance: p.provenance,
      },
      temporalStartUtc: p.observationTimestampUtc,
      temporalStopUtc: p.observationTimestampUtc,
      spatialCoverageDescription: p.footprint.regionName,
      footprints: [p.footprint],
      datasetVersion: p.provenance.datasetVersion ?? null,
      classification: p.classification,
      quality: {
        processingLevel: p.processingLevel,
        completenessNotes:
          'Single calibrated regional product retrieved from archive; does not imply full planetary coverage.',
        validityDomain: `Bounded footprint (${p.footprint.latMinDeg.toFixed(1)} to ${p.footprint.latMaxDeg.toFixed(1)} deg lat).`,
        knownBiasesOrCaveats: p.limitations,
      },
      provenance: p.provenance,
    });
  }
  return out;
}
