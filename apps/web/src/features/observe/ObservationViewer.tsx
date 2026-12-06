import { useMemo, useState } from 'react';
import {
  computeEpochDivergenceWarning,
  requireCelestialBody,
  type ObservationProduct,
} from '@terrabeyond/domain';
import { ClassificationBadge, FreshnessBadge } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { simulationClock } from '../../state/simulationClock.js';
import { saveObservationOffline } from '../../services/storage.js';

export default function ObservationViewer() {
  const {
    selectedBodyId,
    liveObservations,
    observationsLoading,
    observationsNotice,
    observationDatesMeta,
    refreshObservations,
  } = useObservatory();

  const body = requireCelestialBody(selectedBodyId);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [compareIndex, setCompareIndex] = useState(1);
  const [compareMode, setCompareMode] = useState<'single' | 'side_by_side' | 'swipe'>('single');
  const [swipePct, setSwipePct] = useState(50);
  const [missionFilter, setMissionFilter] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedSolarChannel, setSelectedSolarChannel] = useState<number>(13);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const missions = useMemo(
    () => Array.from(new Set(liveObservations.map((o) => o.missionName))),
    [liveObservations],
  );

  const filtered = useMemo(() => {
    return liveObservations.filter((o) =>
      missionFilter === 'all' ? true : o.missionName === missionFilter,
    );
  }, [liveObservations, missionFilter]);

  const safeIdx = Math.min(selectedIndex, Math.max(0, filtered.length - 1));
  const safeCompareIdx = Math.min(compareIndex, Math.max(0, filtered.length - 1));
  const activeObs: ObservationProduct | null = filtered[safeIdx] ?? null;
  const compareObs: ObservationProduct | null = filtered[safeCompareIdx] ?? null;

  const epochContext = useMemo(() => {
    if (!activeObs) return null;
    return computeEpochDivergenceWarning(
      simulationClock.getEpochDate().toISOString(),
      activeObs.observationTimestampUtc,
      activeObs.publicationTimestampUtc,
      activeObs.retrievalTimestampUtc,
      activeObs.freshnessExpiresAtUtc,
      activeObs.deliveryStatus,
    );
  }, [activeObs]);

  const handleSaveOffline = async (obs: ObservationProduct) => {
    await saveObservationOffline(obs);
    setSaveMessage(`Saved "${obs.title}" offline in IndexedDB (bounded cache).`);
  };

  return (
    <div
      className="flex h-full flex-col gap-3 overflow-y-auto bg-slate-950 p-3 text-xs text-slate-100 sm:p-4"
      data-testid="observation-viewer"
    >
      {/* Reusable Observation Timeline & Filter Controls (§15) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
            className="rounded border border-slate-700 px-2 py-1 hover:bg-slate-800 disabled:opacity-40"
            data-testid="obs-prev-button"
          >
            ← Prev
          </button>
          <span className="font-mono text-[11px]">
            {filtered.length > 0 ? `${safeIdx + 1} / ${filtered.length}` : '0 / 0'}
          </span>
          <button
            type="button"
            disabled={safeIdx >= filtered.length - 1}
            onClick={() => setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1))}
            className="rounded border border-slate-700 px-2 py-1 hover:bg-slate-800 disabled:opacity-40"
            data-testid="obs-next-button"
          >
            Next →
          </button>

          {body.id === 'sun' && observationDatesMeta?.channels ? (
            <select
              aria-label="Solar Helioviewer wavelength channel"
              value={selectedSolarChannel}
              onChange={(e) => {
                const sid = Number(e.target.value);
                setSelectedSolarChannel(sid);
                refreshObservations({
                  date: selectedDate ? `${selectedDate}T12:00:00Z` : undefined,
                  sourceId: sid,
                });
              }}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
              data-testid="solar-channel-select"
            >
              {observationDatesMeta.channels.map((ch) => (
                <option key={ch.sourceId} value={ch.sourceId}>
                  {ch.label}
                </option>
              ))}
            </select>
          ) : null}

          {observationDatesMeta?.supportsArbitraryDateSelection ? (
            <label className="flex items-center gap-1 text-[11px]">
              <span>Obs Date:</span>
              <input
                type="date"
                min={observationDatesMeta.earliestUtc?.slice(0, 10) ?? '2015-06-13'}
                max="2026-12-06"
                value={selectedDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedDate(val);
                  if (val) {
                    refreshObservations({
                      date: body.id === 'sun' ? `${val}T12:00:00Z` : val,
                      sourceId: body.id === 'sun' ? selectedSolarChannel : undefined,
                    });
                  }
                }}
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px]"
                data-testid="obs-date-input"
              />
            </label>
          ) : null}

          {missions.length > 1 ? (
            <select
              aria-label="Filter observations by mission"
              value={missionFilter}
              onChange={(e) => {
                setMissionFilter(e.target.value);
                setSelectedIndex(0);
              }}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
            >
              <option value="all">All Missions ({liveObservations.length})</option>
              {missions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filtered.length >= 2 ? (
            <div className="inline-flex overflow-hidden rounded border border-slate-700">
              {(['single', 'side_by_side', 'swipe'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCompareMode(mode)}
                  className={`px-2 py-1 text-[11px] capitalize ${
                    compareMode === mode
                      ? 'bg-sky-500 font-semibold text-slate-950'
                      : 'text-slate-300'
                  }`}
                >
                  {mode.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => refreshObservations()}
            className="rounded border border-sky-500/50 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20"
            data-testid="obs-refresh-button"
          >
            {observationsLoading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {observationsNotice ? (
        <div
          role="status"
          className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200"
        >
          {observationsNotice}
        </div>
      ) : null}

      {saveMessage ? (
        <div
          role="status"
          className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-200"
        >
          {saveMessage}
        </div>
      ) : null}

      {epochContext?.divergenceWarning ? (
        <div
          className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200"
          data-testid="obs-epoch-divergence-warning"
        >
          <strong>Time Context Notice:</strong> {epochContext.divergenceWarning}
        </div>
      ) : null}

      {!activeObs ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-6 text-center text-slate-300">
          {observationsLoading
            ? `Querying verified space archives for ${body.name}…`
            : `No live observations returned for ${body.name}. Reference 3D globe and offline datasets remain available.`}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Active Metadata Header */}
          <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-100">{activeObs.title}</h2>
                <ClassificationBadge classification={activeObs.classification} />
                <FreshnessBadge status={activeObs.deliveryStatus} />
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Obs UTC: {activeObs.observationTimestampUtc ?? 'Unknown'} • Retrieved:{' '}
                {activeObs.retrievalTimestampUtc.slice(0, 19)}Z • Mission: {activeObs.missionName} •
                Instrument: {activeObs.instrumentName}
              </div>
              <div className="text-[11px] text-sky-300">
                Band/Filter: {activeObs.spectralBandOrFilter}
                {activeObs.wavelengthNmOrRange ? ` (${activeObs.wavelengthNmOrRange})` : ''} •
                Level: {activeObs.processingLevel}
              </div>
              <p className="text-[11px] text-slate-300">{activeObs.colorDisclosure}</p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => void handleSaveOffline(activeObs)}
                className="rounded border border-sky-500/50 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/15"
              >
                Save Offline
              </button>
              <a
                href={activeObs.fullSourceUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-500"
              >
                Original Archive Source →
              </a>
            </div>
          </div>

          {/* Observation Image / Footprint Visual Area */}
          {compareMode === 'side_by_side' && compareObs ? (
            <div className="grid gap-3 md:grid-cols-2">
              {[activeObs, compareObs].map((item, idx) => (
                <figure
                  key={`${item.id}-${idx}`}
                  className="rounded-lg border border-slate-800 bg-black p-2"
                >
                  {idx === 1 ? (
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-400">Comparison frame:</span>
                      <select
                        value={safeCompareIdx}
                        onChange={(e) => setCompareIndex(Number(e.target.value))}
                        className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px]"
                      >
                        {filtered.map((opt, optIdx) => (
                          <option key={opt.id} value={optIdx}>
                            {opt.observationTimestampUtc?.slice(0, 10) ?? `#${optIdx + 1}`} —{' '}
                            {opt.instrumentName}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {item.previewImageUrl ? (
                    <img
                      src={item.previewImageUrl}
                      alt={item.title}
                      className="mx-auto max-h-80 w-auto rounded object-contain"
                      loading="lazy"
                    />
                  ) : (
                    <div className="p-6 text-center text-slate-400">
                      Footprint product ({item.footprint?.regionName ?? 'see source archive'}) — no
                      raster preview URL exposed.
                    </div>
                  )}
                  <figcaption className="mt-1.5 text-[11px] text-slate-400">
                    {item.observationTimestampUtc ?? 'Timestamp unknown'} •{' '}
                    {item.spectralBandOrFilter}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : compareMode === 'swipe' &&
            compareObs &&
            activeObs.previewImageUrl &&
            compareObs.previewImageUrl ? (
            <div className="space-y-2 rounded-lg border border-slate-800 bg-black p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span>
                  Left ({swipePct}%):{' '}
                  {activeObs.observationTimestampUtc?.slice(0, 16) ?? activeObs.id}
                </span>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={swipePct}
                  onChange={(e) => setSwipePct(Number(e.target.value))}
                  aria-label="Comparison swipe split percentage"
                  className="w-40 accent-sky-500"
                />
                <span>
                  Right: {compareObs.observationTimestampUtc?.slice(0, 16) ?? compareObs.id}
                </span>
              </div>
              <div className="relative mx-auto h-80 max-w-xl overflow-hidden rounded bg-slate-950">
                <img
                  src={compareObs.previewImageUrl}
                  alt={compareObs.title}
                  className="h-full w-full object-contain"
                />
                <div
                  className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-sky-400"
                  style={{ width: `${swipePct}%` }}
                >
                  <img
                    src={activeObs.previewImageUrl}
                    alt={activeObs.title}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
              <p className="text-[11px] text-amber-300">
                Visual comparison only — not a radiometrically co-registered change difference.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-black p-3">
              {activeObs.previewImageUrl ? (
                <img
                  src={activeObs.previewImageUrl}
                  alt={activeObs.title}
                  className="mx-auto max-h-[420px] w-auto rounded object-contain"
                  data-testid="obs-preview-image"
                />
              ) : (
                <div className="space-y-2 p-6 text-center text-slate-300">
                  <div className="font-semibold text-sky-400">
                    Georeferenced Archive Product Footprint
                  </div>
                  <p>
                    {activeObs.footprint
                      ? `${activeObs.footprint.regionName} (${activeObs.footprint.latMinDeg.toFixed(2)}° to ${activeObs.footprint.latMaxDeg.toFixed(2)}° lat, ${activeObs.footprint.lonMinDeg.toFixed(2)}° to ${activeObs.footprint.lonMaxDeg.toFixed(2)}° lon)`
                      : 'Metadata record retrieved; inspect original PDS/ODE product page for full science files.'}
                  </p>
                </div>
              )}
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-slate-400">
                {activeObs.limitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
