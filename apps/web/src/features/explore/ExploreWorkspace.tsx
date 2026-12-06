import React, { useEffect, useRef, useState } from 'react';
import type {
  DesignAlternative,
  MissionScenario,
  SimulationState,
  SpacecraftSubsystem,
} from '@terrabeyond/domain';
import {
  buildSpacecraftFromModules,
  createDefaultMissionScenario,
  createPresetSpacecraftConfiguration,
  runDeterministicMissionSimulation,
} from '@terrabeyond/mission';
import {
  deleteDesignAlternative,
  deleteMissionDraft,
  listDesignAlternatives,
  listMissionDrafts,
  type MissionDraftRecord,
  saveDesignAlternative,
  saveMissionDraft,
  saveSimulationRun,
} from '../../services/storage.js';
import { useObservatory } from '../../state/observatoryContext.js';
import type {
  SimulationWorkerRequest,
  SimulationWorkerResponse,
} from './missionSimulation.worker.js';
import { AnalysisStage } from './stages/AnalysisStage.js';
import { MissionStage } from './stages/MissionStage.js';
import { ReportStage } from './stages/ReportStage.js';
import { SimulationStage } from './stages/SimulationStage.js';
import { SpacecraftStage } from './stages/SpacecraftStage.js';

type ExploreStageId = 'mission' | 'spacecraft' | 'simulation' | 'analysis' | 'report';

const STAGES: Array<{ id: ExploreStageId; label: string; step: number }> = [
  { id: 'mission', label: 'Mission', step: 1 },
  { id: 'spacecraft', label: 'Spacecraft', step: 2 },
  { id: 'simulation', label: 'Simulation', step: 3 },
  { id: 'analysis', label: 'Analysis', step: 4 },
  { id: 'report', label: 'Research Report', step: 5 },
];

