import React, { useMemo, useState } from 'react';
import type {
  MissionScenario,
  ReproducibleSimulationManifest,
  SimulationState,
} from '@terrabeyond/domain';
import { MODEL_CREDIBILITY_RECORDS } from '@terrabeyond/mission';
import {
  buildSimulationManifest,
  exportSimulationManifestJson,
  exportSimulationReportMarkdown,
  exportSimulationSamplesCsv,
  validateImportedSimulationManifest,
} from '@terrabeyond/research';

export interface ReportStageProps {
  scenario: MissionScenario;
  simulation: SimulationState | null;
  onImportScenario: (scenario: MissionScenario, simulation: SimulationState) => void;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Stage 5: NASA-STD-7009B aligned model credibility records, reproducible manifest export
 * (JSON/CSV/Markdown), and security-validated untrusted JSON manifest importer.
 */
export function ReportStage({ scenario, simulation, onImportScenario }: ReportStageProps) {
  const [importJson, setImportJson] = useState('');
  const [importStatus, setImportStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const manifest: ReproducibleSimulationManifest | null = useMemo(() => {
    if (!simulation || simulation.samples.length === 0) return null;
    const datasetIds = simulation.constraints.flatMap((c) => c.supportingDatasetIds);
    return buildSimulationManifest(scenario, simulation, datasetIds);
  }, [scenario, simulation]);

  function handleValidateAndLoad() {
    const res = validateImportedSimulationManifest(importJson);
    if (!res.ok) {
      setImportStatus({
        ok: false,
        message: `Rejected manifest: ${res.errors.join(' | ')}`,
      });
      return;
    }
    if (!res.hashVerified) {
      setImportStatus({
        ok: false,
        message: `Rejected manifest: deterministicContentHash verification failed (payload altered or forged).`,
      });
      return;
    }
    onImportScenario(res.manifest.scenarioSnapshot, res.manifest.simulationResultSnapshot);
    setImportStatus({
      ok: true,
      message: `Manifest verified cleanly (content hash ${res.manifest.deterministicContentHash}). Loaded into Explore workflow.`,
    });
  }

  return (
    <div className="space-y-6" data-testid="explore-stage-report">
      {/* Reproducible Export Panel */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Reproducible Simulation Manifest & Telemetry Exports
        </h2>

        {manifest && simulation ? (
          <>
            <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3 font-mono text-[11px] sm:grid-cols-4 dark:border-slate-800">
              <div>
                <dt className="text-slate-600 dark:text-slate-300">Engine / Catalog</dt>
                <dd className="font-bold">
                  v{manifest.engineVersion} / v{manifest.catalogVersion}
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 dark:text-slate-300">Content Hash</dt>
                <dd className="font-bold" data-testid="manifest-content-hash">
                  {manifest.deterministicContentHash}
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 dark:text-slate-300">Units & Time</dt>
                <dd className="font-bold">SI / {manifest.timeSystem}</dd>
              </div>
              <div>
                <dt className="text-slate-600 dark:text-slate-300">Telemetry Rows</dt>
                <dd className="font-bold">{simulation.samples.length}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="download-manifest-json-btn"
                onClick={() =>
                  triggerDownload(
                    `${scenario.id}-manifest-v3.json`,
                    exportSimulationManifestJson(manifest),
                    'application/json',
                  )
                }
                className="rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-800"
              >
                Download Manifest JSON
              </button>
              <button
                type="button"
                data-testid="download-samples-csv-btn"
                onClick={() =>
                  triggerDownload(
                    `${scenario.id}-telemetry.csv`,
                    exportSimulationSamplesCsv(simulation),
                    'text/csv',
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Download Telemetry CSV
              </button>
              <button
                type="button"
                data-testid="download-report-md-btn"
                onClick={() =>
                  triggerDownload(
                    `${scenario.id}-engineering-report.md`,
                    exportSimulationReportMarkdown(manifest),
                    'text/markdown',
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Download Markdown Report
              </button>
            </div>
          </>
        ) : (
          <p className="text-amber-700 dark:text-amber-300">
            Run Stage 3 simulation first to generate a signed reproducible manifest for download.
          </p>
        )}
      </section>

      {/* Import Validator */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Validate & Import External Simulation Manifest (512 KB Limit)
        </h3>
        <textarea
          rows={4}
          value={importJson}
          onChange={(e) => setImportJson(e.target.value)}
          placeholder="Paste a terrabeyond-mission-simulation-v3 JSON manifest here to validate schema, depth, catalog IDs, and content hash..."
          aria-label="Paste simulation manifest JSON"
          className="w-full rounded border border-slate-300 bg-transparent p-2 font-mono text-[11px] dark:border-slate-700"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleValidateAndLoad}
            className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white dark:bg-sky-700"
          >
            Validate & Load Manifest
          </button>
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Upload manifest JSON file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') setImportJson(reader.result);
              };
              reader.readAsText(file);
            }}
            className="text-[11px]"
          />
        </div>
        {importStatus ? (
          <div
            role="status"
            className={`rounded border p-2 text-[11px] ${
              importStatus.ok
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
            }`}
          >
            {importStatus.message}
          </div>
        ) : null}
      </section>

      {/* NASA-STD-7009B Aligned Model Credibility Records */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
        <h3 className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Model Credibility Records (NASA-STD-7009B Aligned Documentation)
        </h3>
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          Disclosure: Formal status is <code>unaccredited_open_source_research_software</code> —
          conceptual research platform only, never flight-certified engineering.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {MODEL_CREDIBILITY_RECORDS.map((rec) => (
            <div
              key={rec.modelId}
              className="space-y-1 rounded border border-slate-200 p-3 dark:border-slate-800"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="font-mono text-[11px]">{rec.modelId}</strong>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                  {rec.verificationStatus}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{rec.intendedUse}</p>
              <p className="text-[10px] text-slate-600 dark:text-slate-300">
                <strong>Domain:</strong> {rec.validityDomain}
              </p>
              <p className="text-[10px] text-slate-600 dark:text-slate-300">
                <strong>Limits:</strong> {rec.knownLimitations.join(' ')}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
