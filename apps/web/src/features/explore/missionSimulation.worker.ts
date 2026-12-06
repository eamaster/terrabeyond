import type { MissionScenario, SimulationState } from '@terrabeyond/domain';
import { runDeterministicMissionSimulation } from '@terrabeyond/mission';

export type SimulationWorkerRequest =
  | {
      type: 'run';
      runId: string;
      scenario: MissionScenario;
      maxSteps?: number;
    }
  | {
      type: 'cancel';
      runId: string;
    };

export type SimulationWorkerResponse =
  | {
      type: 'progress';
      runId: string;
      scenarioRevision: number;
      progressPct: number;
    }
  | {
      type: 'result';
      runId: string;
      state: SimulationState;
    }
  | {
      type: 'cancelled';
      runId: string;
      scenarioRevision: number;
    }
  | {
      type: 'error';
      runId: string;
      scenarioRevision: number;
      message: string;
    };

const activeControllers = new Map<string, AbortController>();

function abortAllRunsExcept(keepId?: string) {
  for (const [id, ctrl] of activeControllers.entries()) {
    if (id !== keepId) {
      ctrl.abort();
      activeControllers.delete(id);
    }
  }
}

self.onmessage = (event: MessageEvent<SimulationWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'cancel') {
    const ctrl = activeControllers.get(msg.runId);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(msg.runId);
    }
    return;
  }

  abortAllRunsExcept();
  const controller = new AbortController();
  activeControllers.set(msg.runId, controller);

  try {
    const state = runDeterministicMissionSimulation(msg.scenario, {
      maxSteps: msg.maxSteps ?? 180,
      signal: controller.signal,
      onProgress: (progressPct) => {
        if (controller.signal.aborted) return;
        const progressMsg: SimulationWorkerResponse = {
          type: 'progress',
          runId: msg.runId,
          scenarioRevision: msg.scenario.scenarioRevision,
          progressPct,
        };
        self.postMessage(progressMsg);
      },
    });

    activeControllers.delete(msg.runId);

    if (state.lifecycle === 'cancelled') {
      const cancelMsg: SimulationWorkerResponse = {
        type: 'cancelled',
        runId: msg.runId,
        scenarioRevision: msg.scenario.scenarioRevision,
      };
      self.postMessage(cancelMsg);
      return;
    }

    const doneMsg: SimulationWorkerResponse = {
      type: 'result',
      runId: msg.runId,
      state,
    };
    self.postMessage(doneMsg);
  } catch (err) {
    activeControllers.delete(msg.runId);
    const errMsg: SimulationWorkerResponse = {
      type: 'error',
      runId: msg.runId,
      scenarioRevision: msg.scenario.scenarioRevision,
      message: err instanceof Error ? err.message : 'Simulation worker execution failed',
    };
    self.postMessage(errMsg);
  }
};
