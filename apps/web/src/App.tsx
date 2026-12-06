import React, { Suspense } from 'react';
import { ObservatoryProvider, useObservatory } from './state/observatoryContext.js';
import { TopNav } from './components/TopNav.js';
import { ObserveWorkspace } from './features/observe/ObserveWorkspace.js';

const LazyDiscoverWorkspace = React.lazy(() =>
  import('./features/discover/DiscoverWorkspace.js').then((m) => ({
    default: m.DiscoverWorkspace,
  })),
);
const LazyExploreWorkspace = React.lazy(() =>
  import('./features/explore/ExploreWorkspace.js').then((m) => ({
    default: m.ExploreWorkspace,
  })),
);
const LazyResearchWorkspace = React.lazy(() =>
  import('./features/research/ResearchWorkspace.js').then((m) => ({
    default: m.ResearchWorkspace,
  })),
);

function ShellContent() {
  const { section, isOnline } = useObservatory();

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-hidden pb-12 md:pb-0">
      <TopNav />
      {!isOnline ? (
        <div
          role="status"
          className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-800 dark:text-amber-200"
          data-testid="offline-banner"
        >
          Offline mode active — local 3D/2D observatory, astronomical ephemerides, mission
          trajectories, and bundled catalogs remain functional.
        </div>
      ) : null}

      <main className="flex min-w-0 flex-1 flex-col" id="main-content">
        {section === 'observe' ? <ObserveWorkspace /> : null}
        {section === 'discover' ? (
          <Suspense
            fallback={<div className="p-8 text-center text-xs">Loading Discovery Engine…</div>}
          >
            <LazyDiscoverWorkspace />
          </Suspense>
        ) : null}
        {section === 'explore' ? (
          <Suspense fallback={<div className="p-8 text-center text-xs">Loading Mission Lab…</div>}>
            <LazyExploreWorkspace />
          </Suspense>
        ) : null}
        {section === 'research' ? (
          <Suspense
            fallback={<div className="p-8 text-center text-xs">Loading Research Workspace…</div>}
          >
            <LazyResearchWorkspace />
          </Suspense>
        ) : null}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ObservatoryProvider>
      <ShellContent />
    </ObservatoryProvider>
  );
}
