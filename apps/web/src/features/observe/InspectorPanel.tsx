import { useEffect, useMemo, useState } from 'react';
import { formatLightTime, getLayersForBody, requireCelestialBody } from '@terrabeyond/domain';
import { computeBodyEphemeris, computeUpcomingAstronomicalEvents } from '@terrabeyond/astronomy';
import {
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
} from '@terrabeyond/evidence';
import { ClassificationBadge, FreshnessBadge, QuantifiedValueDisplay } from '@terrabeyond/ui';
import { useObservatory } from '../../state/observatoryContext.js';
import { simulationClock } from '../../state/simulationClock.js';

export function InspectorPanel({
  venusRadarMode,
  onToggleVenusRadar,
  onOpenDiscoverForBody,
  onOpenExploreForBody,
}: {
  venusRadarMode: boolean;
  onToggleVenusRadar: () => void;
  onOpenDiscoverForBody: () => void;
  onOpenExploreForBody: () => void;
}) {
  const {
    selectedBodyId,
    focusMode,
    setFocusMode,
    observer,
    setObserver,
    setActiveQuestionId,
    setObserveViewMode,
    liveObservations,
    observationsLoading,
    refreshObservations,
    unifiedDatasets,
  } = useObservatory();

  const [epochMs, setEpochMs] = useState(() => simulationClock.getEpochMs());
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    const unsub = simulationClock.subscribe(() => setEpochMs(simulationClock.getEpochMs()));
    return unsub;
  }, []);

  const body = requireCelestialBody(selectedBodyId);
  const epochDate = useMemo(() => new Date(epochMs), [epochMs]);

  const ephemeris = useMemo(
    () =>
      computeBodyEphemeris(
        body.id,
        epochDate,
        observer.enabled
          ? {
              latitudeDeg: observer.latitudeDeg,
              longitudeDeg: observer.longitudeDeg,
              elevationM: 0,
            }
          : undefined,
      ),
    [body.id, epochDate, observer.enabled, observer.latitudeDeg, observer.longitudeDeg],
  );

  const upcomingEvents = useMemo(
    () => computeUpcomingAstronomicalEvents(body.id, epochDate, 2),
    [body.id, epochDate],
  );

  const bodyDatasets = useMemo(
    () => unifiedDatasets.filter((d) => d.targetBodyIds.includes(body.id)),
    [unifiedDatasets, body.id],
  );

  const bodyLayers = useMemo(() => getLayersForBody(body.id), [body.id]);
  const latestObs = useMemo(
    () => liveObservations.find((o) => o.targetBodyId === body.id) ?? null,
    [liveObservations, body.id],
  );

  const topNbo = useMemo(() => {
    const q = SEED_RESEARCH_QUESTIONS.find((item) => item.targetBodyId === body.id);
    if (!q) return null;
    const assessment = evaluateQuestionEvidence(q, unifiedDatasets, epochDate);
    const ranked = recommendNextBestObservations(assessment, epochDate);
    return { question: q, top: ranked[0] ?? null };
  }, [body.id, unifiedDatasets, epochDate]);

  const handleRequestBrowserLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setObserver({
          enabled: true,
          latitudeDeg: Number(pos.coords.latitude.toFixed(4)),
          longitudeDeg: Number(pos.coords.longitude.toFixed(4)),
          label: `Device Location (${pos.coords.latitude.toFixed(2)}°, ${pos.coords.longitude.toFixed(2)}°)`,
        });
      },
      () => {
        // Keep manual default observer coordinates cleanly if geolocation denied
      },
    );
  };

  return (
    <aside
      aria-label="Scientific Inspector"
      className="flex h-full min-w-0 flex-col gap-3 overflow-y-auto border-t border-slate-200 bg-white p-4 text-sm lg:border-t-0 lg:border-l dark:border-slate-800 dark:bg-slate-950"
      data-testid="scientific-inspector"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: body.rendering.accentHex }}
              aria-hidden="true"
            />
            <h2 className="text-lg font-bold tracking-tight" data-testid="inspector-body-name">
              {body.name}
            </h2>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              NAIF {body.naifId}
            </span>
          </div>
          <p className="mt-0.5 text-xs capitalize text-slate-500 dark:text-slate-400">
            {body.classification.replace('_', ' ')}
            {body.parentBodyId ? ` • orbits ${body.parentBodyId}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setFocusMode(!focusMode)}
          className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
            focusMode
              ? 'border-sky-500 bg-sky-500 text-slate-950'
              : 'border-slate-300 hover:border-sky-500 dark:border-slate-700'
          }`}
        >
          {focusMode ? 'Exit Focus (2K)' : 'Planet Focus (2K)'}
        </button>
      </div>

      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{body.summary}</p>

      {body.id === 'venus' ? (
        <button
          type="button"
          onClick={onToggleVenusRadar}
          className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-left text-xs text-amber-800 dark:text-amber-200"
        >
          Texture Mode:{' '}
          <strong>{venusRadarMode ? 'Magellan Radar False-Colour' : 'Cloud Deck'}</strong> (click to
          switch)
        </button>
      ) : null}

      {/* Live Calculated Ephemeris */}
      <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Ephemeris at Epoch
          </h3>
          <ClassificationBadge classification="calculated" />
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Earth–Target Distance</dt>
            <dd
              className="font-mono font-semibold tabular-nums"
              data-testid="inspector-earth-distance"
            >
              {ephemeris.earthToTargetDistanceAu.toFixed(4)} AU
            </dd>
            <dd className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              {(ephemeris.earthToTargetDistanceKm / 1e6).toFixed(2)} M km
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">One-Way Light Time</dt>
            <dd className="font-mono font-semibold tabular-nums" data-testid="inspector-light-time">
              {formatLightTime(ephemeris.oneWayLightTimeSec)}
            </dd>
            <dd className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              2-way: {formatLightTime(ephemeris.twoWayLightTimeSec)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Solar Distance</dt>
            <dd className="font-mono font-semibold tabular-nums">
              {ephemeris.heliocentricDistanceAu.toFixed(4)} AU
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Illumination / Mag</dt>
            <dd
              className="font-mono font-semibold tabular-nums"
              data-testid="inspector-illumination"
            >
              {body.id === 'earth'
                ? 'Not Applicable (Observer)'
                : ephemeris.illuminatedFraction !== null
                  ? `${(ephemeris.illuminatedFraction * 100).toFixed(0)}%`
                  : 'Self-luminous'}
              {body.id !== 'earth' && ephemeris.visualMagnitude !== null
                ? ` (${ephemeris.visualMagnitude.toFixed(1)}m)`
                : ''}
            </dd>
          </div>
        </dl>

        {/* Optional Observer Horizon */}
        {body.capabilities.supportsObserverHorizon ? (
          <div className="mt-2.5 border-t border-slate-200 pt-2 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={observer.enabled}
                  onChange={(e) => setObserver({ ...observer, enabled: e.target.checked })}
                />
                <span>Observer Visibility</span>
              </label>
              {observer.enabled ? (
                <button
                  type="button"
                  onClick={handleRequestBrowserLocation}
                  className="text-[11px] text-sky-600 underline dark:text-sky-400"
                >
                  Use device GPS
                </button>
              ) : null}
            </div>
            {observer.enabled && ephemeris.observerHorizon ? (
              <div className="mt-1.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <div>Site: {observer.label}</div>
                <div className="font-mono">
                  Alt {ephemeris.observerHorizon.altitudeDeg.toFixed(1)}° • Az{' '}
                  {ephemeris.observerHorizon.azimuthDeg.toFixed(1)}° (
                  {ephemeris.observerHorizon.isAboveHorizon ? 'Above horizon' : 'Below horizon'})
                </div>
                {ephemeris.observerHorizon.nextRiseUtc ? (
                  <div className="font-mono text-slate-600 dark:text-slate-400">
                    Next Rise: {ephemeris.observerHorizon.nextRiseUtc.slice(11, 16)}Z • Transit:{' '}
                    {ephemeris.observerHorizon.nextTransitUtc?.slice(11, 16) ?? '—'}Z
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Physical Profile */}
      <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Physical & Environmental Profile
        </h3>
        <div className="space-y-2 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Mean Radius: </span>
            <QuantifiedValueDisplay value={body.physical.meanRadiusKm} />
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Gravity: </span>
            <QuantifiedValueDisplay value={body.physical.surfaceGravityMS2} />
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Temperature: </span>
            <QuantifiedValueDisplay value={body.physical.surfaceTemperatureK} />
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Surface Pressure: </span>
            <QuantifiedValueDisplay value={body.physical.surfacePressureBar} />
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Magnetic Dipole: </span>
            <QuantifiedValueDisplay value={body.physical.magneticDipoleMomentTM3} />
          </div>
        </div>
        {!body.capabilities.supportsLandingAnalysis ? (
          <p className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-800 dark:text-amber-200">
            No solid surface: surface landing analysis is disabled for {body.name}.
          </p>
        ) : null}
      </section>

      {/* Scientific Map & Latest Observation Summary (§19) */}
      <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Imagery & Observations ({bodyLayers.length} map layer
            {bodyLayers.length === 1 ? '' : 's'})
          </h3>
          {latestObs ? (
            <FreshnessBadge status={latestObs.deliveryStatus} />
          ) : (
            <FreshnessBadge status="reference_texture" />
          )}
        </div>
        {latestObs ? (
          <div className="mb-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            <div className="font-medium text-slate-900 dark:text-slate-100">{latestObs.title}</div>
            <div className="font-mono text-[10px]">
              Obs UTC: {latestObs.observationTimestampUtc?.slice(0, 16) ?? 'Unknown'} •{' '}
              {latestObs.instrumentName}
            </div>
          </div>
        ) : (
          <p className="mb-2 text-[11px] text-slate-600 dark:text-slate-400">
            Globe currently renders bundled reference mosaic. Load live archive imagery or switch to
            Scientific Map.
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setObserveViewMode('map')}
            data-testid="inspector-open-map"
            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium hover:border-sky-500 dark:border-slate-700"
          >
            Scientific Map →
          </button>
          <button
            type="button"
            onClick={() => {
              setObserveViewMode('observations');
              if (!latestObs) refreshObservations();
            }}
            data-testid="inspector-open-observations"
            className="rounded border border-sky-500/50 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
          >
            {observationsLoading ? 'Fetching…' : 'Latest Observations →'}
          </button>
        </div>
      </section>

      {/* Recommended Next Investigation */}
      {topNbo?.top ? (
        <section className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-3">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              Recommended Investigation
            </h3>
            <span className="font-mono text-[11px] text-sky-600 dark:text-sky-300">
              Priority {(topNbo.top.compositePriorityIndex * 100).toFixed(0)}/100
            </span>
          </div>
          <p className="text-xs font-medium">{topNbo.top.recommendedAction}</p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
            {topNbo.top.explorationRelevanceSummary}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveQuestionId(topNbo.question.id);
              onOpenDiscoverForBody();
            }}
            className="mt-2 w-full rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 dark:bg-sky-500 dark:text-slate-950"
          >
            Open in Next Best Observation →
          </button>
        </section>
      ) : null}

      {/* Explore CTA */}
      {body.id !== 'sun' ? (
        <button
          type="button"
          onClick={onOpenExploreForBody}
          className="rounded border border-slate-300 px-3 py-2 text-xs font-medium hover:border-sky-500 dark:border-slate-700"
        >
          Analyse Interplanetary Transfer to {body.name} →
        </button>
      ) : null}

      {/* Progressive disclosure for Specialist Details & Provenance */}
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="text-left text-xs font-medium text-sky-600 underline dark:text-sky-400"
      >
        {showAdvanced
          ? 'Hide specialist details & provenance'
          : 'Show events, datasets, uncertainties & provenance'}
      </button>

      {showAdvanced ? (
        <div className="space-y-3 border-t border-slate-200 pt-2 text-xs dark:border-slate-800">
          {upcomingEvents.length > 0 ? (
            <div>
              <h4 className="font-semibold text-slate-500 dark:text-slate-400">
                Upcoming Geometry
              </h4>
              <ul className="mt-1 space-y-1">
                {upcomingEvents.map((ev) => (
                  <li key={`${ev.eventType}-${ev.epochUtc}`} className="text-[11px]">
                    <span className="font-mono text-sky-600 dark:text-sky-400">
                      {ev.epochUtc.slice(0, 10)}
                    </span>{' '}
                    — {ev.details}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            <h4 className="font-semibold text-slate-500 dark:text-slate-400">
              Curated Datasets ({bodyDatasets.length})
            </h4>
            <ul className="mt-1 space-y-1">
              {bodyDatasets.map((ds) => (
                <li key={ds.id} className="text-[11px]">
                  <a
                    href={ds.provenance.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-600 underline dark:text-sky-400"
                  >
                    {ds.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-amber-600 dark:text-amber-300">
              Known Uncertainties
            </h4>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-slate-600 dark:text-slate-300">
              {body.knownUncertainties.map((u, i) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          </div>

          <div className="text-[11px] text-slate-600 dark:text-slate-400">
            <div>
              Source:{' '}
              <a
                href={body.provenance.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {body.provenance.sourceName}
              </a>
            </div>
            <div>
              Texture: {body.rendering.textureAttribution} ({body.rendering.textureImageType})
            </div>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
