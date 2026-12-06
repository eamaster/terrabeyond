import React, { Suspense, useMemo, useState } from 'react';
import {
  ALL_CELESTIAL_BODIES,
  formatLightTime,
  getLayersForBody,
  type MissionScenario,
  type ObservationProduct,
  requireCelestialBody,
} from '@terrabeyond/domain';
import {
  computeCanonicalMassBudget,
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  computeMarsIceOverburdenSensitivity,
  evaluateHumanSurvivalScenario,
  getMissionEvidenceGraphStatus,
  getResourcesForBody,
  traceEvidenceGraphImpact,
  validateMissionCapability,
} from '@terrabeyond/mission';
import { ClassificationBadge, FreshnessBadge } from '@terrabeyond/ui';
import type { MissionDraftRecord } from '../../../services/storage.js';
import { Observatory2DFallback } from '../../observe/Observatory2DFallback.js';

const LazyObservatoryScene = React.lazy(() => import('../../observe/ObservatoryScene.js'));

export interface MissionStageProps {
  scenario: MissionScenario;
  rendererMode: '3d' | '2d';
  webglSupported: boolean;
  liveObservations: ObservationProduct[];
  drafts: MissionDraftRecord[];
  onSelectBody: (id: string, focus?: boolean) => void;
  onReportWebglFailed: () => void;
  onChangeScenario: (
    updater: (prev: MissionScenario) => MissionScenario,
    syncPreset?: boolean,
  ) => void;
  onSaveDraft: () => void;
  onLoadDraft: (draft: MissionDraftRecord) => void;
  onDeleteDraft: (id: string) => void;
  onNextStage: () => void;
}

