import React, { Suspense, useEffect, useMemo, useState } from 'react';
import rawOverlays from '../../../../../scientific-data/planetary-overlays.json' with { type: 'json' };
import { requireCelestialBody, type ScientificDataset } from '@terrabeyond/domain';
import { CURATED_DATASETS } from '@terrabeyond/providers';
import {
  DEFAULT_NBO_WEIGHTS,
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
  runNboSensitivityAnalysis,
  type CriteriaWeights,
} from '@terrabeyond/evidence';
import {
  computeKnowledgeGapGrid,
  computeBoundedGridChange,
  type ChangeDetectionSummary,
  type KnowledgeGapCell,
  type ObservationRasterMetadata,
} from '@terrabeyond/observation';
import { ClassificationBadge } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { simulationClock } from '../../state/simulationClock.js';
import { fetchScientificDatasets } from '../../services/apiClient.js';

const LazyOverlayMap = React.lazy(() => import('./PlanetaryOverlayMap.js'));

const EXAMPLE_CHANGE_CASES: Record<
  string,
  { label: string; epochA: ObservationRasterMetadata; epochB: ObservationRasterMetadata }
> = {
  mars_calibrated: {
    label: 'Mars Polar CO2 Frost Albedo (Calibrated Co-Registered)',
    epochA: {
      datasetId: 'urn:nasa:pds:odyssey-themis-2020',
      targetBodyId: 'mars',
      observationEpochUtc: '2020-04-10T00:00:00Z',
      crs: 'MARS_2000_EQUIRECTANGULAR',
      pixelResolutionM: 100,
      unit: 'bolometric_albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 52,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 4,
      height: 2,
      values: [0.34, 0.36, 0.31, 0.29, 0.38, 0.35, 0.3, 0.28],
      validMask: [true, true, true, true, true, true, true, false],
    },
    epochB: {
      datasetId: 'urn:nasa:pds:odyssey-themis-2022',
      targetBodyId: 'mars',
      observationEpochUtc: '2022-03-22T00:00:00Z',
      crs: 'MARS_2000_EQUIRECTANGULAR',
      pixelResolutionM: 100,
      unit: 'bolometric_albedo',
      processingLevel: 'calibrated',
      instrumentId: 'odyssey-themis',
      incidenceAngleDeg: 55,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 4,
      height: 2,
      values: [0.22, 0.25, 0.21, 0.24, 0.26, 0.24, 0.22, 0.99],
      validMask: [true, true, true, true, true, true, true, false],
    },
  },
  venus_incompatible: {
    label: 'Venus Magellan vs Optical Snapshot (Incompatible / Qualitative Only)',
    epochA: {
      datasetId: 'urn:nasa:pds:magellan-cycle1',
      targetBodyId: 'venus',
      observationEpochUtc: '1991-02-01T00:00:00Z',
      crs: 'VENUS_2000',
      pixelResolutionM: 120,
      unit: 'sigma0_db',
      processingLevel: 'calibrated',
      instrumentId: 'magellan-sar',
      incidenceAngleDeg: 45,
      isRadiometricallyCalibrated: true,
      isCoregistered: true,
      width: 2,
      height: 2,
      values: [-8.2, -7.5, -9.1, -6.4],
    },
    epochB: {
      datasetId: 'akatsuki-uv-raw',
      targetBodyId: 'venus',
      observationEpochUtc: '2018-06-01T00:00:00Z',
      crs: 'CLOUD_TOP_PROJECTED',
      pixelResolutionM: 12000,
      unit: 'DN',
      processingLevel: 'raw',
      instrumentId: 'akatsuki-uvi',
      incidenceAngleDeg: 18,
      isRadiometricallyCalibrated: false,
      isCoregistered: false,
      width: 2,
      height: 2,
      values: [140, 210, 90, 175],
    },
  },
};

