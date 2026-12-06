import React, { useEffect, useState } from 'react';
import { formatLightTime, type MissionScenario, type SimulationState } from '@terrabeyond/domain';

export interface SimulationStageProps {
  scenario: MissionScenario;
  simulation: SimulationState | null;
  isRunning: boolean;
  progressPct: number;
  onRunSimulation: () => void;
  onCancelSimulation: () => void;
  onNextStage: () => void;
}

const LIFECYCLE_COLORS: Record<string, string> = {
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  running: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  cancelled: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  failed: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  invalid: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  outdated: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
};

/**
 * Stage 3: Web Worker deterministic simulation runner, phase telemetry & SVG trajectory playback.
 * Performs ZERO API or network requests during execution or playback scrubbing.
 */
export function SimulationStage({
  scenario,
  simulation,
  isRunning,
  progressPct,
  onRunSimulation,
  onCancelSimulation,
  onNextStage,
}: SimulationStageProps) {
  const [cursorIndex, setCursorIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);

  const sampleCount = simulation?.samples.length ?? 0;
  const clampedCursor = sampleCount > 0 ? Math.min(cursorIndex, sampleCount - 1) : 0;
  const currentSample = simulation?.samples[clampedCursor] ?? null;
  const isStale = simulation !== null && simulation.scenarioRevision !== scenario.scenarioRevision;

  useEffect(() => {
    if (!isPlaying || sampleCount <= 1) return;
    const intervalMs = Math.max(40, Math.round(180 / speedMultiplier));
    const timer = window.setInterval(() => {
      setCursorIndex((prev) => {
        if (prev + 1 >= sampleCount) {
          setIsPlaying(false);
          return sampleCount - 1;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, sampleCount, speedMultiplier]);

  const maxAuExtent =
    simulation && simulation.samples.length > 0
      ? Math.max(
          1.8,
          ...simulation.samples.map((s) =>
            Math.max(Math.abs(s.positionEclipticAu.x), Math.abs(s.positionEclipticAu.y)),
          ),
        ) * 1.15
      : 2.0;

  const scaleToSvg = (coordAu: number) => 150 + (coordAu / maxAuExtent) * 125;

  const polylinePoints = simulation
    ? simulation.samples
        .map(
          (s) =>
            `${scaleToSvg(s.positionEclipticAu.x).toFixed(1)},${(
              300 - scaleToSvg(s.positionEclipticAu.y)
            ).toFixed(1)}`,
        )
        .join(' ')
    : '';

  return (
    <div className="space-y-6" data-testid="explore-stage-simulation">
      {/* Control Header */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRunSimulation}
            disabled={isRunning}
            data-testid="run-simulation-btn"
            className="rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            {isRunning
              ? `Simulating (${progressPct}%)...`
              : `Run Deterministic Simulation (rev ${scenario.scenarioRevision})`}
          </button>
          {isRunning ? (
            <button
              type="button"
              onClick={onCancelSimulation}
              className="rounded-lg border border-rose-500/60 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
            >
              Cancel Worker
            </button>
          ) : null}
          {simulation ? (
            <span
              className={`rounded px-2.5 py-1 font-mono text-[11px] font-semibold ${
                isStale ? LIFECYCLE_COLORS.outdated : (LIFECYCLE_COLORS[simulation.lifecycle] ?? '')
              }`}
              data-testid="simulation-lifecycle-badge"
            >
              {isStale
                ? `outdated (built rev ${simulation.scenarioRevision}, current rev ${scenario.scenarioRevision})`
                : `${simulation.lifecycle} • seed ${simulation.deterministicSeed}`}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-600 dark:text-slate-300">
            Zero external API calls during simulation & playback
          </span>
          <button
            type="button"
            onClick={onNextStage}
            disabled={!simulation}
            className="rounded-lg border border-cyan-500/60 px-3 py-1.5 text-xs font-semibold text-cyan-700 hover:bg-cyan-500/10 disabled:opacity-40 dark:text-cyan-300"
          >
            Inspect Analysis →
          </button>
        </div>
      </section>

      {simulation && simulation.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/50 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200"
        >
          <strong>Simulation Warning / Solver Errors:</strong> {simulation.errors.join(' | ')}
        </div>
      ) : null}

      {simulation && simulation.samples.length > 0 && currentSample ? (
        <>
          {/* Timeline Playback Controls */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursorIndex(0);
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1 dark:border-slate-700"
                >
                  Rewind
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  data-testid="simulation-play-toggle"
                  className="rounded bg-slate-900 px-3 py-1 font-semibold text-white dark:bg-sky-700"
                >
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursorIndex((c) => Math.max(0, c - 1));
                  }}
                  className="rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-700"
                >
                  -1 Step
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursorIndex((c) => Math.min(sampleCount - 1, c + 1));
                  }}
                  className="rounded border border-slate-300 px-2 py-1 font-mono dark:border-slate-700"
                >
                  +1 Step
                </button>
                <select
                  aria-label="Playback speed"
                  value={speedMultiplier}
                  onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value={1}>1x</option>
                  <option value={4}>4x</option>
                  <option value={10}>10x</option>
                </select>
              </div>
              <div className="font-mono text-[11px]" data-testid="simulation-epoch-readout">
                Step {currentSample.stepIndex}/{sampleCount - 1} •{' '}
                {currentSample.epochUtc.slice(0, 10)} (T+{currentSample.elapsedDays.toFixed(1)}d / -
                {currentSample.remainingDays.toFixed(1)}d)
              </div>
            </div>

            <label className="block">
              <span className="sr-only">Simulation timeline scrubber</span>
              <input
                type="range"
                min={0}
                max={sampleCount - 1}
                value={clampedCursor}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCursorIndex(Number(e.target.value));
                }}
                data-testid="simulation-scrubber"
                className="w-full accent-cyan-500"
              />
            </label>
          </section>

          {/* 2D Heliocentric Playback + Synchronized Telemetry */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-200 bg-slate-950 p-4 text-slate-100 lg:col-span-5 dark:border-slate-800">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
                Ecliptic J2000 Trajectory Playback (AU)
              </h3>
              <svg
                viewBox="0 0 300 300"
                role="img"
                aria-label="Deterministic simulation ecliptic trajectory plot"
                className="w-full rounded-lg border border-slate-800 bg-slate-900"
              >
                <circle
                  cx={150}
                  cy={150}
                  r={(1.0 / maxAuExtent) * 125}
                  fill="none"
                  stroke="#3b82f6"
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
                <circle cx={150} cy={150} r={5} fill="#fbbf24" />
                {polylinePoints ? (
                  <polyline
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="1.8"
                    points={polylinePoints}
                  />
                ) : null}
                <circle
                  cx={scaleToSvg(currentSample.positionEclipticAu.x)}
                  cy={300 - scaleToSvg(currentSample.positionEclipticAu.y)}
                  r={5.5}
                  fill="#f97316"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              </svg>
            </section>

            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900/60">
              <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Synchronized Subsystem Telemetry ({currentSample.phaseId.replace(/_/g, ' ')})
              </h3>
              <dl className="grid grid-cols-2 gap-3 font-mono text-[11px] sm:grid-cols-3">
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Solar Distance</dt>
                  <dd className="font-bold">
                    {currentSample.heliocentricDistanceAu.toFixed(3)} AU
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Earth Distance</dt>
                  <dd className="font-bold">
                    {(currentSample.earthDistanceKm / 1e6).toFixed(2)} M km
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">1-Way Light Time</dt>
                  <dd className="font-bold">{formatLightTime(currentSample.oneWayLightTimeSec)}</dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Power Gen / Demand</dt>
                  <dd className="font-bold">
                    {currentSample.powerGeneratedW.toFixed(0)} /{' '}
                    {currentSample.powerDemandW.toFixed(0)} W
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Battery SoC</dt>
                  <dd className="font-bold">
                    {(currentSample.batterySocWh / 1000).toFixed(1)} kWh
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Spacecraft Mass</dt>
                  <dd className="font-bold">
                    {(currentSample.remainingSpacecraftMassKg / 1000).toFixed(2)} t
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Remaining Consumables</dt>
                  <dd className="font-bold">
                    {currentSample.remainingConsumablesKg.toFixed(0)} kg
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Cumulative GCR</dt>
                  <dd className="font-bold">
                    {currentSample.cumulativeGcrSv !== null
                      ? `${currentSample.cumulativeGcrSv.toFixed(3)} Sv`
                      : 'N/A / Unknown'}
                  </dd>
                </div>
                <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                  <dt className="text-slate-600 dark:text-slate-300">Mass Residual</dt>
                  <dd className="font-bold">
                    {simulation.massBudget.conservationResidualKg !== null
                      ? `${simulation.massBudget.conservationResidualKg.toExponential(1)} kg`
                      : 'Incomplete'}
                  </dd>
                </div>
              </dl>

              <div className="pt-2">
                <h4 className="mb-1 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                  Mission Phases ({simulation.phases.length}) & Events ({simulation.events.length})
                </h4>
                <div className="max-h-36 space-y-1 overflow-y-auto text-[11px]">
                  {simulation.phases.map((p) => (
                    <div
                      key={`${p.id}-${p.startDay}`}
                      className={`flex justify-between rounded px-2 py-1 ${
                        p.id === currentSample.phaseId
                          ? 'bg-cyan-500/15 font-semibold text-cyan-800 dark:text-cyan-200'
                          : 'bg-slate-100 dark:bg-slate-800/50'
                      }`}
                    >
                      <span>{p.label}</span>
                      <span className="font-mono">
                        T+{p.startDay.toFixed(1)}..{p.endDay.toFixed(1)}d
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">
          Click <strong>Run Deterministic Simulation</strong> above to compute trajectory, mass,
          power, thermal, consumables, and timeline samples inside the offline Web Worker.
        </div>
      )}
    </div>
  );
}
