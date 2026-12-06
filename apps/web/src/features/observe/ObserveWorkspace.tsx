import React, { Suspense, useRef, useState } from 'react';
import { ALL_CELESTIAL_BODIES, PRIMARY_SOLAR_SYSTEM_IDS } from '@terrabeyond/domain';
import { useObservatory } from '../../state/observatoryContext.js';
import { Observatory2DFallback } from './Observatory2DFallback.js';
import { InspectorPanel } from './InspectorPanel.js';
import { TimelineBar } from './TimelineBar.js';

const LazyObservatoryScene = React.lazy(() => import('./ObservatoryScene.js'));

export function ObserveWorkspace() {
  const {
    selectedBodyId,
    selectBody,
    focusTrigger,
    focusMode,
    scaleMode,
    showOrbits,
    showLabels,
    rendererMode,
    webglSupported,
    reportWebglFailed,
    setSection,
  } = useObservatory();

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [venusRadarMode, setVenusRadarMode] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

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
      {/* Compact Planetary Selector Bar */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900/70"
        role="toolbar"
        aria-label="Celestial body selector"
      >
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

        <button
          type="button"
          onClick={() => setInspectorOpen(!inspectorOpen)}
          className="ml-auto hidden shrink-0 rounded border border-slate-300 px-2 py-0.5 text-[11px] lg:inline-block dark:border-slate-700"
        >
          {inspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
        </button>
      </div>

      {/* Main Split: 3D/2D Canvas + Inspector */}
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:flex-row">
        <div className="relative h-[48vh] min-h-[340px] w-full min-w-0 lg:h-full lg:min-h-0 lg:flex-1">
          {rendererMode === '3d' && webglSupported ? (
            <Suspense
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
