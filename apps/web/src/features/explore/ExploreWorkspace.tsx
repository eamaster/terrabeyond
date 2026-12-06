import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type DesignAlternative,
  type MissionScenario,
  type SimulationRunEnvelope,
  type SpacecraftSubsystem,
  SPACECRAFT_SOLVER_CONFIG,
  sha256Canonical,
} from '@terrabeyond/domain';
import {
  buildSpacecraftFromModules,
  createDefaultMissionScenario,
  createPresetSpacecraftConfiguration,
  evaluateMissionImpactAssessment,
  runDeterministicMissionSimulation,
} from '@terrabeyond/mission';
import { buildSimulationRunEnvelope } from '@terrabeyond/research';
import {
  deleteDesignAlternative,
  deleteMissionDraft,
  getLastPersistenceWarning,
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
 * Binds simulation, analysis, and reporting strictly to immutable `SimulationRunEnvelope` snapshots,
 * enforces cooperative worker cancellation / hard termination, and runs analysis off the main thread.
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
  const [completedEnvelope, setCompletedEnvelope] = useState<SimulationRunEnvelope | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [workerStatus, setWorkerStatus] = useState<string | null>(null);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<MissionDraftRecord[]>([]);
  const [alternatives, setAlternatives] = useState<DesignAlternative[]>([]);

  const workerRef = useRef<Worker | null>(null);
  const activeRunIdRef = useRef<string>('');
  const pendingSnapshotRef = useRef<MissionScenario | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const runCounterRef = useRef(0);

  const currentScenarioDigest = useMemo(() => sha256Canonical(scenario), [scenario]);
  const isOutdated =
    completedEnvelope !== null && completedEnvelope.scenarioDigest !== currentScenarioDigest;

  function clearTimeoutTimer() {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }

  function terminateWorker() {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
  }

  useEffect(() => {
    let mounted = true;
    void Promise.all([listMissionDrafts(), listDesignAlternatives()]).then(([dList, aList]) => {
      if (!mounted) return;
      setDrafts(dList);
      setAlternatives(aList);
      setPersistenceWarning(getLastPersistenceWarning());
    });
    return () => {
      mounted = false;
      clearTimeoutTimer();
      terminateWorker();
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

  function createOrReuseWorker(): Worker {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL('./missionSimulation.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onerror = (err) => {
      clearTimeoutTimer();
      activeRunIdRef.current = '';
      setIsRunning(false);
      setIsAnalyzing(false);
      setWorkerError(`Web Worker runtime error: ${err.message || 'Execution terminated'}`);
      terminateWorker();
    };
    worker.onmessageerror = () => {
      clearTimeoutTimer();
      activeRunIdRef.current = '';
      setIsRunning(false);
      setIsAnalyzing(false);
      setWorkerError('Web Worker serialization error (onmessageerror).');
    };
    workerRef.current = worker;
    return worker;
  }

  function handleRunSimulation() {
    const submittedSnapshot = structuredClone(scenario);
    runCounterRef.current += 1;
    const runId = `run-${submittedSnapshot.scenarioRevision}-${currentScenarioDigest.slice(0, 8)}-${runCounterRef.current}`;
    activeRunIdRef.current = runId;
    pendingSnapshotRef.current = submittedSnapshot;
    setIsRunning(true);
    setProgressPct(0);
    setWorkerError(null);
    setWorkerStatus(null);
    clearTimeoutTimer();

    if (typeof Worker === 'undefined') {
      const result = runDeterministicMissionSimulation(submittedSnapshot, {
        runId,
        maxSteps: SPACECRAFT_SOLVER_CONFIG.defaultSimulationMaxSteps,
      });
      if (result.lifecycle === 'completed') {
        const assessment = evaluateMissionImpactAssessment(submittedSnapshot, result);
        const datasetIds = assessment.engineeringLinks.flatMap((l) => l.supportingDatasetIds);
        const env = buildSimulationRunEnvelope(submittedSnapshot, result, datasetIds, assessment);
        setCompletedEnvelope(env);
        void saveSimulationRun(result);
      } else {
        setWorkerError(result.errors.join(' | ') || `Simulation stopped (${result.lifecycle}).`);
      }
      setIsRunning(false);
      setProgressPct(100);
      return;
    }

    let worker: Worker;
    try {
      worker = createOrReuseWorker();
    } catch (err) {
      setIsRunning(false);
      setWorkerError(
        `Failed to initialize simulation Web Worker: ${err instanceof Error ? err.message : 'Worker unsupported'}`,
      );
      return;
    }

    timeoutRef.current = window.setTimeout(() => {
      if (activeRunIdRef.current === runId) {
        activeRunIdRef.current = '';
        terminateWorker();
        setIsRunning(false);
        setIsAnalyzing(false);
        setWorkerError(
          `Simulation timed out after ${SPACECRAFT_SOLVER_CONFIG.workerTimeoutMs / 1000}s; worker terminated safely.`,
        );
      }
    }, SPACECRAFT_SOLVER_CONFIG.workerTimeoutMs);

    worker.onmessage = (evt: MessageEvent<SimulationWorkerResponse>) => {
      const msg = evt.data;
      if (msg.runId !== activeRunIdRef.current) return;

      if (msg.type === 'progress') {
        setProgressPct(msg.progressPct);
      } else if (msg.type === 'result') {
        clearTimeoutTimer();
        setIsRunning(false);
        setProgressPct(100);

        if (msg.state.lifecycle !== 'completed') {
          activeRunIdRef.current = '';
          setIsAnalyzing(false);
          setWorkerError(
            msg.state.errors.join(' | ') ||
              `Simulation ended with status "${msg.state.lifecycle}" (previous completed snapshot preserved if valid).`,
          );
          return;
        }

        const snapshot = pendingSnapshotRef.current ?? submittedSnapshot;
        const preliminaryEnvelope = buildSimulationRunEnvelope(snapshot, msg.state, [], null);
        setCompletedEnvelope(preliminaryEnvelope);
        void saveSimulationRun(msg.state).then(() =>
          setPersistenceWarning(getLastPersistenceWarning()),
        );

        // Immediately compute coupled sensitivity sweeps & contingencies off main thread under timeout guard
        setIsAnalyzing(true);
        timeoutRef.current = window.setTimeout(() => {
          if (activeRunIdRef.current === msg.runId) {
            activeRunIdRef.current = '';
            terminateWorker();
            setIsAnalyzing(false);
            setWorkerError(
              `Analysis phase timed out after ${SPACECRAFT_SOLVER_CONFIG.workerTimeoutMs / 1000}s; simulation snapshot preserved.`,
            );
          }
        }, SPACECRAFT_SOLVER_CONFIG.workerTimeoutMs);
        const analyzeReq: SimulationWorkerRequest = {
          type: 'analyze',
          runId: msg.runId,
          scenario: snapshot,
          simulation: msg.state,
        };
        worker.postMessage(analyzeReq);
      } else if (msg.type === 'analysis_result') {
        clearTimeoutTimer();
        setIsAnalyzing(false);
        activeRunIdRef.current = '';
        setCompletedEnvelope((prev) => {
          if (!prev || prev.runId !== msg.runId) return prev;
          const datasetIds = msg.assessment.engineeringLinks.flatMap((l) => l.supportingDatasetIds);
          return buildSimulationRunEnvelope(
            prev.immutableScenarioSnapshot,
            prev.simulation,
            datasetIds,
            msg.assessment,
          );
        });
      } else if (msg.type === 'cancelled') {
        clearTimeoutTimer();
        activeRunIdRef.current = '';
        setIsRunning(false);
        setIsAnalyzing(false);
        setWorkerStatus('Simulation interrupted cleanly; incomplete run discarded.');
      } else if (msg.type === 'error') {
        clearTimeoutTimer();
        activeRunIdRef.current = '';
        setIsRunning(false);
        setIsAnalyzing(false);
        setWorkerError(msg.message);
      }
    };

    const req: SimulationWorkerRequest = {
      type: 'run',
      runId,
      scenario: submittedSnapshot,
      maxSteps: SPACECRAFT_SOLVER_CONFIG.defaultSimulationMaxSteps,
    };
    worker.postMessage(req);
  }

  function handleCancelSimulation() {
    const cancelledId = activeRunIdRef.current;
    activeRunIdRef.current = '';
    clearTimeoutTimer();
    if (workerRef.current && cancelledId) {
      try {
        workerRef.current.postMessage({
          type: 'cancel',
          runId: cancelledId,
        } satisfies SimulationWorkerRequest);
      } catch {
        // Proceed to immediate hard termination below
      }
      terminateWorker();
    }
    setIsRunning(false);
    setIsAnalyzing(false);
    setWorkerStatus(
      'Simulation cancelled and worker halted cleanly. Incomplete telemetry discarded.',
    );
  }

  async function handleSaveDraft() {
    await saveMissionDraft(scenario);
    setDrafts(await listMissionDrafts());
    setPersistenceWarning(getLastPersistenceWarning());
  }

  async function handleDeleteDraft(id: string) {
    await deleteMissionDraft(id);
    setDrafts(await listMissionDrafts());
  }

  async function handleSaveAlternative(label: string, env: SimulationRunEnvelope) {
    const sim = env.simulation;
    const unsatisfiedCount = sim.constraints.filter((c) => c.state === 'unsatisfied').length;
    const unsupportedList = sim.constraints.filter((c) => c.state === 'unsupported');
    const unknownCount = sim.constraints.filter(
      (c) => c.state === 'unsupported' || c.state === 'unknown',
    ).length;

    const evaluationStatus: DesignAlternative['evaluationStatus'] =
      unsupportedList.length > 0
        ? 'unsupported'
        : unsatisfiedCount > 0
          ? 'unsatisfied'
          : unknownCount > 0
            ? 'partially_evaluated_unknowns'
            : 'feasible_within_model';

    const alt: DesignAlternative = {
      id: `alt-${env.runId}-${alternatives.length + 1}`,
      runId: env.runId,
      label,
      savedAtUtc: sim.completedAtUtc ?? new Date().toISOString(),
      scenario: env.immutableScenarioSnapshot,
      wetMassKg: sim.massBudget.wetMassTotalKg,
      propellantMassKg: sim.massBudget.propellantMassKg,
      consumablesKg: sim.consumablesBudget.totalConsumablesKg,
      totalMissionDays: sim.consumablesBudget.totalMissionDays,
      minPowerMarginW: sim.minPowerBudget.instantaneousNetPowerW,
      highestMaturityWarningLevel: 'under_development',
      unsatisfiedConstraintCount: unsatisfiedCount,
      unsupportedOrUnknownCount: unknownCount,
      evaluationStatus,
      isParetoOptimalMassVsDuration: false,
    };
    await saveDesignAlternative(alt);
    setAlternatives(await listDesignAlternatives());
    setPersistenceWarning(getLastPersistenceWarning());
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

      {persistenceWarning ? (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          {persistenceWarning}
        </div>
      ) : null}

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
          onWebglFailed={reportWebglFailed}
          onUpdateModules={handleUpdateModules}
          onLoadPreset={() => updateScenario((p) => p, true)}
          onNextStage={() => setActiveStage('simulation')}
        />
      ) : null}

      {activeStage === 'simulation' ? (
        <SimulationStage
          currentScenarioRevision={scenario.scenarioRevision}
          envelope={completedEnvelope}
          isOutdated={isOutdated}
          isRunning={isRunning}
          progressPct={progressPct}
          workerError={workerError}
          workerStatus={workerStatus}
          onRunSimulation={handleRunSimulation}
          onCancelSimulation={handleCancelSimulation}
          onNextStage={() => setActiveStage('analysis')}
        />
      ) : null}

      {activeStage === 'analysis' ? (
        <AnalysisStage
          envelope={completedEnvelope}
          isOutdated={isOutdated}
          isAnalyzing={isAnalyzing}
          alternatives={alternatives}
          onSaveAlternative={(label, env) => void handleSaveAlternative(label, env)}
          onDeleteAlternative={(id) => void handleDeleteAlternative(id)}
          onNextStage={() => setActiveStage('report')}
        />
      ) : null}

      {activeStage === 'report' ? (
        <ReportStage
          envelope={completedEnvelope}
          isOutdated={isOutdated}
          onImportScenario={(impScenario, impSim) => {
            const assessment = evaluateMissionImpactAssessment(impScenario, impSim);
            const env = buildSimulationRunEnvelope(
              impScenario,
              impSim,
              impSim.constraints.flatMap((c) => c.supportingDatasetIds),
              assessment,
            );
            setScenario(impScenario);
            setCompletedEnvelope(env);
            setActiveStage('simulation');
          }}
        />
      ) : null}
    </div>
  );
}