/** Stage 1: Mission route, explicit phase windows, patched-conic transfer, & evidence graph. */
export function MissionStage({
  scenario,
  rendererMode,
  webglSupported,
  liveObservations,
  drafts,
  onSelectBody,
  onReportWebglFailed,
  onChangeScenario,
  onSaveDraft,
  onLoadDraft,
  onDeleteDraft,
  onNextStage,
}: MissionStageProps) {
  const [selectedNodeId, setSelectedNodeId] = useState('unc-overburden-depth');
  const [overburdenM, setOverburdenM] = useState(5);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const destinationId = scenario.destinationBodyId;
  const departureId = scenario.departureBodyId;
  const destBody = requireCelestialBody(destinationId);
  const capabilityCheck = validateMissionCapability(destinationId, scenario.missionClass);
  const isCislunar =
    (departureId === 'earth' && destinationId === 'moon') ||
    (departureId === 'moon' && destinationId === 'earth');

  const depEpoch = useMemo(
    () => new Date(`${scenario.departureDateUtc.slice(0, 10)}T00:00:00Z`),
    [scenario.departureDateUtc],
  );
  const arrEpoch = useMemo(
    () => new Date(depEpoch.getTime() + scenario.outboundTransitDays * 86_400_000),
    [depEpoch, scenario.outboundTransitDays],
  );

  const dryMassKg = useMemo(
    () => Math.max(1, computeCanonicalMassBudget(scenario, null, 0).dryMassTotalKg),
    [scenario],
  );

  const hohmannEval = useMemo(() => {
    try {
      return {
        result: computeHohmannTransfer(departureId, destinationId, depEpoch, {
          ispSeconds: scenario.spacecraft.propulsion.ispSeconds,
          dryMassKg,
          missionClass: scenario.missionClass,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to compute Hohmann transfer.',
      };
    }
  }, [
    departureId,
    destinationId,
    depEpoch,
    scenario.spacecraft.propulsion.ispSeconds,
    dryMassKg,
    scenario.missionClass,
  ]);

  const lambertEval = useMemo(() => {
    if (isCislunar) return { result: null, error: null as string | null };
    try {
      return {
        result: computeLambertMissionTransfer(departureId, destinationId, depEpoch, arrEpoch, {
          ispSeconds: scenario.spacecraft.propulsion.ispSeconds,
          dryMassKg,
          parkingOrbitAltitudeKm: scenario.parkingOrbitAltitudeKm,
          arrivalOrbitAltitudeKm: scenario.arrivalOrbitAltitudeKm,
          missionClass: scenario.missionClass,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to solve Lambert trajectory.',
      };
    }
  }, [
    departureId,
    destinationId,
    depEpoch,
    arrEpoch,
    scenario.spacecraft.propulsion.ispSeconds,
    scenario.parkingOrbitAltitudeKm,
    scenario.arrivalOrbitAltitudeKm,
    dryMassKg,
    isCislunar,
    scenario.missionClass,
  ]);

  const hohmann = hohmannEval.result;
  const lambert = lambertEval.result;
  const trajectoryError = isCislunar ? hohmannEval.error : (lambertEval.error ?? hohmannEval.error);

  const phaseDurations = useMemo(
    () => ({
      outboundTransitDays: scenario.outboundTransitDays,
      orbitalStayDays: scenario.orbitalStayDays,
      surfaceStayDays: scenario.surfaceStayDays,
      returnTransitDays: scenario.returnTransitDays,
    }),
    [
      scenario.outboundTransitDays,
      scenario.orbitalStayDays,
      scenario.surfaceStayDays,
      scenario.returnTransitDays,
    ],
  );

  const survival = useMemo(() => {
    if (scenario.crewSize === 0) {
      return { result: null, error: null as string | null };
    }
    try {
      return {
        result: evaluateHumanSurvivalScenario({
          destinationBodyId: destinationId,
          crewSize: scenario.crewSize,
          phaseDurations,
          waterRecyclingEfficiency: scenario.spacecraft.lifeSupport.waterRecyclingEfficiency,
          oxygenRecyclingEfficiency: scenario.spacecraft.lifeSupport.oxygenRecyclingEfficiency,
          habitatShieldingGcm2: scenario.spacecraft.habitat.shieldingGcm2,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Invalid life-support parameter.',
      };
    }
  }, [
    destinationId,
    scenario.crewSize,
    phaseDurations,
    scenario.spacecraft.lifeSupport.waterRecyclingEfficiency,
    scenario.spacecraft.lifeSupport.oxygenRecyclingEfficiency,
    scenario.spacecraft.habitat.shieldingGcm2,
  ]);

  const resources = useMemo(() => getResourcesForBody(destinationId), [destinationId]);
  const graphStatus = useMemo(() => getMissionEvidenceGraphStatus(destinationId), [destinationId]);
  const graph = graphStatus.status === 'available' ? graphStatus.graph : null;
  const activeNode = graph
    ? (graph.nodes.find((n) => n.id === selectedNodeId) ?? graph.nodes[1] ?? graph.nodes[0]!)
    : null;
  const graphTrace = useMemo(
    () => (graph && activeNode ? traceEvidenceGraphImpact(graph, activeNode.id) : null),
    [graph, activeNode],
  );
  const overburdenSens = useMemo(
    () => computeMarsIceOverburdenSensitivity(overburdenM),
    [overburdenM],
  );

  const planetaryTargets = ALL_CELESTIAL_BODIES.filter((b) => b.id !== 'sun');

  return (
    <div className="space-y-6" data-testid="explore-stage-mission">
      {/* Controls + 3D Trajectory */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Mission Architecture & Orbit Parameters
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onSaveDraft}
                data-testid="save-mission-draft-btn"
                className="rounded border border-cyan-500/60 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300"
              >
                Save Draft Locally
              </button>
              <button
                type="button"
                onClick={onNextStage}
                className="rounded bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-800"
              >
                Build Spacecraft →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label
                htmlFor="explore-dep"
                className="mb-1 block font-medium text-slate-600 dark:text-slate-400"
              >
                Departure
              </label>
              <select
                id="explore-dep"
                value={departureId}
                onChange={(e) =>
                  onChangeScenario((prev) => ({ ...prev, departureBodyId: e.target.value }))
                }
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                {planetaryTargets.map((b) => (
                  <option key={b.id} value={b.id} disabled={b.id === destinationId}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="explore-dest"
                className="mb-1 block font-medium text-slate-600 dark:text-slate-400"
              >
                Destination
              </label>
              <select
                id="explore-dest"
                value={destinationId}
                onChange={(e) => {
                  const nextDest = e.target.value;
                  onSelectBody(nextDest, false);
                  onChangeScenario((prev) => ({ ...prev, destinationBodyId: nextDest }), true);
                }}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                data-testid="explore-destination-select"
              >
                {planetaryTargets.map((b) => (
                  <option key={b.id} value={b.id} disabled={b.id === departureId}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="explore-date"
                className="mb-1 block font-medium text-slate-600 dark:text-slate-400"
              >
                Departure Epoch (UTC)
              </label>
              <input
                id="explore-date"
                type="date"
                value={scenario.departureDateUtc.slice(0, 10)}
                onChange={(e) =>
                  onChangeScenario((prev) => ({ ...prev, departureDateUtc: e.target.value }))
                }
                className="w-full rounded border border-slate-300 bg-transparent px-2 py-1.5 font-mono dark:border-slate-700"
              />
            </div>
            <div>
              <label
                htmlFor="explore-type"
                className="mb-1 block font-medium text-slate-600 dark:text-slate-400"
              >
                Mission Class
              </label>
              <select
                id="explore-type"
                value={scenario.missionClass}
                onChange={(e) => {
                  const nextClass = e.target.value as MissionScenario['missionClass'];
                  onChangeScenario(
                    (prev) => ({
                      ...prev,
                      missionClass: nextClass,
                      crewSize: nextClass === 'crewed_surface' ? Math.max(1, prev.crewSize) : 0,
                      orbitalStayDays: nextClass === 'flyby' ? 0 : prev.orbitalStayDays,
                      surfaceStayDays:
                        nextClass === 'crewed_surface' || nextClass === 'robotic_lander'
                          ? Math.max(14, prev.surfaceStayDays)
                          : 0,
                    }),
                    true,
                  );
                }}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="orbiter">Orbiter</option>
                <option value="flyby">Flyby</option>
                <option
                  value="robotic_lander"
                  disabled={!destBody.capabilities.supportsLandingAnalysis}
                >
                  Robotic Lander{' '}
                  {!destBody.capabilities.supportsLandingAnalysis ? '(Disabled)' : ''}
                </option>
                <option
                  value="crewed_surface"
                  disabled={!destBody.capabilities.supportsLandingAnalysis}
                >
                  Crewed Surface{' '}
                  {!destBody.capabilities.supportsLandingAnalysis ? '(Disabled)' : ''}
                </option>
              </select>
            </div>
          </div>

          {!capabilityCheck.valid ? (
            <div className="rounded border border-amber-500/50 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
              {capabilityCheck.reason}
            </div>
          ) : null}

          {!isCislunar ? (
            <label className="block text-xs">
              <div className="mb-1 flex justify-between">
                <span>Outbound Transfer Duration</span>
                <span className="font-mono font-semibold">{scenario.outboundTransitDays} days</span>
              </div>
              <input
                type="range"
                min={90}
                max={1400}
                step={5}
                value={scenario.outboundTransitDays}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  onChangeScenario((prev) => ({
                    ...prev,
                    outboundTransitDays: d,
                    returnTransitDays:
                      prev.missionClass === 'crewed_surface' ? d : prev.returnTransitDays,
                  }));
                }}
                className="w-full accent-sky-500"
              />
            </label>
          ) : null}

          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="text-xs font-medium text-sky-600 underline dark:text-sky-400"
          >
            {showAdvanced
              ? 'Hide Advanced Phase, Eclipse, Crew & ISRU Settings'
              : 'Show Advanced Phase, Eclipse, Crew & ISRU Settings'}
          </button>

          {showAdvanced ? (
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Crew Size (0-24)</span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={scenario.crewSize}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      crewSize: Math.max(0, Math.min(24, Number(e.target.value))),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">
                  Orbital Stay (days)
                </span>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  value={scenario.orbitalStayDays}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      orbitalStayDays: Math.max(0, Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">
                  Surface Stay (days)
                </span>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  value={scenario.surfaceStayDays}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      surfaceStayDays: Math.max(0, Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Return Transit (d)</span>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  value={scenario.returnTransitDays}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      returnTransitDays: Math.max(0, Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Eclipse (h/day)</span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  step={0.25}
                  value={scenario.eclipseDurationHoursPerDay}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      eclipseDurationHoursPerDay: Math.max(0, Math.min(12, Number(e.target.value))),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">
                  ISRU Water Offset (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={scenario.isruWaterReductionPct}
                  onChange={(e) =>
                    onChangeScenario((prev) => ({
                      ...prev,
                      isruWaterReductionPct: Math.max(0, Math.min(100, Number(e.target.value))),
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
            </div>
          ) : null}

          {drafts.length > 0 ? (
            <div className="border-t border-slate-200 pt-2 text-[11px] dark:border-slate-800">
              <div className="mb-1 font-semibold text-slate-600 dark:text-slate-300">
                Saved Mission Drafts ({drafts.length})
              </div>
              <div className="max-h-24 space-y-1 overflow-y-auto">
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-200 px-2 py-1 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => onLoadDraft(d)}
                      className="truncate text-left font-medium hover:text-cyan-600 dark:hover:text-cyan-300"
                    >
                      {d.scenario.name} (rev {d.scenario.scenarioRevision})
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDraft(d.id)}
                      className="text-rose-500 hover:underline"
                    >
                      Del
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {trajectoryError ? (
            <div
              role="alert"
              className="rounded border border-rose-500/50 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-200"
              data-testid="trajectory-error-banner"
            >
              {trajectoryError}
            </div>
          ) : null}

          {lambert ? (
            <div
              className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs"
              data-testid="mission-lambert-summary"
            >
              <div className="font-semibold text-sky-700 dark:text-sky-300">
                Lambert 3D Transfer ({lambert.converged ? 'Converged' : 'Warning: High Residual'})
              </div>
              <dl className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Departure C3</dt>
                  <dd className="font-semibold">{lambert.c3DepartureKm2S2.toFixed(2)} km²/s²</dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Patched Δv (Total)</dt>
                  <dd className="font-semibold">
                    {lambert.totalPatchedConicDeltaVKmS.toFixed(2)} km/s
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Est. Propellant (Ref)</dt>
                  <dd className="font-semibold">
                    {(lambert.propellantMassKg / 1000).toFixed(1)} t
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">1-Way Light Time</dt>
                  <dd className="font-semibold">
                    {formatLightTime(lambert.oneWayLightTimeMinSec)} –{' '}
                    {formatLightTime(lambert.oneWayLightTimeMaxSec)}
                  </dd>
                </div>
              </dl>
              <p className="text-[11px] text-amber-600 dark:text-amber-300">{lambert.disclaimer}</p>
            </div>
          ) : hohmann ? (
            <div
              className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs"
              data-testid="mission-lambert-summary"
            >
              <div className="font-semibold text-sky-700 dark:text-sky-300">
                {hohmann.modelName}
              </div>
              <dl className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Transfer Time</dt>
                  <dd className="font-semibold">{hohmann.transferTimeDays.toFixed(1)} days</dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Total Δv</dt>
                  <dd className="font-semibold">
                    {hohmann.totalHeliocentricDeltaVKmS.toFixed(2)} km/s
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
        </section>

        {/* Right: Interactive 3D Trajectory Canvas */}
        <section className="relative h-80 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 lg:col-span-7 lg:h-[460px] dark:border-slate-800">
          {rendererMode === '3d' && webglSupported ? (
            <Suspense
              key="mission-stage-3d-suspense"
              fallback={
                <Observatory2DFallback
                  selectedBodyId={destinationId}
                  onSelectBody={(id) => {
                    if (id !== 'sun' && id !== departureId) {
                      onChangeScenario((p) => ({ ...p, destinationBodyId: id }), true);
                    }
                  }}
                  scaleMode="overview"
                  showOrbits={true}
                  showLabels={true}
                  trajectoryAu={lambert?.trajectoryEclipticAu}
                />
              }
            >
              <LazyObservatoryScene
                selectedBodyId={destinationId}
                onSelectBody={(id) => {
                  if (id !== 'sun' && id !== departureId) {
                    onChangeScenario((p) => ({ ...p, destinationBodyId: id }), true);
                  }
                }}
                focusTrigger={1}
                focusMode={false}
                scaleMode="overview"
                showOrbits={true}
                showLabels={true}
                trajectoryAu={lambert?.trajectoryEclipticAu}
                onWebglError={onReportWebglFailed}
              />
            </Suspense>
          ) : (
            <Observatory2DFallback
              selectedBodyId={destinationId}
              onSelectBody={(id) => {
                if (id !== 'sun' && id !== departureId) {
                  onChangeScenario((p) => ({ ...p, destinationBodyId: id }), true);
                }
              }}
              scaleMode="overview"
              showOrbits={true}
              showLabels={true}
              trajectoryAu={lambert?.trajectoryEclipticAu}
            />
          )}
        </section>
      </div>

      {/* Mission Evidence Graph + Human Survival & Resource Intelligence */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section
          className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900/60"
          data-testid="mission-evidence-graph"
        >
          {graph && activeNode && graphTrace ? (
            <>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Mission Evidence Graph: {graph.title}
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {graph.nodes.map((node) => {
                  const isFocus = node.id === activeNode.id;
                  const isInPath = graphTrace.criticalPathIds.includes(node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNodeId(node.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isFocus
                          ? 'border-sky-500 bg-sky-500/20 font-semibold'
                          : isInPath
                            ? 'border-sky-500/40 bg-sky-500/5'
                            : 'border-slate-200 opacity-65 dark:border-slate-800'
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        {node.kind.replace(/_/g, ' ')}
                      </div>
                      <div>{node.label}</div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <div className="font-semibold">{activeNode.label}</div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{activeNode.detail}</p>
                <p className="mt-1 font-mono text-[11px] text-sky-600 dark:text-sky-400">
                  {graphTrace.sensitivitySummary}
                </p>
              </div>
            </>
          ) : (
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Mission Evidence Graph ({destBody.name})
              </h2>
              <p
                className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
                data-testid="evidence-graph-unavailable"
              >
                {graphStatus.status === 'unavailable' ? graphStatus.reason : 'Unavailable.'}
              </p>
            </div>
          )}

          {destinationId === 'mars' ? (
            <div className="mt-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <label className="block">
                <div className="flex justify-between">
                  <span>Educational Model: Buried Ice Overburden Depth</span>
                  <span className="font-mono font-semibold">
                    {overburdenSens.overburdenDepthM.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={15}
                  step={0.5}
                  value={overburdenM}
                  onChange={(e) => setOverburdenM(Number(e.target.value))}
                  className="mt-1 w-full accent-amber-500"
                />
              </label>
              <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                Extraction Power: {overburdenSens.estimatedExtractionPowerKwe.toFixed(1)} kWe • Est.
                Mars Solar Array Area: {overburdenSens.requiredSolarArrayAreaM2.toFixed(0)} m²
              </div>
            </div>
          ) : null}
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900/60">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Human Exploration & Consumables (NASA BVAD)
            </h2>
            {scenario.crewSize === 0 ? (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Uncrewed robotic mission class (crew size 0): metabolic consumables not applicable.
              </p>
            ) : survival.result ? (
              <div className="mt-2 space-y-1.5 text-xs">
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  Phases: Out {phaseDurations.outboundTransitDays}d • Orb{' '}
                  {phaseDurations.orbitalStayDays}d • Surf {phaseDurations.surfaceStayDays}d • Ret{' '}
                  {phaseDurations.returnTransitDays}d ({survival.result.totalMissionDays}d)
                </div>
                {survival.result.requirements.slice(0, 4).map((req) => (
                  <div
                    key={req.parameter}
                    className="flex justify-between gap-1 rounded border border-slate-200 px-2.5 py-1 dark:border-slate-800"
                  >
                    <span>{req.parameter}</span>
                    <span className="font-mono">{req.valueDisplay}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{survival.error}</p>
            )}
          </div>

          <div
            className="border-t border-slate-200 pt-3 dark:border-slate-800"
            data-testid="explore-observational-context"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Observational Context ({destBody.name})
            </h3>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Verified mapping layers ({getLayersForBody(destinationId).length}) & observations
              inform environmental constraints without claiming landing-site certification.
            </p>
            <div className="mt-2 space-y-1 text-[11px]">
              {liveObservations
                .filter((o) => o.targetBodyId === destinationId)
                .slice(0, 2)
                .map((obs) => (
                  <div
                    key={obs.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 px-2 py-1 dark:border-slate-800"
                  >
                    <span className="truncate font-medium">
                      {obs.missionName}: {obs.title}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <ClassificationBadge classification={obs.classification} />
                      <FreshnessBadge status={obs.deliveryStatus} />
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Planetary Resource Intelligence ({resources.length})
            </h3>
            {resources.slice(0, 2).map((r) => (
              <div
                key={r.id}
                className="mt-1.5 rounded border border-slate-200 p-2 text-[11px] dark:border-slate-800"
              >
                <div className="flex justify-between font-semibold">
                  <span>{r.resourceName}</span>
                  <span className="font-mono">TRL {r.trlEstimate}/9</span>
                </div>
                <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                  {r.accessibilitySummary}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