export function DiscoverWorkspace() {
  const { selectedBodyId, selectBody, activeQuestionId, setActiveQuestionId } = useObservatory();

  const [weights, setWeights] = useState<CriteriaWeights>(DEFAULT_NBO_WEIGHTS);
  const [liveDatasets, setLiveDatasets] = useState<ScientificDataset[]>([]);
  const [showGapGrid, setShowGapGrid] = useState(true);
  const [showOverlayRegions, setShowOverlayRegions] = useState(true);
  const [selectedCell, setSelectedCell] = useState<KnowledgeGapCell | null>(null);
  const [changeCaseKey, setChangeCaseKey] = useState<'mars_calibrated' | 'venus_incompatible'>(
    'mars_calibrated',
  );
  const [workerChangeResult, setWorkerChangeResult] = useState<{
    key: string;
    summary: ChangeDetectionSummary;
  } | null>(null);

  const activeQuestion = useMemo(() => {
    const byId = SEED_RESEARCH_QUESTIONS.find((q) => q.id === activeQuestionId);
    if (byId) return byId;
    return (
      SEED_RESEARCH_QUESTIONS.find((q) => q.targetBodyId === selectedBodyId) ??
      SEED_RESEARCH_QUESTIONS[0]!
    );
  }, [activeQuestionId, selectedBodyId]);

  const targetBody = requireCelestialBody(activeQuestion.targetBodyId);

  // Sync live PDS metadata when active question target changes (non-blocking)
  useEffect(() => {
    const controller = new AbortController();
    void fetchScientificDatasets(
      { bodyId: activeQuestion.targetBodyId, limit: 6 },
      controller.signal,
    )
      .then((res) => setLiveDatasets(res.datasets))
      .catch(() => setLiveDatasets([]));
    return () => controller.abort();
  }, [activeQuestion.targetBodyId]);

  const combinedDatasets = useMemo(() => {
    const seen = new Set(CURATED_DATASETS.map((d) => d.id));
    return [...CURATED_DATASETS, ...liveDatasets.filter((d) => !seen.has(d.id))];
  }, [liveDatasets]);

  const epochDate = simulationClock.getEpochDate();
  const assessment = useMemo(
    () => evaluateQuestionEvidence(activeQuestion, combinedDatasets, epochDate),
    [activeQuestion, combinedDatasets, epochDate],
  );

  const recommendations = useMemo(
    () => recommendNextBestObservations(assessment, epochDate, weights),
    [assessment, epochDate, weights],
  );

  const sensitivity = useMemo(
    () => runNboSensitivityAnalysis(assessment, epochDate),
    [assessment, epochDate],
  );

  const gapGrid = useMemo(
    () =>
      computeKnowledgeGapGrid(
        activeQuestion.targetBodyId,
        combinedDatasets,
        [activeQuestion],
        activeQuestion.archiveSearchCompleteness,
      ),
    [activeQuestion, combinedDatasets],
  );

  const bodyOverlay = useMemo(
    () => rawOverlays.find((o) => o.targetBodyId === activeQuestion.targetBodyId) ?? null,
    [activeQuestion.targetBodyId],
  );

  const fallbackChangeSummary = useMemo(() => {
    const sample = EXAMPLE_CHANGE_CASES[changeCaseKey]!;
    return computeBoundedGridChange(sample.epochA, sample.epochB, 0.05);
  }, [changeCaseKey]);

  // Execute Change Detection inside dedicated Web Worker (§18)
  useEffect(() => {
    if (typeof Worker === 'undefined') return undefined;
    const sample = EXAMPLE_CHANGE_CASES[changeCaseKey]!;
    const w = new Worker(new URL('./changeDetection.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (e: MessageEvent<ChangeDetectionSummary>) => {
      setWorkerChangeResult({ key: changeCaseKey, summary: e.data });
      w.terminate();
    };
    w.onerror = () => {
      w.terminate();
    };
    w.postMessage({ epochA: sample.epochA, epochB: sample.epochB, threshold: 0.05 });
    return () => w.terminate();
  }, [changeCaseKey]);

  const changeSummary =
    workerChangeResult?.key === changeCaseKey ? workerChangeResult.summary : fallbackChangeSummary;

  const topNbo = recommendations[0] ?? null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      {/* Header & Question Selector */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 md:flex-row md:items-end dark:border-slate-800">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
            Observation-to-Discovery & Next Best Observation Engine
          </span>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Discover Knowledge Gaps</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Trace scientific questions from verified datasets to unresolved evidence gaps and
            transparent future observation priorities.
          </p>
        </div>

        <div className="w-full md:w-96">
          <label
            htmlFor="discover-question-select"
            className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400 dark:text-slate-400"
          >
            Investigation Case ({SEED_RESEARCH_QUESTIONS.length} curated investigations)
          </label>
          <select
            id="discover-question-select"
            value={activeQuestion.id}
            onChange={(e) => {
              const nextQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === e.target.value);
              setActiveQuestionId(e.target.value);
              if (nextQ) selectBody(nextQ.targetBodyId, false);
              setSelectedCell(null);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
            data-testid="discover-question-select"
          >
            {SEED_RESEARCH_QUESTIONS.map((q) => (
              <option key={q.id} value={q.id}>
                [{q.targetBodyId.toUpperCase()}] {q.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Active Research Question Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
              {targetBody.name} • {activeQuestion.region}
            </span>
            {activeQuestion.isExample ? (
              <span className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] text-slate-600 dark:text-slate-400 dark:border-slate-700">
                Validated Example Case
              </span>
            ) : null}
          </div>
          <span className="text-xs text-slate-600 dark:text-slate-400">
            Archive completeness:{' '}
            <strong>{activeQuestion.archiveSearchCompleteness.replace(/_/g, ' ')}</strong>
          </span>
        </div>
        <p className="mt-2 text-sm font-medium">{activeQuestion.question}</p>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Exploration objective: {activeQuestion.explorationObjective}
        </p>
      </section>

      {/* Main Grid: Top NBO + Knowledge-Gap Map */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Flagship Next Best Observation Card */}
        <section className="space-y-4 lg:col-span-5" data-testid="nbo-recommendation-card">
          <div className="rounded-xl border border-sky-500/40 bg-white p-4 shadow-sm dark:bg-slate-900/80">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                Next Best Observation Recommendation
              </h2>
              {topNbo ? (
                <ClassificationBadge classification={topNbo.scoringClassification} />
              ) : null}
            </div>

            {topNbo ? (
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <div className="text-base font-semibold leading-snug">
                    {topNbo.recommendedAction}
                  </div>
                  <div className="mt-1 font-mono text-sky-600 dark:text-sky-300">
                    Composite Priority Index: {(topNbo.compositePriorityIndex * 100).toFixed(1)} /
                    100
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/70">
                  <div>
                    <dt className="text-slate-600 dark:text-slate-400">Target Region</dt>
                    <dd className="font-medium">{topNbo.region}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-600 dark:text-slate-400">Observation Window</dt>
                    <dd className="font-mono">
                      {topNbo.windowStartUtc ? topNbo.windowStartUtc.slice(0, 10) : 'Continuous'}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-600 dark:text-slate-400">
                      Candidate Payload / Instrument
                    </dt>
                    <dd className="font-medium">{topNbo.candidateInstruments.join('; ')}</dd>
                  </div>
                </dl>

                <div className="space-y-1">
                  <div className="font-semibold text-slate-600 dark:text-slate-400 dark:text-slate-400">
                    Feasibility & Criteria Breakdown
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[11px]">
                    <span>
                      Uncertainty Δ:{' '}
                      {(topNbo.criteriaScores.uncertaintyReductionPotential * 100).toFixed(0)}%
                    </span>
                    <span>
                      Geometry: {(topNbo.criteriaScores.geometricFeasibility * 100).toFixed(0)}%
                    </span>
                    <span>
                      Instrument: {(topNbo.criteriaScores.instrumentSuitability * 100).toFixed(0)}%
                    </span>
                    <span>
                      Exploration: {(topNbo.criteriaScores.explorationRelevance * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>

                <p className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-200">
                  {topNbo.operationalSchedulingDisclaimer}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-emerald-500">
                All structured evidence requirements for this question are satisfied by existing
                archives.
              </p>
            )}
          </div>

          {/* Interactive Sensitivity Weights (§16) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <h3 className="mb-2 font-semibold">Priority Weight Sensitivity Controls</h3>
            <div className="space-y-2">
              {(
                [
                  ['uncertaintyReductionPotential', 'Uncertainty Reduction'],
                  ['geometricFeasibility', 'Geometric Feasibility'],
                  ['instrumentSuitability', 'Instrument Suitability'],
                  ['explorationRelevance', 'Exploration Relevance'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2">
                  <span>{label}</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={weights[key]}
                    onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                    className="w-32 accent-sky-500"
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                Profile Sensitivity Check
              </div>
              <ul className="space-y-1 text-[11px]">
                {sensitivity.map((s) => (
                  <li key={s.profileName} className="flex justify-between gap-2">
                    <span>{s.profileName}</span>
                    <span className="font-mono">
                      {s.topOpportunityId?.replace('nbo-gap-', '') ?? '—'} (
                      {s.topScore !== null ? (s.topScore * 100).toFixed(0) : '—'})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Right: Scientific Planetary Map + Knowledge-Gap Grid */}
        <section className="space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Scientific Knowledge-Gap Map ({targetBody.name})
            </h2>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={showGapGrid}
                  onChange={(e) => setShowGapGrid(e.target.checked)}
                />
                <span>Knowledge-Gap Grid</span>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={showOverlayRegions}
                  onChange={(e) => setShowOverlayRegions(e.target.checked)}
                />
                <span>Verified Regions</span>
              </label>
            </div>
          </div>

          <Suspense
            fallback={
              <div className="flex h-72 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-400">
                Loading OpenLayers planetary map…
              </div>
            }
          >
            <LazyOverlayMap
              bodyId={targetBody.id}
              cells={gapGrid.cells}
              showGapGrid={showGapGrid}
              overlayRegions={bodyOverlay?.regions ?? []}
              showOverlayRegions={showOverlayRegions}
              onSelectCell={setSelectedCell}
            />
          </Suspense>

          {/* Accessible non-color-only legend (§17, §36) */}
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5">
              ● Multi-modal covered ({gapGrid.legendCounts.well_covered_multi_modal})
            </span>
            <span className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5">
              ◆ Resolution/modality gap ({gapGrid.legendCounts.resolution_or_modality_gap})
            </span>
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5">
              ▲ Conflicting evidence ({gapGrid.legendCounts.conflicting_evidence})
            </span>
            <span className="rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5">
              ✕ Confirmed archive limit ({gapGrid.legendCounts.confirmed_coverage_limitation})
            </span>
            <span className="rounded border border-slate-500/40 bg-slate-500/10 px-2 py-0.5">
              ? Unsearched archive ({gapGrid.legendCounts.unsearched_archive_uncertainty})
            </span>
          </div>

          {selectedCell ? (
            <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-xs">
              <div className="font-semibold">
                Cell [{selectedCell.latMinDeg}°..{selectedCell.latMaxDeg}° lat,{' '}
                {selectedCell.lonMinDeg}°..{selectedCell.lonMaxDeg}° lon]
              </div>
              <p className="mt-1">{selectedCell.summary}</p>
            </div>
          ) : null}

          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {gapGrid.limitationDisclosure}
          </p>
        </section>
      </div>

      {/* Requirement-by-Requirement Evidence Matrix */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Evidence Sufficiency Matrix
        </h2>
        <div className="space-y-2">
          {assessment.records.map((rec) => {
            const req = activeQuestion.requirements.find((r) => r.id === rec.requirementId)!;
            return (
              <div
                key={rec.requirementId}
                className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs sm:flex-row sm:items-center dark:border-slate-800"
              >
                <div>
                  <div className="font-semibold">
                    {req.observableQuantity.replace(/_/g, ' ')} (≤ {req.requiredSpatialResolutionM}{' '}
                    m required)
                  </div>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">{rec.rationale}</p>
                </div>
                <span className="shrink-0 rounded border border-slate-300 px-2 py-0.5 font-mono text-[11px] uppercase dark:border-slate-700">
                  {rec.status.replace(/_/g, ' ')}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bounded Planetary Change Detection (Web Worker) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Planetary Change Detection (Browser Worker)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Enforces 10 compatibility checks (CRS, calibration, units, incidence, registration)
              before quantitative differencing.
            </p>
          </div>
          <select
            aria-label="Select change detection validation case"
            value={changeCaseKey}
            onChange={(e) =>
              setChangeCaseKey(e.target.value as 'mars_calibrated' | 'venus_incompatible')
            }
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            {Object.entries(EXAMPLE_CHANGE_CASES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        {changeSummary ? (
          <div className="mt-3 space-y-2 text-xs">
            <div className="font-medium">
              Mode:{' '}
              <span
                className={
                  changeSummary.compatibility.isQuantitativelyCompatible
                    ? 'text-emerald-500'
                    : 'text-amber-500'
                }
              >
                {changeSummary.compatibility.mode.replace(/_/g, ' ')}
              </span>
            </div>
            <p>{changeSummary.compatibility.disclosure}</p>
            {changeSummary.compatibility.isQuantitativelyCompatible ? (
              <div className="font-mono text-[11px]">
                Valid pixels: {changeSummary.comparedPixelCount} (masked excluded:{' '}
                {changeSummary.excludedMaskedPixels}) • Mean Δ:{' '}
                {changeSummary.meanDelta?.toFixed(4)} {changeSummary.unit} • Max |Δ|:{' '}
                {changeSummary.maxAbsDelta?.toFixed(4)}
              </div>
            ) : (
              <ul className="list-disc pl-4 text-[11px] text-amber-600 dark:text-amber-300">
                {changeSummary.compatibility.failedChecks.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