/**
 * Unified 5-stage Observation-Driven Spacecraft Engineering & Mission Research Workspace.
 * Coordinates a single canonical `MissionScenario`, IndexedDB v3 persistence, and Web Worker execution.
 */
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

  const [activeStage, setActiveStage] = useState<ExploreStageId>('mission');
  const [scenario, setScenario] = useState<MissionScenario>(() =>
    createDefaultMissionScenario(initialDest, 'crewed_surface'),
  );
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [drafts, setDrafts] = useState<MissionDraftRecord[]>([]);
  const [alternatives, setAlternatives] = useState<DesignAlternative[]>([]);

  const workerRef = useRef<Worker | null>(null);
  const activeRunIdRef = useRef<string>('');
  const runCounterRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    void Promise.all([listMissionDrafts(), listDesignAlternatives()]).then(([dList, aList]) => {
      if (!mounted) return;
      setDrafts(dList);
      setAlternatives(aList);
    });
    return () => {
      mounted = false;
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  function updateScenario(updater: (prev: MissionScenario) => MissionScenario, syncPreset = false) {
    setScenario((prev) => {
      const updated = updater(prev);
      const nextSpacecraft = syncPreset
        ? createPresetSpacecraftConfiguration(updated.destinationBodyId, updated.missionClass)
        : updated.spacecraft;
      return {
        ...updated,
        spacecraft: nextSpacecraft,
        scenarioRevision: prev.scenarioRevision + 1,
      };
    });
  }

  function handleUpdateModules(modules: SpacecraftSubsystem[]) {
    setScenario((prev) => ({
      ...prev,
      spacecraft: buildSpacecraftFromModules(prev.spacecraft.id, prev.spacecraft.name, modules),
      scenarioRevision: prev.scenarioRevision + 1,
    }));
  }

  function handleRunSimulation() {
    runCounterRef.current += 1;
    const runId = `run-${scenario.scenarioRevision}-${runCounterRef.current}`;
    activeRunIdRef.current = runId;
    setIsRunning(true);
    setProgressPct(0);

    if (typeof Worker === 'undefined') {
      const result = runDeterministicMissionSimulation(scenario, { maxSteps: 180 });
      setSimulation(result);
      setIsRunning(false);
      setProgressPct(100);
      void saveSimulationRun(result);
      return;
    }

    if (!workerRef.current) {
      workerRef.current = new Worker(new URL('./missionSimulation.worker.ts', import.meta.url), {
        type: 'module',
      });
    }

    const worker = workerRef.current;
    worker.onmessage = (evt: MessageEvent<SimulationWorkerResponse>) => {
      const msg = evt.data;
      if (msg.runId !== activeRunIdRef.current) return;

      if (msg.type === 'progress') {
        setProgressPct(msg.progressPct);
      } else if (msg.type === 'result') {
        setSimulation(msg.state);
        setIsRunning(false);
        setProgressPct(100);
        void saveSimulationRun(msg.state);
      } else if (msg.type === 'cancelled' || msg.type === 'error') {
        setIsRunning(false);
      }
    };

    const req: SimulationWorkerRequest = {
      type: 'run',
      runId,
      scenario,
      maxSteps: 180,
    };
    worker.postMessage(req);
  }

  function handleCancelSimulation() {
    const cancelledRunId = activeRunIdRef.current;
    activeRunIdRef.current = '';
    if (workerRef.current && cancelledRunId) {
      const req: SimulationWorkerRequest = {
        type: 'cancel',
        runId: cancelledRunId,
      };
      workerRef.current.postMessage(req);
    }
    setIsRunning(false);
  }

  async function handleSaveDraft() {
    await saveMissionDraft(scenario);
    setDrafts(await listMissionDrafts());
  }

  async function handleDeleteDraft(id: string) {
    await deleteMissionDraft(id);
    setDrafts(await listMissionDrafts());
  }

  async function handleSaveAlternative(label: string, sim: SimulationState) {
    const unsatisfiedCount = sim.constraints.filter((c) => c.state === 'unsatisfied').length;
    const unsupportedCount = sim.constraints.filter(
      (c) => c.state === 'unsupported' || c.state === 'unknown',
    ).length;

    const alt: DesignAlternative = {
      id: `alt-${scenario.scenarioRevision}-${alternatives.length + 1}`,
      label,
      savedAtUtc: sim.completedAtUtc ?? new Date().toISOString(),
      scenario,
      wetMassKg: sim.massBudget.wetMassTotalKg,
      propellantMassKg: sim.massBudget.propellantMassKg,
      consumablesKg: sim.consumablesBudget.totalConsumablesKg,
      totalMissionDays: sim.consumablesBudget.totalMissionDays,
      minPowerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      highestMaturityWarningLevel: 'under_development',
      unsatisfiedConstraintCount: unsatisfiedCount,
      unsupportedOrUnknownCount: unsupportedCount,
      isParetoOptimalMassVsDuration: false,
    };
    await saveDesignAlternative(alt);
    setAlternatives(await listDesignAlternatives());
  }

  async function handleDeleteAlternative(id: string) {
    await deleteDesignAlternative(id);
    setAlternatives(await listDesignAlternatives());
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
            Observation-Driven Spacecraft Engineering & Mission Laboratory
          </span>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Explore Future Missions</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Conceptual spacecraft design, systems mass/power/thermal coupling, deterministic mission
            simulation, and observation-to-engineering traceability.
          </p>
        </div>

        <nav aria-label="Explore workflow stages" className="flex flex-wrap gap-1.5">
          {STAGES.map((st) => {
            const active = activeStage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setActiveStage(st.id)}
                data-testid={`explore-tab-${st.id}`}
                aria-current={active ? 'step' : undefined}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-sky-700 text-white shadow-sm'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {st.step}. {st.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeStage === 'mission' ? (
        <MissionStage
          scenario={scenario}
          rendererMode={rendererMode}
          webglSupported={webglSupported}
          liveObservations={liveObservations}
          drafts={drafts}
          onSelectBody={selectBody}
          onReportWebglFailed={reportWebglFailed}
          onChangeScenario={updateScenario}
          onSaveDraft={() => void handleSaveDraft()}
          onLoadDraft={(draft) => setScenario(draft.scenario)}
          onDeleteDraft={(id) => void handleDeleteDraft(id)}
          onNextStage={() => setActiveStage('spacecraft')}
        />
      ) : null}

      {activeStage === 'spacecraft' ? (
        <SpacecraftStage
          scenario={scenario}
          rendererMode={rendererMode}
          webglSupported={webglSupported}
          onUpdateModules={handleUpdateModules}
          onLoadPreset={() => updateScenario((p) => p, true)}
          onNextStage={() => setActiveStage('simulation')}
        />
      ) : null}

      {activeStage === 'simulation' ? (
        <SimulationStage
          scenario={scenario}
          simulation={simulation}
          isRunning={isRunning}
          progressPct={progressPct}
          onRunSimulation={handleRunSimulation}
          onCancelSimulation={handleCancelSimulation}
          onNextStage={() => setActiveStage('analysis')}
        />
      ) : null}

      {activeStage === 'analysis' ? (
        <AnalysisStage
          scenario={scenario}
          simulation={simulation}
          alternatives={alternatives}
          onSaveAlternative={(label, sim) => void handleSaveAlternative(label, sim)}
          onDeleteAlternative={(id) => void handleDeleteAlternative(id)}
          onNextStage={() => setActiveStage('report')}
        />
      ) : null}

      {activeStage === 'report' ? (
        <ReportStage
          scenario={scenario}
          simulation={simulation}
          onImportScenario={(impScenario, impSim) => {
            setScenario(impScenario);
            setSimulation(impSim);
            setActiveStage('simulation');
          }}
        />
      ) : null}
    </div>
  );
}
