import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_CELESTIAL_BODIES,
  PRIMARY_SOLAR_SYSTEM_IDS,
  getLayersForBody,
  type ObservationFootprint,
} from '@terrabeyond/domain';
import { useObservatory, type ObserveViewMode } from '../../state/observatoryContext.js';
import { Observatory2DFallback } from './Observatory2DFallback.js';
import { InspectorPanel } from './InspectorPanel.js';
import { TimelineBar } from './TimelineBar.js';
import { prewarmOverviewTextures } from './planetTextureLoader.js';

const LazyObservatoryScene = React.lazy(() => import('./ObservatoryScene.js'));
const LazyPlanetaryOverlayMap = React.lazy(() => import('../discover/PlanetaryOverlayMap.js'));
const LazyObservationViewer = React.lazy(() => import('./ObservationViewer.js'));

const VIEW_MODES: Array<{ id: ObserveViewMode; label: string }> = [
  { id: 'globe', label: 'Globe (3D/2D)' },
  { id: 'map', label: 'Scientific Map' },
  { id: 'observations', label: 'Latest Observations' },
];

export function ObserveWorkspace() {
  const {
    selectedBodyId,
    selectBody,
    observeViewMode,
    setObserveViewMode,
    focusTrigger,
    focusMode,
    scaleMode,
    showOrbits,
    showLabels,
    rendererMode,
    webglSupported,
    reportWebglFailed,
    setSection,
    earth3dLayerId,
    setEarth3dLayerId,
    imageryDateStr,
    setImageryDateStr,
    liveObservations,
    isOnline,
  } = useObservatory();

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [venusRadarMode, setVenusRadarMode] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (rendererMode === '3d' && webglSupported) {
      prewarmOverviewTextures(selectedBodyId);
    }
  }, [selectedBodyId, rendererMode, webglSupported]);

  const earth3dLayers = useMemo(
    () =>
      getLayersForBody('earth').filter(
        (l) => l.capabilities.supports3DGlobeOverlay && Boolean(l.globe3dGlobalWmsUrlTemplate),
      ),
    [],
  );

  const activeBodyFootprints = useMemo<ObservationFootprint[]>(
    () =>
      liveObservations
        .filter((o) => o.targetBodyId === selectedBodyId && o.footprint !== null)
        .map((o) => o.footprint!),
    [liveObservations, selectedBodyId],
  );

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen();
    }
  };

  return (
    <div
      ref={stageRef}
      className="flex w-full min-w-0 flex-col lg:h-[calc(100vh-3.25rem)] lg:flex-none lg:overflow-hidden"
    >
      {/* Compact Planetary Selector & Viewing Mode Toolbar */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 sm:px-3 dark:border-slate-800 dark:bg-slate-900/70"
        role="toolbar"
        aria-label="Celestial body selector and observation viewing modes"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
          {PRIMARY_SOLAR_SYSTEM_IDS.map((id) => {
            const body = ALL_CELESTIAL_BODIES.find((b) => b.id === id)!;
            const active = selectedBodyId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectBody(id, true)}
                data-testid={`select-body-${id}`}
                aria-pressed={active}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    : 'border-slate-300 hover:border-sky-400 dark:border-slate-700'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: body.rendering.accentHex }}
                  aria-hidden="true"
                />
                <span>{body.name}</span>
              </button>
            );
          })}
        </div>

        {/* §6/§19 Viewing Modes: Globe / Scientific Map / Latest Observations */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="flex max-w-full flex-wrap overflow-hidden rounded border border-slate-300 dark:border-slate-700"
            role="group"
            aria-label="Body viewing mode"
          >
            {VIEW_MODES.map((m) => {
              const active = observeViewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setObserveViewMode(m.id)}
                  data-testid={`observe-mode-${m.id}`}
                  aria-pressed={active}
                  className={`px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {observeViewMode === 'globe' && selectedBodyId === 'earth' ? (
            <div className="flex items-center gap-1">
              <select
                aria-label="Earth 3D satellite layer"
                value={earth3dLayerId ?? ''}
                onChange={(e) => setEarth3dLayerId(e.target.value || null)}
                data-testid="earth-3d-gibs-select"
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="">Globe: Reference Texture</option>
                {earth3dLayers.map((l) => (
                  <option key={l.id} value={l.id}>
                    3D Satellite:{' '}
                    {l.scientificProductId.includes('VIIRS') ? 'GIBS VIIRS' : 'GIBS MODIS'}
                  </option>
                ))}
              </select>
              {earth3dLayerId ? (
                <input
                  type="date"
                  min="2000-02-24"
                  max="2026-12-06"
                  value={imageryDateStr}
                  onChange={(e) => setImageryDateStr(e.target.value)}
                  aria-label="Earth 3D GIBS imagery date"
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                />
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            className="hidden shrink-0 rounded border border-slate-300 px-2 py-0.5 text-[11px] lg:inline-block dark:border-slate-700"
          >
            {inspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
          </button>
        </div>
      </div>

      {/* Main Split: Active Viewport (3D Globe / Scientific Map / Observations) + Inspector */}
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:flex-row">
        <div className="relative h-[48vh] min-h-[340px] w-full min-w-0 lg:h-full lg:min-h-0 lg:flex-1">
          {observeViewMode === 'map' ? (
            <div key="observe-view-map" className="h-full overflow-y-auto p-2 sm:p-3">
              <Suspense
                key="observe-suspense-map"
                fallback={
                  <div className="p-6 text-center text-xs">Loading Scientific Tile Map…</div>
                }
              >
                <LazyPlanetaryOverlayMap
                  bodyId={selectedBodyId}
                  cells={[]}
                  showGapGrid={false}
                  overlayRegions={[]}
                  showOverlayRegions={false}
                  onSelectCell={() => {}}
                  observationFootprints={activeBodyFootprints}
                  dateStr={imageryDateStr}
                  isOnline={isOnline}
                  heightClassName="h-[340px] lg:h-[calc(100vh-14.5rem)]"
                />
              </Suspense>
            </div>
          ) : null}

          {observeViewMode === 'observations' ? (
            <div key="observe-view-observations" className="h-full">
              <Suspense
                key="observe-suspense-observations"
                fallback={
                  <div className="p-6 text-center text-xs">Loading Observation Viewer…</div>
                }
              >
                <LazyObservationViewer />
              </Suspense>
            </div>
          ) : null}

          {observeViewMode === 'globe' ? (
            <div key="observe-view-globe" className="relative h-full w-full">
              {rendererMode === '3d' && webglSupported ? (
                <Suspense
                  key="observe-suspense-globe-3d"
                  fallback={
                    <Observatory2DFallback
                      selectedBodyId={selectedBodyId}
                      onSelectBody={(id) => selectBody(id, true)}
                      scaleMode={scaleMode}
                      showOrbits={showOrbits}
                      showLabels={showLabels}
                      webglUnavailableReason="Loading 3D WebGL engine…"
                    />
                  }
                >
                  <LazyObservatoryScene
                    selectedBodyId={selectedBodyId}
                    onSelectBody={(id) => selectBody(id, true)}
                    focusTrigger={focusTrigger}
                    focusMode={focusMode}
                    scaleMode={scaleMode}
                    showOrbits={showOrbits}
                    showLabels={showLabels}
                    venusRadarMode={venusRadarMode}
                    earth3dLayerId={earth3dLayerId}
                    imageryDateStr={imageryDateStr}
                    observationFootprints={activeBodyFootprints}
                    onWebglError={reportWebglFailed}
                  />
                </Suspense>
              ) : (
                <Observatory2DFallback
                  selectedBodyId={selectedBodyId}
                  onSelectBody={(id) => selectBody(id, true)}
                  scaleMode={scaleMode}
                  showOrbits={showOrbits}
                  showLabels={showLabels}
                  webglUnavailableReason={
                    webglSupported ? null : 'WebGL unavailable — interactive 2D fallback active'
                  }
                />
              )}
            </div>
          ) : null}
        </div>

        {inspectorOpen ? (
          <div className="w-full lg:h-full lg:w-[360px] lg:shrink-0 xl:w-[390px]">
            <InspectorPanel
              venusRadarMode={venusRadarMode}
              onToggleVenusRadar={() => setVenusRadarMode((v) => !v)}
              onOpenDiscoverForBody={() => setSection('discover')}
              onOpenExploreForBody={() => setSection('explore')}
            />
          </div>
        ) : null}
      </div>

      <TimelineBar onToggleFullscreen={toggleFullscreen} />
    </div>
  );
}
