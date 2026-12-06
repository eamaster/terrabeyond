import React, { Suspense, useMemo, useState } from 'react';
import {
  type MissionScenario,
  SpacecraftSubsystemCategorySchema,
  type SpacecraftSubsystem,
} from '@terrabeyond/domain';
import {
  SPACECRAFT_COMPONENTS,
  computeInternalHeatLoadW,
  computeNominalPowerDemandW,
  getComponentById,
  getComponentsByCategory,
  validateSpacecraftDependencies,
} from '@terrabeyond/mission';
import { ClassificationBadge } from '@terrabeyond/ui';
import { Spacecraft2DFallback } from '../Spacecraft2DFallback.js';

const LazySpacecraft3DViewer = React.lazy(() => import('../Spacecraft3DViewer.js'));

export interface SpacecraftStageProps {
  scenario: MissionScenario;
  rendererMode: '3d' | '2d';
  webglSupported: boolean;
  onUpdateModules: (modules: SpacecraftSubsystem[]) => void;
  onLoadPreset: () => void;
  onNextStage: () => void;
}

const STATE_BADGE: Record<string, string> = {
  satisfied_within_model: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  unsatisfied: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  unsupported: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  unknown: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  not_applicable: 'bg-slate-500/10 text-slate-500 dark:text-slate-400',
};

