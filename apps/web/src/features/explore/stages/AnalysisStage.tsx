import React, { useMemo, useState } from 'react';
import type { DesignAlternative, SimulationRunEnvelope } from '@terrabeyond/domain';
import { compareDesignAlternatives } from '@terrabeyond/mission';
import { FEASIBILITY_STATE_BADGE } from './statusStyles.js';

export interface AnalysisStageProps {
  envelope: SimulationRunEnvelope | null;
  isOutdated: boolean;
  isAnalyzing: boolean;
  alternatives: DesignAlternative[];
  onSaveAlternative: (label: string, envelope: SimulationRunEnvelope) => void;
  onDeleteAlternative: (id: string) => void;
  onNextStage: () => void;
}

/**
 * Stage 4: Engineering constraint verification, worker-computed sensitivity sweeps,
 * off-nominal contingencies, and Pareto design comparison bound to the immutable `SimulationRunEnvelope`.
 */
export function AnalysisStage({
  envelope,
  isOutdated,
  isAnalyzing,
  alternatives,
  onSaveAlternative,
  onDeleteAlternative,
  onNextStage,
}: AnalysisStageProps) {
  const [altLabel, setAltLabel] = useState('Baseline Option');
  const rankedAlternatives = useMemo(() => compareDesignAlternatives(alternatives), [alternatives]);

  if (!envelope || envelope.simulation.lifecycle !== 'completed') {
    return (
      <div
        className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
        data-testid="explore-stage-analysis"
      >
        Complete a deterministic simulation in Stage 3 to inspect engineering constraints,
        off-thread sensitivity sweeps, contingencies, and design alternatives.
      </div>
    );
  }

  const simulation = envelope.simulation;
  const impact = envelope.impactAssessment;

  return (
    <div className="space-y-6" data-testid="explore-stage-analysis">
      {isOutdated ? (
        <div
          role="status"
          className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
        >
          Analysis below reflects completed immutable run <code>{envelope.runId}</code> (rev{' '}
          {envelope.scenarioRevision}); current scenario edits require re-running Stage 3.
        </div>
      ) : null}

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
            onClick={() =>
              onSaveAlternative(
                altLabel.trim() || `${envelope.immutableScenarioSnapshot.name}`,
                envelope,
              )
            }
            data-testid="save-design-alternative-btn"
            className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-sky-700 dark:hover:bg-sky-800"
          >
            Save Completed Design Alternative
          </button>
        </div>
        <button
          type="button"
          onClick={onNextStage}
          className="rounded-lg border border-sky-600 px-3 py-1.5 font-semibold text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
        >
          Research Report & Manifest →
        </button>
      </section>

      {/* Constraints + Worker-computed Evidence Links */}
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
                    FEASIBILITY_STATE_BADGE[c.state]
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
            Observation-to-Engineering Evidence Links (
            {impact ? impact.engineeringLinks.length : isAnalyzing ? 'computing...' : 0})
          </h3>
          {isAnalyzing && !impact ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Computing observation links, coupled sweeps, and contingency matrix inside Web
              Worker...
            </p>
          ) : impact ? (
            impact.engineeringLinks.map((link) => (
              <div
                key={link.id}
                className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[11px]">{link.environmentalParameter}</strong>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      FEASIBILITY_STATE_BADGE[link.state]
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
                <p className="mt-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                  Basis: {link.evidenceRelationship.replace(/_/g, ' ')} — {link.validityLimitations}
                </p>
              </div>
            ))
          ) : null}
        </section>
      </div>

      {impact ? (
        <>
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Worker-Computed Sensitivity Sweeps (Component Coupling vs Environment vs Orbit)
            </h3>
            <div className="grid gap-4 md:grid-cols-3">
              {impact.sensitivitySweeps.map((sweep) => (
                <div
                  key={sweep.parameterName}
                  className="rounded border border-slate-200 p-2.5 dark:border-slate-800"
                >
                  <div className="font-semibold">{sweep.parameterName}</div>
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
                          <td className="py-1">
                            {pt.feasibleInModel
                              ? pt.hasUnknownOperationalConstraints
                                ? 'Model*'
                                : 'Yes'
                              : 'No'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-slate-600 dark:text-slate-300">
              * <code>Model*</code> indicates mass/power/thermal pass within model while operational
              constraints (such as communications link receiver G/T) remain <code>unknown</code>.
            </p>
          </section>

          <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Off-Nominal Assumed Contingency Matrix (9 Cases)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    <th className="py-1.5 pr-3">Contingency Case</th>
                    <th className="py-1.5 pr-3">Assumed Condition</th>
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
                            FEASIBILITY_STATE_BADGE[c.state]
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
        </>
      ) : null}

      {/* Saved Design Alternatives */}
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Saved Design Alternatives & Trade Comparison ({rankedAlternatives.length})
        </h3>
        {rankedAlternatives.length === 0 ? (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Save at least 2 completed designs above to evaluate Pareto non-dominance across wet mass
            vs duration.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <th className="py-1.5 pr-3">Label</th>
                  <th className="py-1.5 pr-3">Duration</th>
                  <th className="py-1.5 pr-3">Wet Mass</th>
                  <th className="py-1.5 pr-3">Status</th>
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
                    <td className="py-1.5 pr-3 font-sans text-[10px]">
                      {alt.evaluationStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="py-1.5 pr-3">
                      {alt.isParetoOptimalMassVsDuration ? (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          Pareto Non-Dominated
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
