import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Maximize2 } from 'lucide-react';
import type { ScaleMode } from '@terrabeyond/visualisation';
import { simulationClock } from '../../state/simulationClock.js';
import { useObservatory } from '../../state/observatoryContext.js';

const SPEEDS = [
  { label: '1 d/s', value: 1 },
  { label: '10 d/s', value: 10 },
  { label: '30 d/s', value: 30 },
  { label: '180 d/s', value: 180 },
];

export function TimelineBar({ onToggleFullscreen }: { onToggleFullscreen: () => void }) {
  const {
    scaleMode,
    setScaleMode,
    showOrbits,
    setShowOrbits,
    showLabels,
    setShowLabels,
    rendererMode,
    setRendererMode,
    webglSupported,
  } = useObservatory();

  const [epochMs, setEpochMs] = useState(() => simulationClock.getEpochMs());
  const [playing, setPlaying] = useState(() => simulationClock.isPlaying());
  const [speed, setSpeed] = useState(() => simulationClock.getSpeedDaysPerSec());

  useEffect(() => {
    return simulationClock.subscribe(() => {
      setEpochMs(simulationClock.getEpochMs());
      setPlaying(simulationClock.isPlaying());
      setSpeed(simulationClock.getSpeedDaysPerSec());
    });
  }, []);

  const dateInputVal = new Date(epochMs).toISOString().slice(0, 10);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/95 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/95"
      data-testid="simulation-timeline"
    >
      {/* Playback + Epoch */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => simulationClock.setPlaying(!playing)}
          className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-500 dark:bg-sky-500 dark:text-slate-950"
          aria-label={playing ? 'Pause simulation' : 'Play simulation'}
          data-testid="timeline-play-pause"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={() => simulationClock.resetToNow()}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          title="Reset to current UTC time"
          aria-label="Reset epoch to current time"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Now</span>
        </button>

        <label className="sr-only" htmlFor="sim-epoch-date">
          Simulation UTC Date
        </label>
        <input
          id="sim-epoch-date"
          type="date"
          min="1700-01-01"
          max="2200-01-01"
          value={dateInputVal}
          onChange={(e) => {
            const ms = Date.parse(`${e.target.value}T00:00:00Z`);
            if (Number.isFinite(ms)) simulationClock.setEpochMs(ms);
          }}
          className="rounded border border-slate-300 bg-transparent px-2 py-1 font-mono text-[11px] dark:border-slate-700"
          data-testid="timeline-date-input"
        />

        <label className="sr-only" htmlFor="sim-speed-select">
          Simulation Speed
        </label>
        <select
          id="sim-speed-select"
          value={speed}
          onChange={(e) => simulationClock.setSpeedDaysPerSec(Number(e.target.value))}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
        >
          {SPEEDS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {/* View, Scale, Orbits, Labels */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="scale-mode-select">
          Scale Mode
        </label>
        <select
          id="scale-mode-select"
          value={scaleMode}
          onChange={(e) => setScaleMode(e.target.value as ScaleMode)}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
          data-testid="scale-mode-select"
        >
          <option value="overview">Scale: Overview</option>
          <option value="relative_size">Scale: Relative Size</option>
          <option value="physical_distance">Scale: Physical Distance</option>
        </select>

        <button
          type="button"
          onClick={() => setShowOrbits(!showOrbits)}
          aria-pressed={showOrbits}
          className={`rounded border px-2 py-1 text-[11px] ${
            showOrbits
              ? 'border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-slate-300 dark:border-slate-700'
          }`}
          data-testid="toggle-orbits"
        >
          Orbits
        </button>

        <button
          type="button"
          onClick={() => setShowLabels(!showLabels)}
          aria-pressed={showLabels}
          className={`rounded border px-2 py-1 text-[11px] ${
            showLabels
              ? 'border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          Labels
        </button>

        <div className="inline-flex overflow-hidden rounded border border-slate-300 dark:border-slate-700">
          <button
            type="button"
            disabled={!webglSupported}
            onClick={() => setRendererMode('3d')}
            className={`px-2 py-1 text-[11px] font-medium ${
              rendererMode === '3d'
                ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'disabled:opacity-40'
            }`}
          >
            3D
          </button>
          <button
            type="button"
            onClick={() => setRendererMode('2d')}
            className={`px-2 py-1 text-[11px] font-medium ${
              rendererMode === '2d'
                ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                : ''
            }`}
            data-testid="switch-2d-button"
          >
            2D
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleFullscreen}
          className="hidden rounded border border-slate-300 p-1 hover:bg-slate-100 sm:inline-flex dark:border-slate-700 dark:hover:bg-slate-800"
          aria-label="Toggle fullscreen observatory"
          title="Fullscreen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
