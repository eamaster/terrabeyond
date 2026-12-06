import React, { useMemo, useState } from 'react';
import type {
  DesignAlternative,
  MissionImpactAssessment,
  MissionScenario,
  SimulationState,
} from '@terrabeyond/domain';
import { compareDesignAlternatives, evaluateMissionImpactAssessment } from '@terrabeyond/mission';

export interface AnalysisStageProps {
  scenario: MissionScenario;
  simulation: SimulationState | null;
  alternatives: DesignAlternative[];
  onSaveAlternative: (label: string, sim: SimulationState) => void;
  onDeleteAlternative: (id: string) => void;
  onNextStage: () => void;
}

const STATE_BADGE: Record<string, string> = {
  satisfied_within_model: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  unsatisfied: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  unsupported: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  unknown: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  not_applicable: 'bg-slate-500/10 text-slate-500 dark:text-slate-400',
};

/**
 * Stage 4: Engineering constraint verification, observation-to-engineering evidence links,
 * sensitivity sweeps, 9 assumed contingency checks, and Pareto design trade comparison.
 */
export function AnalysisStage({
  scenario,
  simulation,
  alternatives,
  onSaveAlternative,
  onDeleteAlternative,
  onNextStage,
}: AnalysisStageProps) {
  const [altLabel, setAltLabel] = useState(`${scenario.name} Option`);

  const impact: MissionImpactAssessment | null = useMemo(() => {
    if (!simulation || simulation.samples.length === 0) return null;
    return evaluateMissionImpactAssessment(scenario, simulation);
  }, [scenario, simulation]);

  const rankedAlternatives = useMemo(() => compareDesignAlternatives(alternatives), [alternatives]);

  if (!simulation || !impact) {
    return (
      <div
        className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400"
        data-testid="explore-stage-analysis"
      >
        Run a deterministic simulation in Stage 3 first to unlock constraint verification,
        observation evidence links, sensitivity sweeps, contingencies, and Pareto trade analysis.
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="explore-stage-analysis">
      {/* Header + Save Alternative */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Design alternative label"
            value={altLabel}
            onChange={(e) => setAltLabel(e.target.value)}
            className="rounded border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs dark:border-slate-700"
          />
          <button
            type="button"
            onClick={() => onSaveAlternative(altLabel || scenario.name, simulation)}
            data-testid="save-design-alternative-btn"
            className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-sky-700 dark:hover:bg-sky-800"
          >
            Save Current Design Alternative
          </button>
        </div>
        <button
          type="button"
          onClick={onNextStage}
          className="rounded-lg border border-cyan-500/60 px-3 py-1.5 font-semibold text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300"
        >
          Research Report & Manifest →
        </button>
      </section>

      {/* Constraints + Observation Evidence Links */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900/60">
          <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Engineering Constraints ({simulation.constraints.length})
          </h3>
          {simulation.constraints.map((c) => (
            <div key={c.id} className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[11px]">{c.label}</strong>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    STATE_BADGE[c.state] ?? ''
                  }`}
                >
                  {c.state}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {c.marginDescription}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                {c.remediationHint}
              </p>
            </div>
          ))}
        </section>

        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900/60">
          <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Observation-to-Engineering Evidence Links ({impact.engineeringLinks.length})
          </h3>
          {impact.engineeringLinks.map((link) => (
            <div
              key={link.id}
              className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[11px]">{link.environmentalParameter}</strong>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    STATE_BADGE[link.state] ?? ''
                  }`}
                >
                  {link.state}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {link.requirementStatement}
              </p>
              <p className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                Next Observation: {link.recommendedObservationAction}
              </p>
              {link.supportingDatasetIds.length > 0 ? (
                <p className="mt-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                  Datasets: {link.supportingDatasetIds.join(', ')}
                </p>
              ) : null}
            </div>
          ))}
        </section>
      </div>

      {/* Sensitivity Sweeps */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Deterministic Parameter Sensitivity Sweeps (3)
        </h3>
        <div className="grid gap-4 md:grid-cols-3">
          {impact.sensitivitySweeps.map((sweep) => (
            <div
              key={sweep.parameterName}
              className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
            >
              <div className="font-semibold">
                {sweep.parameterName} ({sweep.unit})
              </div>
              <p className="mt-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                {sweep.decisionFlipNote}
              </p>
              <table className="mt-2 w-full font-mono text-[10px]">
                <thead>
                  <tr className="border-b border-slate-200 text-left dark:border-slate-800">
                    <th className="py-1">{sweep.unit}</th>
                    <th className="py-1">Wet (t)</th>
                    <th className="py-1">Pwr (W)</th>
                    <th className="py-1">Pass</th>
                  </tr>
                </thead>
                <tbody>
                  {sweep.points.map((pt) => (
                    <tr
                      key={pt.inputValue}
                      className="border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <td className="py-1">{pt.inputValue}</td>
                      <td className="py-1">
                        {pt.wetMassKg !== null ? (pt.wetMassKg / 1000).toFixed(1) : 'N/A'}
                      </td>
                      <td className="py-1">{pt.minPowerMarginW.toFixed(0)}</td>
                      <td className="py-1">{pt.feasibleInModel ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      {/* 9 Assumed Contingency Matrix */}
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Off-Nominal Assumed Contingency Matrix (9 Cases)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
                <th className="py-1.5 pr-3">Contingency Case</th>
                <th className="py-1.5 pr-3">Assumed Condition (Disclosure)</th>
                <th className="py-1.5 pr-3">Power Margin</th>
                <th className="py-1.5 pr-3">Wet Delta</th>
                <th className="py-1.5">State</th>
              </tr>
            </thead>
            <tbody>
              {impact.contingencyResults.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-1.5 pr-3 font-medium">{c.label}</td>
                  <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-300">
                    {c.assumptionDisclosure}
                  </td>
                  <td className="py-1.5 pr-3 font-mono">{c.powerMarginW.toFixed(0)} W</td>
                  <td className="py-1.5 pr-3 font-mono">
                    {c.wetMassDeltaKg !== null ? `${c.wetMassDeltaKg.toFixed(0)} kg` : 'N/A'}
                  </td>
                  <td className="py-1.5">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        STATE_BADGE[c.state] ?? ''
                      }`}
                    >
                      {c.state}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Design Alternatives Pareto Table */}
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Saved Design Alternatives & Pareto Mass-Duration Front ({rankedAlternatives.length})
        </h3>
        {rankedAlternatives.length === 0 ? (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Save 2+ design alternatives above to compare wet mass vs mission duration tradeoffs.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <th className="py-1.5 pr-3">Label</th>
                  <th className="py-1.5 pr-3">Duration</th>
                  <th className="py-1.5 pr-3">Wet Mass</th>
                  <th className="py-1.5 pr-3">Consumables</th>
                  <th className="py-1.5 pr-3">Min Power</th>
                  <th className="py-1.5 pr-3">Pareto</th>
                  <th className="py-1.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {rankedAlternatives.map((alt) => (
                  <tr key={alt.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-1.5 pr-3 font-sans font-medium">{alt.label}</td>
                    <td className="py-1.5 pr-3">{alt.totalMissionDays.toFixed(0)} d</td>
                    <td className="py-1.5 pr-3">
                      {alt.wetMassKg !== null ? `${(alt.wetMassKg / 1000).toFixed(1)} t` : 'N/A'}
                    </td>
                    <td className="py-1.5 pr-3">{alt.consumablesKg.toFixed(0)} kg</td>
                    <td className="py-1.5 pr-3">{alt.minPowerMarginW.toFixed(0)} W</td>
                    <td className="py-1.5 pr-3">
                      {alt.isParetoOptimalMassVsDuration ? (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          Pareto Optimal
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-1.5">
                      <button
                        type="button"
                        onClick={() => onDeleteAlternative(alt.id)}
                        className="text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