/** Stage 2: Interactive modular spacecraft architect, dependency checker, and 3D/2D assembly view. */
export function SpacecraftStage({
  scenario,
  rendererMode,
  webglSupported,
  onUpdateModules,
  onLoadPreset,
  onNextStage,
}: SpacecraftStageProps) {
  const [viewerMode, setViewerMode] = useState<'3d' | '2d'>(
    rendererMode === '3d' && webglSupported ? '3d' : '2d',
  );
  const [exploded, setExploded] = useState(false);
  const [selectedComponentId, setSelectedComponentId] = useState<string>(
    scenario.spacecraft.modules[0]?.componentId ?? SPACECRAFT_COMPONENTS[0]!.id,
  );
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');

  const dependencies = useMemo(() => validateSpacecraftDependencies(scenario), [scenario]);
  const nominalDemandW = useMemo(() => computeNominalPowerDemandW(scenario), [scenario]);
  const nominalHeatW = useMemo(() => computeInternalHeatLoadW(scenario), [scenario]);

  const dryMassKg = useMemo(() => {
    return scenario.spacecraft.modules.reduce((acc, m) => {
      if (!m.enabled || m.quantity <= 0) return acc;
      const def = getComponentById(m.componentId);
      return acc + (def ? def.dryMassKg * m.quantity : 0);
    }, 0);
  }, [scenario.spacecraft.modules]);

  const moduleMap = useMemo(
    () => new Map(scenario.spacecraft.modules.map((m) => [m.componentId, m])),
    [scenario.spacecraft.modules],
  );

  const selectedDef = getComponentById(selectedComponentId) ?? SPACECRAFT_COMPONENTS[0]!;

  function handleSetModuleQuantity(componentId: string, quantity: number, enabled: boolean) {
    const def = getComponentById(componentId);
    if (!def) return;
    const clampedQty = Math.max(Math.max(1, def.minCount), Math.min(def.maxCount, quantity));
    const existing = scenario.spacecraft.modules.find((m) => m.componentId === componentId);
    const nextModules = existing
      ? scenario.spacecraft.modules.map((m) =>
          m.componentId === componentId ? { ...m, quantity: clampedQty, enabled } : m,
        )
      : [...scenario.spacecraft.modules, { componentId, quantity: clampedQty, enabled }];
    onUpdateModules(nextModules);
    setSelectedComponentId(componentId);
  }

  const visibleCategories =
    activeCategoryFilter === 'all'
      ? SpacecraftSubsystemCategorySchema.options
      : SpacecraftSubsystemCategorySchema.options.filter((c) => c === activeCategoryFilter);

  return (
    <div className="space-y-6" data-testid="explore-stage-spacecraft">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Modular Catalog Builder */}
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Modular Spacecraft Builder (13 Subsystems)
            </h2>
            <button
              type="button"
              onClick={onLoadPreset}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Reset Destination Preset
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="subsystem-filter" className="text-slate-600 dark:text-slate-400">
              Category:
            </label>
            <select
              id="subsystem-filter"
              value={activeCategoryFilter}
              onChange={(e) => setActiveCategoryFilter(e.target.value)}
              className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">All 13 Subsystem Categories</option>
              {SpacecraftSubsystemCategorySchema.options.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[520px] space-y-3 overflow-y-auto pr-1">
            {visibleCategories.map((cat) => {
              const comps = getComponentsByCategory(cat);
              return (
                <div
                  key={cat}
                  className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                >
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                    {cat.replace(/_/g, ' ')}
                  </div>
                  <div className="space-y-2">
                    {comps.map((comp) => {
                      const entry = moduleMap.get(comp.id);
                      const isEnabled = Boolean(entry?.enabled);
                      const qty = entry?.quantity ?? Math.max(1, comp.minCount);
                      const isSelected = selectedComponentId === comp.id;

                      return (
                        <div
                          key={comp.id}
                          className={`rounded border p-2 text-xs transition ${
                            isSelected
                              ? 'border-cyan-500 bg-cyan-500/10'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedComponentId(comp.id)}
                              className="text-left font-medium hover:text-cyan-600 dark:hover:text-cyan-300"
                            >
                              {comp.name}
                            </button>
                            <label className="flex shrink-0 items-center gap-1 text-[11px]">
                              <input
                                type="checkbox"
                                checked={isEnabled}
                                onChange={(e) =>
                                  handleSetModuleQuantity(comp.id, qty, e.target.checked)
                                }
                                aria-label={`Enable ${comp.name}`}
                              />
                              Active
                            </label>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="font-mono">
                              {comp.dryMassKg} kg • {comp.powerDemandW} W • {comp.maturity.trlRange}
                            </span>
                            {isEnabled ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={qty <= Math.max(1, comp.minCount)}
                                  onClick={() => handleSetModuleQuantity(comp.id, qty - 1, true)}
                                  className="rounded border border-slate-300 px-1.5 py-0.5 font-mono disabled:opacity-40 dark:border-slate-700"
                                  aria-label={`Decrease quantity for ${comp.name}`}
                                >
                                  -
                                </button>
                                <span
                                  className="min-w-[1.5rem] text-center font-mono font-semibold"
                                  data-testid={`qty-${comp.id}`}
                                >
                                  ×{qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={qty >= comp.maxCount}
                                  onClick={() => handleSetModuleQuantity(comp.id, qty + 1, true)}
                                  className="rounded border border-slate-300 px-1.5 py-0.5 font-mono disabled:opacity-40 dark:border-slate-700"
                                  aria-label={`Increase quantity for ${comp.name}`}
                                >
                                  +
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Assembly Viewer + Totals + Dependency Matrix + Selected Component */}
        <section className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <dl className="flex flex-wrap gap-4 font-mono">
              <div>
                <dt className="text-[10px] uppercase text-slate-600 dark:text-slate-300">
                  Dry Mass
                </dt>
                <dd className="font-bold" data-testid="spacecraft-dry-mass">
                  {dryMassKg.toFixed(0)} kg
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-slate-600 dark:text-slate-300">
                  Nominal Demand
                </dt>
                <dd className="font-bold">{nominalDemandW.toFixed(0)} W</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-slate-600 dark:text-slate-300">
                  Internal Heat
                </dt>
                <dd className="font-bold">{nominalHeatW.toFixed(0)} W</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-slate-600 dark:text-slate-300">
                  Propulsion Isp
                </dt>
                <dd className="font-bold">
                  {scenario.spacecraft.propulsion.ispSeconds} s (
                  {scenario.spacecraft.propulsion.regime.replace(/_/g, ' ')})
                </dd>
              </div>
            </dl>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewerMode('3d')}
                disabled={!webglSupported}
                aria-pressed={viewerMode === '3d'}
                className={`rounded px-2.5 py-1 font-medium ${
                  viewerMode === '3d'
                    ? 'bg-sky-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                3D Assembly
              </button>
              <button
                type="button"
                onClick={() => setViewerMode('2d')}
                aria-pressed={viewerMode === '2d'}
                className={`rounded px-2.5 py-1 font-medium ${
                  viewerMode === '2d'
                    ? 'bg-sky-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                2D Schematic
              </button>
            </div>
          </div>

          {viewerMode === '3d' && webglSupported ? (
            <Suspense
              fallback={
                <Spacecraft2DFallback
                  spacecraft={scenario.spacecraft}
                  selectedComponentId={selectedComponentId}
                  onSelectComponent={setSelectedComponentId}
                  exploded={exploded}
                  onToggleExploded={() => setExploded((v) => !v)}
                />
              }
            >
              <LazySpacecraft3DViewer
                spacecraft={scenario.spacecraft}
                selectedComponentId={selectedComponentId}
                onSelectComponent={setSelectedComponentId}
                exploded={exploded}
                onToggleExploded={() => setExploded((v) => !v)}
              />
            </Suspense>
          ) : (
            <Spacecraft2DFallback
              spacecraft={scenario.spacecraft}
              selectedComponentId={selectedComponentId}
              onSelectComponent={setSelectedComponentId}
              exploded={exploded}
              onToggleExploded={() => setExploded((v) => !v)}
            />
          )}

          {/* Selected Component Provenance & Maturity */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">{selectedDef.name}</h3>
              <div className="flex items-center gap-1.5">
                <ClassificationBadge classification={selectedDef.classification} />
                <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                  {selectedDef.maturity.trlRange} • Conceptual Only (Not Flight Hardware)
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-slate-600 dark:text-slate-300">{selectedDef.description}</p>
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
              Human-Rated Note: {selectedDef.maturity.humanRatedNote}
            </p>
            <div className="mt-2 grid gap-2 text-[11px] text-slate-600 sm:grid-cols-2 dark:text-slate-400">
              <div>
                <strong>Uncertainty:</strong> ±
                {selectedDef.uncertainty.relativePlusMinusPct ?? 'N/A'}% (
                {selectedDef.uncertainty.distributionBasis})
              </div>
              <div>
                <strong>Source:</strong> {selectedDef.provenance.sourceName} (
                {selectedDef.provenance.attribution})
              </div>
            </div>
          </div>

          {/* Dependency Checks */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Subsystem Dependency & Regime Readiness ({dependencies.length})
              </h3>
              <button
                type="button"
                onClick={onNextStage}
                className="rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
              >
                Proceed to Simulation →
              </button>
            </div>
            <div className="mt-2 space-y-1.5">
              {dependencies.map((dep) => (
                <div
                  key={dep.id}
                  className="flex flex-col justify-between gap-1 rounded border border-slate-200 p-2 sm:flex-row sm:items-center dark:border-slate-800"
                >
                  <div>
                    <div className="font-semibold">{dep.label}</div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      {dep.marginDescription}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      STATE_BADGE[dep.state] ?? ''
                    }`}
                  >
                    {dep.state}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
