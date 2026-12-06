import type { ScientificDataset, ScientificQuestion } from '@terrabeyond/domain';

export type CellGapStatus =
  | 'well_covered_multi_modal'
  | 'resolution_or_modality_gap'
  | 'conflicting_evidence'
  | 'unsearched_archive_uncertainty'
  | 'confirmed_coverage_limitation';

export interface KnowledgeGapCell {
  id: string;
  latMinDeg: number;
  latMaxDeg: number;
  lonMinDeg: number;
  lonMaxDeg: number;
  status: CellGapStatus;
  coveringDatasetIds: string[];
  bestSpatialResolutionM: number | null;
  modalities: string[];
  summary: string;
}

export interface KnowledgeGapMapResult {
  bodyId: string;
  archiveSearchCompleteness: ScientificQuestion['archiveSearchCompleteness'];
  cells: KnowledgeGapCell[];
  legendCounts: Record<CellGapStatus, number>;
  limitationDisclosure: string;
}

function overlapsFootprint(
  cell: { latMin: number; latMax: number; lonMin: number; lonMax: number },
  fp: { latMinDeg: number; latMaxDeg: number; lonMinDeg: number; lonMaxDeg: number },
): boolean {
  const latOverlap = cell.latMin < fp.latMaxDeg && cell.latMax > fp.latMinDeg;
  // Normalize 0..360 vs -180..180 longitudes cleanly
  const fpLonMin = fp.lonMinDeg > 180 ? fp.lonMinDeg - 360 : fp.lonMinDeg;
  const fpLonMax = fp.lonMaxDeg > 180 ? fp.lonMaxDeg - 360 : fp.lonMaxDeg;
  const lonOverlap =
    fpLonMin <= fpLonMax
      ? cell.lonMin < fpLonMax && cell.lonMax > fpLonMin
      : cell.lonMax > fpLonMin || cell.lonMin < fpLonMax;
  return latOverlap && lonOverlap;
}

/**
 * Generates an interpretable 30x45 degree planetary Knowledge-Gap Grid
 * avoiding arbitrary global completeness scores and distinguishing
 * confirmed coverage limits from incomplete archive searches.
 */
export function computeKnowledgeGapGrid(
  bodyId: string,
  datasets: readonly ScientificDataset[],
  questions: readonly ScientificQuestion[],
  archiveSearchCompleteness: ScientificQuestion['archiveSearchCompleteness'] = 'partial_indexed',
): KnowledgeGapMapResult {
  const bodyDatasets = datasets.filter((d) => d.targetBodyIds.includes(bodyId));
  const bodyQuestions = questions.filter((q) => q.targetBodyId === bodyId);
  const hasContestedHypothesis = bodyQuestions.some((q) =>
    q.hypotheses.some((h) => h.status === 'contested'),
  );
  const minRequiredRes = bodyQuestions
    .flatMap((q) => q.requirements)
    .reduce((acc, r) => Math.min(acc, r.requiredSpatialResolutionM), Infinity);

  const latStep = 30;
  const lonStep = 45;
  const cells: KnowledgeGapCell[] = [];
  const legendCounts: Record<CellGapStatus, number> = {
    well_covered_multi_modal: 0,
    resolution_or_modality_gap: 0,
    conflicting_evidence: 0,
    unsearched_archive_uncertainty: 0,
    confirmed_coverage_limitation: 0,
  };

  for (let lat = -90; lat < 90; lat += latStep) {
    for (let lon = -180; lon < 180; lon += lonStep) {
      const box = { latMin: lat, latMax: lat + latStep, lonMin: lon, lonMax: lon + lonStep };
      const covering = bodyDatasets.filter((ds) =>
        ds.footprints.some((fp) => overlapsFootprint(box, fp)),
      );
      const modalities = Array.from(new Set(covering.map((c) => c.modality)));
      const resolutions = covering
        .map((c) =>
          c.spatialResolutionM.status === 'available' ? c.spatialResolutionM.value : null,
        )
        .filter((v): v is number => v !== null);
      const bestRes = resolutions.length > 0 ? Math.min(...resolutions) : null;

      let status: CellGapStatus;
      let summary: string;

      if (covering.length === 0) {
        if (archiveSearchCompleteness === 'comprehensive_indexed') {
          status = 'confirmed_coverage_limitation';
          summary = 'No indexed PDS/archive coverage meets target requirements in this cell.';
        } else {
          status = 'unsearched_archive_uncertainty';
          summary =
            'No matching dataset in current query; archive search is partial so un-indexed observations may exist.';
        }
      } else if (
        hasContestedHypothesis &&
        (bodyId === 'mars' || bodyId === 'moon') &&
        Math.abs(lat) >= 30
      ) {
        status = 'conflicting_evidence';
        summary = `Multiple modalities (${modalities.join(', ')}) exist, but depth/interpretation conflict remains unresolved.`;
      } else if (
        modalities.length >= 2 &&
        bestRes !== null &&
        bestRes <= Math.max(500, minRequiredRes)
      ) {
        status = 'well_covered_multi_modal';
        summary = `Multi-modal coverage (${modalities.join(', ')}) at best resolution ${bestRes} m.`;
      } else {
        status = 'resolution_or_modality_gap';
        summary = `Covered by ${covering.length} dataset(s) (${modalities.join(', ')}), leaving spatial resolution or complementary modality gap.`;
      }

      legendCounts[status] += 1;
      cells.push({
        id: `${bodyId}:${lat}:${lon}`,
        latMinDeg: lat,
        latMaxDeg: lat + latStep,
        lonMinDeg: lon,
        lonMaxDeg: lon + lonStep,
        status,
        coveringDatasetIds: covering.map((c) => c.id),
        bestSpatialResolutionM: bestRes,
        modalities,
        summary,
      });
    }
  }

  return {
    bodyId,
    archiveSearchCompleteness,
    cells,
    legendCounts,
    limitationDisclosure:
      'Cell statuses reflect curated PDS/CMR archive metadata and do NOT assert global completeness across un-indexed international or raw telemetry archives.',
  };
}
