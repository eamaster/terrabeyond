import React, { Suspense, useMemo, useState } from 'react';
import {
  ALL_CELESTIAL_BODIES,
  formatLightTime,
  getLayersForBody,
  requireCelestialBody,
} from '@terrabeyond/domain';
import {
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  computeMarsIceOverburdenSensitivity,
  evaluateHumanSurvivalScenario,
  getContextualDefaultDepartureDate,
  getMissionEvidenceGraphStatus,
  getResourcesForBody,
  traceEvidenceGraphImpact,
  validateMissionCapability,
} from '@terrabeyond/mission';
import { ClassificationBadge, FreshnessBadge } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { Observatory2DFallback } from '../observe/Observatory2DFallback.js';

const LazyObservatoryScene = React.lazy(() => import('../observe/ObservatoryScene.js'));

export function ExploreWorkspace() {
  const {
    selectedBodyId,
    selectBody,
    rendererMode,
    webglSupported,
    reportWebglFailed,
    liveObservations,
  } = useObservatory();

  const initialDest =
    selectedBodyId !== 'sun' && selectedBodyId !== 'earth' ? selectedBodyId : 'mars';

  const [departureId, setDepartureId] = useState('earth');
  const [destinationId, setDestinationId] = useState(initialDest);
  const [departureDate, setDepartureDate] = useState(() =>
    getContextualDefaultDepartureDate('earth', initialDest),
  );
  const [tofDays, setTofDays] = useState(210);
  const [missionType, setMissionType] = useState<
    'flyby' | 'orbiter' | 'crewed_surface' | 'robotic_lander'
  >('crewed_surface');
  const [crewSize, setCrewSize] = useState(4);
  const [ispSeconds, setIspSeconds] = useState(380);
  const [dryMassKg, setDryMassKg] = useState(28000);
  const [waterRecycle, setWaterRecycle] = useState(0.94);
  const [oxygenRecycle, setOxygenRecycle] = useState(0.85);
  const [shieldingGcm2, setShieldingGcm2] = useState(20);
  const [surfaceStayDays, setSurfaceStayDays] = useState(400);
  const [orbitalStayDays, setOrbitalStayDays] = useState(30);
  const [overburdenM, setOverburdenM] = useState(5);
  const [selectedNodeId, setSelectedNodeId] = useState('unc-overburden-depth');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const destBody = requireCelestialBody(destinationId);
  const capabilityCheck = validateMissionCapability(destinationId, missionType);
  const isCislunar =
    (departureId === 'earth' && destinationId === 'moon') ||
    (departureId === 'moon' && destinationId === 'earth');

  const depEpoch = useMemo(() => new Date(`${departureDate}T00:00:00Z`), [departureDate]);
  const arrEpoch = useMemo(
    () => new Date(depEpoch.getTime() + tofDays * 86_400_000),
    [depEpoch, tofDays],
  );

  const hohmannEval = useMemo(() => {
    try {
      return {
        result: computeHohmannTransfer(departureId, destinationId, depEpoch, {
          ispSeconds,
          dryMassKg,
          missionClass: missionType,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to compute Hohmann transfer.',
      };
    }
  }, [departureId, destinationId, depEpoch, ispSeconds, dryMassKg, missionType]);

  const hohmann = hohmannEval.result;

  const lambertEval = useMemo(() => {
    if (isCislunar) return { result: null, error: null as string | null };
    try {
      return {
        result: computeLambertMissionTransfer(departureId, destinationId, depEpoch, arrEpoch, {
          ispSeconds,
          dryMassKg,
          missionClass: missionType,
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
    ispSeconds,
    dryMassKg,
    isCislunar,
    missionType,
  ]);

  const lambert = lambertEval.result;
  const trajectoryError = isCislunar ? hohmannEval.error : (lambertEval.error ?? hohmannEval.error);

  const phaseDurations = useMemo(() => {
    const outbound = isCislunar ? Math.max(3, Math.round(hohmann?.transferTimeDays ?? 5)) : tofDays;
    return {
      outboundTransitDays: outbound,
      orbitalStayDays: missionType === 'flyby' ? 0 : orbitalStayDays,
      surfaceStayDays:
        missionType === 'crewed_surface' || missionType === 'robotic_lander' ? surfaceStayDays : 0,
      returnTransitDays: missionType === 'crewed_surface' ? outbound : 0,
    };
  }, [isCislunar, hohmann, tofDays, missionType, orbitalStayDays, surfaceStayDays]);

  const survival = useMemo(() => {
    try {
      return {
        result: evaluateHumanSurvivalScenario({
          destinationBodyId: destinationId,
          crewSize,
          phaseDurations,
          waterRecyclingEfficiency: waterRecycle,
          oxygenRecyclingEfficiency: oxygenRecycle,
          habitatShieldingGcm2: shieldingGcm2,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Invalid life-support parameter.',
      };
    }
  }, [destinationId, crewSize, phaseDurations, waterRecycle, oxygenRecycle, shieldingGcm2]);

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
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
        <span className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
          Interplanetary Travel Laboratory & Mission Evidence Graph
        </span>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Explore Future Missions</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Preliminary two-body patched-conic mission analysis, planetary resource intelligence, and
          deterministic evidence-to-mass dependency tracing.
        </p>
      </div>

      {/* Controls + 3D Trajectory */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900/60">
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
                onChange={(e) => setDepartureId(e.target.value)}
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
                  setDestinationId(e.target.value);
                  selectBody(e.target.value, false);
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
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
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
                value={missionType}
                onChange={(e) =>
                  setMissionType(
                    e.target.value as 'flyby' | 'orbiter' | 'crewed_surface' | 'robotic_lander',
                  )
                }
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
                <span>Transfer Duration (Time of Flight)</span>
                <span className="font-mono font-semibold">{tofDays} days</span>
              </div>
              <input
                type="range"
                min={90}
                max={1400}
                step={5}
                value={tofDays}
                onChange={(e) => setTofDays(Number(e.target.value))}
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
              ? 'Hide propulsion & crew assumptions'
              : 'Adjust propulsion, dry mass & crew assumptions'}
          </button>

          {showAdvanced ? (
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Propulsion Isp (s)</span>
                <input
                  type="number"
                  min={150}
                  max={3000}
                  value={ispSeconds}
                  onChange={(e) => setIspSeconds(Math.max(150, Number(e.target.value)))}
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">
                  Spacecraft Dry Mass (kg)
                </span>
                <input
                  type="number"
                  min={500}
                  max={500000}
                  step={1000}
                  value={dryMassKg}
                  onChange={(e) => setDryMassKg(Math.max(500, Number(e.target.value)))}
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Crew Size</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={crewSize}
                  onChange={(e) => setCrewSize(Math.max(1, Number(e.target.value)))}
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">Water Loop Closure</span>
                <input
                  type="number"
                  min={0.5}
                  max={0.98}
                  step={0.01}
                  value={waterRecycle}
                  onChange={(e) =>
                    setWaterRecycle(Math.min(0.98, Math.max(0.5, Number(e.target.value))))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">O₂ Loop Closure</span>
                <input
                  type="number"
                  min={0}
                  max={0.95}
                  step={0.01}
                  value={oxygenRecycle}
                  onChange={(e) =>
                    setOxygenRecycle(Math.min(0.95, Math.max(0, Number(e.target.value))))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
              <label>
                <span className="block text-slate-600 dark:text-slate-400">
                  Al Shielding (g/cm²)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={shieldingGcm2}
                  onChange={(e) =>
                    setShieldingGcm2(Math.min(100, Math.max(0, Number(e.target.value))))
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
                  step={5}
                  value={orbitalStayDays}
                  onChange={(e) => setOrbitalStayDays(Math.max(0, Number(e.target.value)))}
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
                  step={10}
                  value={surfaceStayDays}
                  onChange={(e) => setSurfaceStayDays(Math.max(0, Number(e.target.value)))}
                  className="mt-1 w-full rounded border border-slate-300 bg-transparent px-2 py-1 font-mono dark:border-slate-700"
                />
              </label>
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

          {/* Calculated Mission Readout */}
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
                  <dt className="text-slate-600 dark:text-slate-400">Propellant Mass</dt>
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
            <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs">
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
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Propellant Mass</dt>
                  <dd className="font-semibold">
                    {(hohmann.propellantMassKg / 1000).toFixed(1)} t
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {hohmann && !isCislunar ? (
            <div className="rounded-lg border border-slate-200 p-2.5 text-[11px] dark:border-slate-800">
              <div>
                Planetary Phase Alignment:{' '}
                <strong
                  className={hohmann.isLaunchWindowAligned ? 'text-emerald-500' : 'text-amber-500'}
                >
                  {hohmann.phaseAlignmentErrorDeg.toFixed(1)}° off Hohmann ideal
                </strong>
              </div>
              {hohmann.nextAlignedDepartureUtc ? (
                <div className="mt-0.5 font-mono text-slate-600 dark:text-slate-400">
                  Next Hohmann Window: {hohmann.nextAlignedDepartureUtc.slice(0, 10)} • Earliest
                  Return: {hohmann.earliestHohmannReturnUtc?.slice(0, 10) ?? '—'}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* Right: Interactive 3D Trajectory Canvas */}
        <section className="relative h-80 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 lg:col-span-7 lg:h-[460px] dark:border-slate-800">
          {rendererMode === '3d' && webglSupported ? (
            <Suspense
              fallback={
                <Observatory2DFallback
                  selectedBodyId={destinationId}
                  onSelectBody={setDestinationId}
                  scaleMode="overview"
                  showOrbits={true}
                  showLabels={true}
                  trajectoryAu={lambert?.trajectoryEclipticAu}
                />
              }
            >
              <LazyObservatoryScene
                selectedBodyId={destinationId}
                onSelectBody={setDestinationId}
                focusTrigger={1}
                focusMode={false}
                scaleMode="overview"
                showOrbits={true}
                showLabels={true}
                trajectoryAu={lambert?.trajectoryEclipticAu}
                onWebglError={reportWebglFailed}
              />
            </Suspense>
          ) : (
            <Observatory2DFallback
              selectedBodyId={destinationId}
              onSelectBody={setDestinationId}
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
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Select any node to trace upstream scientific observations and downstream engineering
                constraints.
              </p>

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
              <p className="mt-0.5 text-[10px] text-slate-600 dark:text-slate-400">
                {overburdenSens.disclosure}
              </p>
            </div>
          ) : null}
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900/60">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Human Exploration & Consumables (NASA BVAD)
            </h2>
            {survival.result ? (
              <>
                <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  Phases: Outbound {phaseDurations.outboundTransitDays}d • Orbital{' '}
                  {phaseDurations.orbitalStayDays}d • Surface {phaseDurations.surfaceStayDays}d •
                  Return {phaseDurations.returnTransitDays}d (Total{' '}
                  {survival.result.totalMissionDays}d)
                </div>
                <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">
                  {survival.result.safetyDisclaimer}
                </p>
                <div className="mt-2 space-y-1.5 text-xs">
                  {survival.result.requirements.map((req) => (
                    <div
                      key={req.parameter}
                      className="flex flex-col justify-between gap-1 rounded border border-slate-200 px-2.5 py-1.5 sm:flex-row dark:border-slate-800"
                    >
                      <span className="font-medium">{req.parameter}</span>
                      <span className="font-mono">{req.valueDisplay}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{survival.error}</p>
            )}
          </div>

          <div
            className="border-t border-slate-200 pt-3 dark:border-slate-800"
            data-testid="explore-observational-context"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Observational Context for Mission & Hazard Constraints ({destBody.name})
            </h3>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Verified mapping layers ({getLayersForBody(destinationId).length}) and latest
              archived/live observations inform environmental assumptions (topography, thermal
              inertia, radar backscatter); TerraBeyond does not perform operational landing-site
              certification.
            </p>
            <div className="mt-2 space-y-1.5 text-[11px]">
              {liveObservations
                .filter((o) => o.targetBodyId === destinationId)
                .slice(0, 2)
                .map((obs) => (
                  <div
                    key={obs.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 px-2 py-1.5 dark:border-slate-800"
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
              {liveObservations.filter((o) => o.targetBodyId === destinationId).length === 0 ? (
                <div className="rounded border border-slate-200 px-2 py-1.5 text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  Active scientific layers:{' '}
                  {getLayersForBody(destinationId)
                    .map((l) => l.title)
                    .join(' • ')}
                </div>
              ) : null}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Planetary Resource Intelligence ({resources.length})
            </h3>
            {resources.length > 0 ? (
              <div className="mt-2 space-y-2 text-xs">
                {resources.map((r) => (
                  <div
                    key={r.id}
                    className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong>{r.resourceName}</strong>
                      <span className="font-mono text-[11px]">TRL {r.trlEstimate}/9</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      {r.accessibilitySummary}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                      {r.planetaryProtectionNote}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                No operationally viable in-situ surface resources catalogued for {destBody.name}.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
