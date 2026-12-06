import React, { Suspense, useEffect, useMemo, useState } from 'react';
import rawOverlays from '../../../../../scientific-data/planetary-overlays.json' with { type: 'json' };
import { requireCelestialBody } from '@terrabeyond/domain';
import {
  DEFAULT_NBO_WEIGHTS,
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
  runNboSensitivityAnalysis,
  type CriteriaWeights,
} from '@terrabeyond/evidence';
import {
  SYNTHETIC_CHANGE_DEMO_CASES,
  computeKnowledgeGapGrid,
  computeBoundedGridChange,
  type ChangeDetectionSummary,
  type KnowledgeGapCell,
} from '@terrabeyond/observation';
import { ClassificationBadge, FreshnessBadge } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { simulationClock } from '../../state/simulationClock.js';

const LazyOverlayMap = React.lazy(() => import('./PlanetaryOverlayMap.js'));

export function DiscoverWorkspace() {
  const {
    selectedBodyId,
    selectBody,
    activeQuestionId,
    setActiveQuestionId,
    unifiedDatasets,
    liveObservations,
    imageryDateStr,
    isOnline,
    setSection,
    setObserveViewMode,
  } = useObservatory();

  const [weights, setWeights] = useState<CriteriaWeights>(DEFAULT_NBO_WEIGHTS);
  const [showGapGrid, setShowGapGrid] = useState(true);
  const [showOverlayRegions, setShowOverlayRegions] = useState(true);
  const [selectedCell, setSelectedCell] = useState<KnowledgeGapCell | null>(null);
  const [changeCaseKey, setChangeCaseKey] = useState<
    'mars_calibrated_demo' | 'venus_incompatible_demo'
  >('mars_calibrated_demo');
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

  // Synchronize selectedBodyId with active investigation target so ObservatoryProvider
  // loads unified PDS/CMR datasets and live calibrated/browse observations once.
  useEffect(() => {
    if (activeQuestion.targetBodyId !== selectedBodyId) {
      selectBody(activeQuestion.targetBodyId, false);
    }
  }, [activeQuestion.targetBodyId, selectedBodyId, selectBody]);

  const epochDate = simulationClock.getEpochDate();
  const assessment = useMemo(
    () => evaluateQuestionEvidence(activeQuestion, unifiedDatasets, epochDate),
    [activeQuestion, unifiedDatasets, epochDate],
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
        unifiedDatasets,
        [activeQuestion],
        activeQuestion.archiveSearchCompleteness,
      ),
    [activeQuestion, unifiedDatasets],
  );

  const bodyOverlay = useMemo(
    () => rawOverlays.find((o) => o.targetBodyId === activeQuestion.targetBodyId) ?? null,
    [activeQuestion.targetBodyId],
  );

  const targetObservations = useMemo(
    () => liveObservations.filter((o) => o.targetBodyId === targetBody.id),
    [liveObservations, targetBody.id],
  );

  const targetFootprints = useMemo(
    () => targetObservations.filter((o) => o.footprint !== null).map((o) => o.footprint!),
    [targetObservations],
  );

  const activeDemoCase = SYNTHETIC_CHANGE_DEMO_CASES[changeCaseKey];

  const fallbackChangeSummary = useMemo(
    () => computeBoundedGridChange(activeDemoCase.epochA, activeDemoCase.epochB, 0.05),
    [activeDemoCase],
  );

  // Execute Change Detection inside dedicated Web Worker (§18)
  useEffect(() => {
    if (typeof Worker === 'undefined') return undefined;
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
    w.postMessage({
      epochA: activeDemoCase.epochA,
      epochB: activeDemoCase.epochB,
      threshold: 0.05,
    });
    return () => w.terminate();
  }, [changeCaseKey, activeDemoCase]);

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
              observationFootprints={targetFootprints}
              dateStr={imageryDateStr}
              isOnline={isOnline}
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

      {/* Live Observations & Visual Comparison Context (§4.8, §15) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Retrieved Scientific Observations ({targetBody.name})
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Calibrated georeferenced footprints feed the Evidence Sufficiency Matrix
              automatically; quick-look browse imagery supports qualitative visual comparison only.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setObserveViewMode('observations');
              setSection('observe');
            }}
            className="rounded border border-sky-500/50 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
          >
            Open Side-by-Side / Swipe Viewer →
          </button>
        </div>

        {targetObservations.length > 0 ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {targetObservations.slice(0, 3).map((obs) => (
              <div
                key={obs.id}
                className="rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
              >
                <div className="flex flex-wrap items-center gap-1">
                  <ClassificationBadge classification={obs.classification} />
                  <FreshnessBadge status={obs.deliveryStatus} />
                </div>
                <div className="mt-1 font-semibold leading-snug">{obs.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {obs.missionName} • {obs.instrumentName}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                  Acquired: {obs.observationTimestampUtc?.slice(0, 10) ?? 'Unknown epoch'} •{' '}
                  {obs.isCalibratedQuantitative ? 'Calibrated' : 'Qualitative Browse'}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            No live observation products currently queued for {targetBody.name}; curated archive
            collections remain active in the Evidence Sufficiency Matrix above.
          </p>
        )}
      </section>

      {/* Bounded Planetary Change Detection (Web Worker — Synthetic Demo Fixture) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Planetary Change Detection (Browser Worker)
              </h2>
              <span
                data-testid="synthetic-demo-badge"
                className="rounded border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
              >
                Synthetic Educational Demonstration Fixture
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {activeDemoCase.provenanceNote}
            </p>
          </div>
          <select
            aria-label="Select change detection validation case"
            value={changeCaseKey}
            onChange={(e) =>
              setChangeCaseKey(e.target.value as 'mars_calibrated_demo' | 'venus_incompatible_demo')
            }
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            {Object.entries(SYNTHETIC_CHANGE_DEMO_CASES).map(([k, v]) => (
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
