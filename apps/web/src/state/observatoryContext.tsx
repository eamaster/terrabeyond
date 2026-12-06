import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getCelestialBody } from '@terrabeyond/domain';
import type { ScaleMode } from '@terrabeyond/visualisation';
import { simulationClock } from './simulationClock.js';

export type WorkspaceSection = 'observe' | 'discover' | 'explore' | 'research';
export type ThemeMode = 'dark' | 'light';
export type RendererPreference = '3d' | '2d';

export interface ObserverCoordinates {
  enabled: boolean;
  latitudeDeg: number;
  longitudeDeg: number;
  label: string;
}

export interface ObservatoryContextValue {
  section: WorkspaceSection;
  setSection: (s: WorkspaceSection) => void;
  selectedBodyId: string;
  selectBody: (id: string, focusCamera?: boolean) => void;
  focusTrigger: number;
  focusMode: boolean;
  setFocusMode: (v: boolean) => void;
  scaleMode: ScaleMode;
  setScaleMode: (m: ScaleMode) => void;
  showOrbits: boolean;
  setShowOrbits: (v: boolean) => void;
  showLabels: boolean;
  setShowLabels: (v: boolean) => void;
  rendererMode: RendererPreference;
  setRendererMode: (m: RendererPreference) => void;
  webglSupported: boolean;
  reportWebglFailed: () => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  activeQuestionId: string;
  setActiveQuestionId: (id: string) => void;
  comparisonBodyIds: string[];
  setComparisonBodyIds: (ids: string[]) => void;
  observer: ObserverCoordinates;
  setObserver: (o: ObserverCoordinates) => void;
  isOnline: boolean;
}

const ObservatoryContext = createContext<ObservatoryContextValue | null>(null);

function detectWebglSupport(): boolean {
  if (typeof window === 'undefined') return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('renderer') === '2d') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function readInitialUrlState(): {
  section: WorkspaceSection;
  bodyId: string;
  renderer: RendererPreference;
  questionId: string;
} {
  if (typeof window === 'undefined') {
    return {
      section: 'observe',
      bodyId: 'mars',
      renderer: '3d',
      questionId: 'q-mars-buried-ice-isru',
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawSection = params.get('tab');
  const section: WorkspaceSection =
    rawSection === 'discover' ||
    rawSection === 'explore' ||
    rawSection === 'research' ||
    rawSection === 'observe'
      ? rawSection
      : 'observe';

  const rawBody = params.get('body') ?? 'mars';
  const bodyId = getCelestialBody(rawBody) ? rawBody.toLowerCase() : 'mars';

  const rawEpoch = params.get('epoch');
  if (rawEpoch) {
    const parsed = Date.parse(rawEpoch);
    if (Number.isFinite(parsed)) {
      simulationClock.setEpochMs(parsed);
    }
  }

  const renderer: RendererPreference = params.get('renderer') === '2d' ? '2d' : '3d';
  const questionId = params.get('question') ?? 'q-mars-buried-ice-isru';
  return { section, bodyId, renderer, questionId };
}

export function ObservatoryProvider({ children }: { children: React.ReactNode }) {
  const initial = readInitialUrlState();
  const [webglSupported, setWebglSupported] = useState<boolean>(() => detectWebglSupport());
  const [section, setSectionState] = useState<WorkspaceSection>(initial.section);
  const [selectedBodyId, setSelectedBodyId] = useState<string>(initial.bodyId);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('overview');
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [rendererMode, setRendererMode] = useState<RendererPreference>(
    webglSupported ? initial.renderer : '2d',
  );
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('terrabeyond-theme') === 'light' ? 'light' : 'dark';
  });
  const [activeQuestionId, setActiveQuestionId] = useState<string>(initial.questionId);
  const [comparisonBodyIds, setComparisonBodyIds] = useState<string[]>([
    'earth',
    'moon',
    'mars',
    'venus',
  ]);
  const [observer, setObserver] = useState<ObserverCoordinates>({
    enabled: false,
    latitudeDeg: 28.5729,
    longitudeDeg: -80.649,
    label: 'Kennedy Space Center (28.57°N, 80.65°W)',
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Sync theme root class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('terrabeyond-theme', theme);
  }, [theme]);

  // Sync URL query params for deep links & browser history
  const syncUrl = useCallback(
    (nextSection: WorkspaceSection, nextBody: string, nextQuestion: string) => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      params.set('tab', nextSection);
      params.set('body', nextBody);
      params.set('question', nextQuestion);
      const target = `${window.location.pathname}?${params.toString()}`;
      window.history.replaceState(
        { tab: nextSection, body: nextBody, question: nextQuestion },
        '',
        target,
      );
    },
    [],
  );

  const setSection = useCallback(
    (s: WorkspaceSection) => {
      setSectionState(s);
      syncUrl(s, selectedBodyId, activeQuestionId);
    },
    [selectedBodyId, activeQuestionId, syncUrl],
  );

  const selectBody = useCallback(
    (id: string, focusCamera = true) => {
      const normalized = id.toLowerCase();
      if (!getCelestialBody(normalized)) return;
      setSelectedBodyId(normalized);
      if (focusCamera) setFocusTrigger((c) => c + 1);
      syncUrl(section, normalized, activeQuestionId);
    },
    [section, activeQuestionId, syncUrl],
  );

  // Browser back/forward navigation support
  useEffect(() => {
    const onPop = () => {
      const next = readInitialUrlState();
      setSectionState(next.section);
      setSelectedBodyId(next.bodyId);
      setActiveQuestionId(next.questionId);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Online / offline status tracking
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const reportWebglFailed = useCallback(() => {
    setWebglSupported(false);
    setRendererMode('2d');
  }, []);

  return (
    <ObservatoryContext.Provider
      value={{
        section,
        setSection,
        selectedBodyId,
        selectBody,
        focusTrigger,
        focusMode,
        setFocusMode,
        scaleMode,
        setScaleMode,
        showOrbits,
        setShowOrbits,
        showLabels,
        setShowLabels,
        rendererMode,
        setRendererMode,
        webglSupported,
        reportWebglFailed,
        theme,
        toggleTheme,
        activeQuestionId,
        setActiveQuestionId,
        comparisonBodyIds,
        setComparisonBodyIds,
        observer,
        setObserver,
        isOnline,
      }}
    >
      {children}
    </ObservatoryContext.Provider>
  );
}

export function useObservatory(): ObservatoryContextValue {
  const ctx = useContext(ObservatoryContext);
  if (!ctx) throw new Error('useObservatory must be used inside ObservatoryProvider');
  return ctx;
}
