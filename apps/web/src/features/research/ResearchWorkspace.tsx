import { useEffect, useMemo, useState } from 'react';
import {
  ALL_CELESTIAL_BODIES,
  ENGINE_VERSION,
  getLayersForBody,
  type ScientificDataset,
} from '@terrabeyond/domain';
import {
  COMPARISON_METRICS,
  compareCelestialBodies,
  exportResearchPackage,
  type ExportFormat,
} from '@terrabeyond/research';
import { CURATED_DATASETS, PROVIDER_CAPABILITIES } from '@terrabeyond/providers';
import { ClassificationBadge, FreshnessBadge, formatQuantifiedValueText } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { simulationClock } from '../../state/simulationClock.js';
import { resolvePublicAssetUrl } from '../../services/assetUrl.js';
import { fetchScientificDatasets } from '../../services/apiClient.js';
import {
  clearOfflineCaches,
  deleteResearchNote,
  deleteSavedObservation,
  estimateStorageUsage,
  listResearchNotes,
  listSavedObservations,
  saveResearchNote,
  type ResearchNoteRecord,
  type SavedObservationRecord,
} from '../../services/storage.js';

export function ResearchWorkspace() {
  const { selectedBodyId, comparisonBodyIds, setComparisonBodyIds, liveObservations } =
    useObservatory();

  const [query, setQuery] = useState('');
  const [filterBody, setFilterBody] = useState<string>(
    selectedBodyId === 'sun' ? '' : selectedBodyId,
  );
  const [searchState, setSearchState] = useState<{
    status: string;
    notice: string | null;
    totalLiveHits: number | null;
    datasets: ScientificDataset[];
  }>({
    status: 'bundled_only',
    notice: null,
    totalLiveHits: null,
    datasets: [...CURATED_DATASETS],
  });

  const [customQuestion, setCustomQuestion] = useState(
    'Compare surface gravity, atmospheric pressure, and solar irradiance across Earth, Moon, Mars, and Venus for surface habitat thermal and radiation sizing.',
  );

  const [notes, setNotes] = useState<ResearchNoteRecord[]>([]);
  const [savedObs, setSavedObs] = useState<SavedObservationRecord[]>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [storageInfo, setStorageInfo] = useState<{
    usageMb: number | null;
    quotaMb: number | null;
  }>({
    usageMb: null,
    quotaMb: null,
  });
  const [prefetchMessage, setPrefetchMessage] = useState<string | null>(null);

  // Debounced abortable dataset search
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchScientificDatasets(
        { bodyId: filterBody || undefined, query: query.trim() || undefined, limit: 10 },
        controller.signal,
      )
        .then((res) =>
          setSearchState({
            status: res.status,
            notice: res.notice,
            totalLiveHits: res.totalLiveHits,
            datasets: res.datasets,
          }),
        )
        .catch(() => {
          // Ignore aborted requests
        });
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filterBody, query]);

  useEffect(() => {
    void listResearchNotes().then(setNotes);
    void listSavedObservations().then(setSavedObs);
    void estimateStorageUsage().then(setStorageInfo);
  }, []);

  const comparisonRows = useMemo(
    () => compareCelestialBodies(comparisonBodyIds),
    [comparisonBodyIds],
  );

  const toggleCompareBody = (id: string) => {
    if (comparisonBodyIds.includes(id)) {
      if (comparisonBodyIds.length > 1) {
        setComparisonBodyIds(comparisonBodyIds.filter((b) => b !== id));
      }
    } else if (comparisonBodyIds.length < 5) {
      setComparisonBodyIds([...comparisonBodyIds, id]);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    const rec: ResearchNoteRecord = {
      id: `note-${Date.now()}`,
      bodyId: filterBody || selectedBodyId,
      title: noteTitle.trim(),
      body: noteBody.trim(),
      updatedAtUtc: new Date().toISOString(),
    };
    await saveResearchNote(rec);
    setNoteTitle('');
    setNoteBody('');
    setNotes(await listResearchNotes());
  };

  const handleDeleteNote = async (id: string) => {
    await deleteResearchNote(id);
    setNotes(await listResearchNotes());
  };

  const handleDeleteSavedObs = async (id: string) => {
    await deleteSavedObservation(id);
    setSavedObs(await listSavedObservations());
  };

  const handleExport = (format: ExportFormat) => {
    const activeLayerIds = Array.from(
      new Set(comparisonBodyIds.flatMap((id) => getLayersForBody(id).map((l) => l.id))),
    );
    const pkg = exportResearchPackage(
      {
        generatedAtUtc: new Date().toISOString(),
        calculationEpochUtc: simulationClock.getEpochDate().toISOString(),
        selectedBodyIds: comparisonBodyIds,
        researchQuestion: customQuestion,
        referenceFrames: [
          'J2000 Ecliptic (ECLIPJ2000)',
          'ICRF / EQJ',
          'IAU Planetary Body-Fixed (WGS84 / IAU_MARS_2000 / MOON_ME)',
        ],
        datasets: searchState.datasets.slice(0, 6).map((d) => ({
          id: d.id,
          version: d.datasetVersion,
          sourceUrl: d.provenance.sourceUrl,
        })),
        parameters: {
          engineVersion: ENGINE_VERSION,
          comparisonBodyIds,
          filterBody: filterBody || 'all',
          searchQuery: query,
          activeLayerIds,
          activeObservationIds: liveObservations.slice(0, 8).map((o) => o.id),
          savedObservationIds: savedObs.map((s) => s.id),
        },
        assumptions: [
          'Gas/ice giant properties reported at 1-bar atmospheric pressure level; solid-surface pressure marked Not Applicable.',
        ],
        limitations: [
          'Live PDS/CMR collection metadata reflects archive availability at retrieval time and may expand upstream.',
        ],
        results: {
          comparedMetricsCount: COMPARISON_METRICS.length,
          datasetMatchesReturned: searchState.datasets.length,
          savedOfflineObservationsCount: savedObs.length,
        },
      },
      format,
    );

    const blob = new Blob([pkg.content], { type: pkg.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pkg.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrefetchHighRes = async () => {
    setPrefetchMessage('Caching 2K textures for focused bodies…');
    try {
      const targets = comparisonBodyIds
        .map((id) => ALL_CELESTIAL_BODIES.find((b) => b.id === id)?.rendering.highResTexturePath)
        .filter((p): p is string => Boolean(p))
        .map((p) => resolvePublicAssetUrl(p));
      await Promise.all(targets.map((url) => fetch(url)));
      setPrefetchMessage(
        `Cached ${targets.length} high-resolution textures for offline inspection.`,
      );
      setStorageInfo(await estimateStorageUsage());
    } catch {
      setPrefetchMessage('Offline or interrupted: skipped high-res prefetch.');
    }
  };

  const maxRadiusInComparison = useMemo(() => {
    return Math.max(
      ...comparisonBodyIds.map((id) => {
        const b = ALL_CELESTIAL_BODIES.find((item) => item.id === id);
        return b?.physical.meanRadiusKm.status === 'available' ? b.physical.meanRadiusKm.value : 1;
      }),
    );
  }, [comparisonBodyIds]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 md:flex-row md:items-end dark:border-slate-800">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
            Scientific Archives, Comparative Planetary Laboratory & Reproducibility
          </span>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Research Workspace</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Query verified NASA PDS / Earthdata CMR collections, compare compatible planetary
            metrics, store local notes, and export deterministic research manifests.
          </p>
        </div>

        {/* Reproducible Exports (§47) */}
        <div className="flex flex-wrap gap-1.5" data-testid="research-export-actions">
          {(['manifest', 'json', 'csv', 'markdown'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleExport(fmt)}
              data-testid={`export-${fmt}`}
              className="rounded border border-sky-500/50 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              Export {fmt.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Research Question Editor */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <label
          htmlFor="research-question-editor"
          className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
        >
          Active Research Question (Included in Reproducible Manifest)
        </label>
        <textarea
          id="research-question-editor"
          rows={2}
          value={customQuestion}
          onChange={(e) => setCustomQuestion(e.target.value)}
          className="mt-2 w-full rounded-lg border border-slate-300 bg-transparent p-2.5 text-xs dark:border-slate-700"
        />
      </section>

      {/* Comparative Planetary Laboratory (§19) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Comparative Planetary Laboratory
          </h2>
          <div className="flex flex-wrap gap-1">
            {ALL_CELESTIAL_BODIES.filter((b) => b.id !== 'sun').map((b) => {
              const active = comparisonBodyIds.includes(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleCompareBody(b.id)}
                  aria-pressed={active}
                  className={`rounded-full border px-2 py-0.5 text-[11px] ${
                    active
                      ? 'border-sky-500 bg-sky-500/15 font-semibold text-sky-700 dark:text-sky-300'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Relative Diameter Visual Comparison */}
        <div className="mt-4 flex flex-wrap items-end gap-4 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
          {comparisonBodyIds.map((id) => {
            const b = ALL_CELESTIAL_BODIES.find((item) => item.id === id);
            if (!b) return null;
            const r =
              b.physical.meanRadiusKm.status === 'available' ? b.physical.meanRadiusKm.value : 1000;
            const px = Math.max(12, Math.round((r / maxRadiusInComparison) * 64));
            return (
              <div key={id} className="flex flex-col items-center gap-1 text-[11px]">
                <div
                  className="rounded-full border border-white/20"
                  style={{ width: px, height: px, backgroundColor: b.rendering.accentHex }}
                  aria-hidden="true"
                />
                <span className="font-semibold">{b.name}</span>
                <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                  {r.toLocaleString()} km
                </span>
              </div>
            );
          })}
        </div>

        {/* Comparison Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">Quantity</th>
                {comparisonBodyIds.map((id) => (
                  <th key={id} className="py-2 px-2 font-semibold capitalize">
                    {id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr
                  key={row.metric.id}
                  className="border-b border-slate-100 dark:border-slate-800/70"
                >
                  <td className="py-2 pr-3">
                    <div className="font-medium">{row.metric.label}</div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400">
                      {row.metric.definitionCaveat}
                    </div>
                  </td>
                  {row.cells.map((cell) => (
                    <td key={cell.bodyId} className="py-2 px-2 align-top font-mono text-[11px]">
                      <div>{formatQuantifiedValueText(cell.quantified)}</div>
                      {cell.caveat ? (
                        <div className="font-sans text-[10px] text-amber-600 dark:text-amber-300">
                          {cell.caveat}
                        </div>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dataset Search + Notes & Offline Storage */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Scientific Dataset Discovery
            </h2>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              Mode: {searchState.status}{' '}
              {searchState.totalLiveHits !== null
                ? `(${searchState.totalLiveHits.toLocaleString()} archive hits)`
                : '(archive count unindexed)'}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SHARAD, LOLA, MODIS, water ice, radar…"
              aria-label="Search scientific datasets"
              className="flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-1.5 text-xs dark:border-slate-700"
              data-testid="research-dataset-search"
            />
            <select
              aria-label="Filter datasets by celestial body"
              value={filterBody}
              onChange={(e) => setFilterBody(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All Bodies</option>
              {ALL_CELESTIAL_BODIES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {searchState.notice ? (
            <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
              {searchState.notice}
            </p>
          ) : null}

          <div className="space-y-2">
            {searchState.datasets.length === 0 ? (
              <div className="rounded-lg border border-slate-200 p-4 text-xs text-slate-600 dark:text-slate-400 dark:border-slate-800">
                No matching datasets in current query. Remember: missing search results do not prove
                zero observations exist across un-indexed archives.
              </div>
            ) : (
              searchState.datasets.map((ds) => (
                <article
                  key={ds.id}
                  className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={ds.provenance.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-sky-600 underline dark:text-sky-400"
                    >
                      {ds.title}
                    </a>
                    <ClassificationBadge classification={ds.classification} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {ds.spatialCoverageDescription}
                  </p>
                  <div className="mt-1 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                    ID: {ds.id} • Provider: {ds.providerId} • Level: {ds.processingLevel}
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="space-y-4 lg:col-span-5">
          {/* Local IndexedDB Research Notes */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Local Research Notes (IndexedDB)
            </h2>
            <form onSubmit={handleSaveNote} className="mt-3 space-y-2">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title…"
                aria-label="Research note title"
                className="w-full rounded border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
              />
              <textarea
                rows={2}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Observations, hypotheses, or mission trade notes…"
                aria-label="Research note body"
                className="w-full rounded border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
              />
              <button
                type="submit"
                className="rounded bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500 dark:bg-sky-500 dark:text-slate-950"
              >
                Save Note Locally
              </button>
            </form>

            <ul className="mt-3 space-y-2">
              {notes.map((n) => (
                <li
                  key={n.id}
                  className="flex items-start justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-800"
                >
                  <div>
                    <div className="font-semibold">{n.title}</div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{n.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNote(n.id)}
                    className="text-[11px] text-red-500 underline"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Offline PWA & Provider Capabilities */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Offline Storage & Provider Registry
            </h2>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Browser storage:{' '}
              {storageInfo.usageMb !== null
                ? `${storageInfo.usageMb.toFixed(2)} MB used`
                : 'Available offline'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePrefetchHighRes()}
                className="rounded border border-sky-500/50 px-2.5 py-1 font-medium text-sky-600 dark:text-sky-400"
              >
                Download 2K Maps for Selected Bodies
              </button>
              <button
                type="button"
                onClick={() => void clearOfflineCaches()}
                className="rounded border border-slate-300 px-2.5 py-1 dark:border-slate-700"
              >
                Clear Cached API Data
              </button>
            </div>
            {prefetchMessage ? (
              <p className="mt-2 text-[11px] text-sky-500">{prefetchMessage}</p>
            ) : null}

            <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                Saved Offline Observations ({savedObs.length})
              </div>
              {savedObs.length === 0 ? (
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Save any image from Observe → Latest Observations for offline inspection.
                </p>
              ) : (
                <ul className="space-y-1.5 text-[11px]">
                  {savedObs.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded border border-slate-200 p-2 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{item.product.title}</div>
                        <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                          {item.product.targetBodyId.toUpperCase()} •{' '}
                          {item.product.observationTimestampUtc?.slice(0, 10) ?? 'Unknown epoch'}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <ClassificationBadge classification={item.product.classification} />
                          <FreshnessBadge status="cached" />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedObs(item.id)}
                        className="shrink-0 text-[11px] text-red-500 underline"
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="mb-1 font-semibold text-slate-600 dark:text-slate-400">
                Provider Verification Status
              </div>
              <ul className="space-y-1 text-[11px]">
                {PROVIDER_CAPABILITIES.slice(0, 8).map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <span>{p.name}</span>
                    <span className="font-mono text-[10px]">{p.verificationStatus}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
