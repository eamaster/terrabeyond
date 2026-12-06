import { useState } from 'react';
import { Moon, Search, Sun, Wifi, WifiOff } from 'lucide-react';
import { searchCelestialBodies } from '@terrabeyond/domain';
import { resolvePublicAssetUrl } from '../services/assetUrl.js';
import { useObservatory, type WorkspaceSection } from '../state/observatoryContext.js';

const NAV_ITEMS: Array<{ id: WorkspaceSection; label: string }> = [
  { id: 'observe', label: 'Observe' },
  { id: 'discover', label: 'Discover' },
  { id: 'explore', label: 'Explore' },
  { id: 'research', label: 'Research' },
];

export function TopNav() {
  const { section, setSection, selectBody, theme, toggleTheme, isOnline } = useObservatory();
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const matches = searchTerm.trim() ? searchCelestialBodies(searchTerm).slice(0, 6) : [];

  return (
    <>
      <header className="sticky top-0 z-30 flex h-13 w-full max-w-full items-center justify-between gap-1.5 border-b border-slate-200 bg-white/95 px-2 backdrop-blur-md sm:gap-2 sm:px-3 dark:border-slate-800 dark:bg-slate-950/95">
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-4">
          <a
            href="#observe"
            onClick={(e) => {
              e.preventDefault();
              setSection('observe');
            }}
            className="flex shrink-0 items-center gap-1.5 font-bold tracking-tight sm:gap-2"
          >
            <img
              src={resolvePublicAssetUrl('/icons/icon.svg')}
              alt=""
              className="h-6 w-6 rounded-md sm:h-7 sm:w-7"
            />
            <span className="text-xs sm:text-base">TerraBeyond</span>
          </a>

          {/* Desktop 4 principal navigation sections (§31) */}
          <nav aria-label="Primary workspaces" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  data-testid={`nav-${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:flex-none sm:gap-2">
          {/* Quick Celestial Search */}
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <div className="flex items-center rounded-md border border-slate-300 bg-slate-50 px-1.5 py-1 sm:px-2 dark:border-slate-700 dark:bg-slate-900">
              <Search
                className="mr-1 h-3.5 w-3.5 shrink-0 text-slate-400 sm:mr-1.5"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Jump to body…"
                aria-label="Search celestial bodies"
                className="w-full min-w-0 max-w-28 bg-transparent text-xs focus:outline-none sm:w-36 sm:max-w-none"
                data-testid="global-body-search"
              />
            </div>

            {searchOpen && matches.length > 0 ? (
              <ul
                role="listbox"
                className="absolute right-0 mt-1 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                {matches.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        selectBody(b.id, true);
                        setSection('observe');
                        setSearchTerm('');
                        setSearchOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs hover:bg-sky-500/10"
                    >
                      <span className="font-medium">{b.name}</span>
                      <span className="text-[10px] text-slate-600 dark:text-slate-400">
                        {b.classification.replace('_', ' ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* Connection status */}
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              isOnline
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
            }`}
            data-testid="connection-status-badge"
          >
            {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline Mode'}</span>
          </span>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            data-testid="theme-toggle-button"
            className="rounded-md border border-slate-300 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile accessible bottom navigation (§37) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="fixed right-0 bottom-0 left-0 z-30 flex border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-950/95"
      >
        {NAV_ITEMS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              data-testid={`mobile-nav-${item.id}`}
              aria-current={active ? 'page' : undefined}
              className={`flex-1 py-2.5 text-center text-xs font-semibold ${
                active
                  ? 'border-t-2 border-sky-500 text-sky-600 dark:text-sky-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </>
  );
}
