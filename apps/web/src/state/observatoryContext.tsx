import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getCelestialBody,
  type ObservationProduct,
  type ScientificDataset,
} from '@terrabeyond/domain';
import { CURATED_DATASETS } from '@terrabeyond/providers';
import { observationProductsToEvidenceDatasets } from '@terrabeyond/evidence';
import type { ScaleMode } from '@terrabeyond/visualisation';
import {
  fetchLatestObservations,
  fetchScientificDatasets,
  type ObservationDatesResponse,
  fetchObservationDates,
} from '../services/apiClient.js';
import { simulationClock } from './simulationClock.js';

export type WorkspaceSection = 'observe' | 'discover' | 'explore' | 'research';
export type ObserveViewMode = 'globe' | 'map' | 'observations';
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
  observeViewMode: ObserveViewMode;
  setObserveViewMode: (m: ObserveViewMode) => void;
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
  earth3dLayerId: string | null;
  setEarth3dLayerId: (id: string | null) => void;
  imageryDateStr: string;
  setImageryDateStr: (d: string) => void;
  liveObservations: ObservationProduct[];
  observationsLoading: boolean;
  observationsNotice: string | null;
  observationDatesMeta: ObservationDatesResponse | null;
  refreshObservations: (opts?: { date?: string; sourceId?: number }) => void;
  liveDatasets: ScientificDataset[];
  setLiveDatasets: (ds: ScientificDataset[]) => void;
  unifiedDatasets: ScientificDataset[];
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
  observeView: ObserveViewMode;
  bodyId: string;
  renderer: RendererPreference;
  questionId: string;
} {
  if (typeof window === 'undefined') {
    return {
      section: 'observe',
      observeView: 'globe',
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

  const rawView = params.get('view');
  const observeView: ObserveViewMode =
    rawView === 'map' || rawView === 'observations' ? rawView : 'globe';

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
  return { section, observeView, bodyId, renderer, questionId };
}

export function ObservatoryProvider({ children }: { children: React.ReactNode }) {
  const initial = readInitialUrlState();
  const [webglSupported, setWebglSupported] = useState<boolean>(() => detectWebglSupport());
  const [section, setSectionState] = useState<WorkspaceSection>(initial.section);
  const [observeViewMode, setObserveViewMode] = useState<ObserveViewMode>(initial.observeView);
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
  const [earth3dLayerId, setEarth3dLayerId] = useState<string | null>(null);
  const [imageryDateStr, setImageryDateStr] = useState<string>(() =>
    new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
  );
  const [liveObservations, setLiveObservations] = useState<ObservationProduct[]>([]);
  const [observationsLoading, setObservationsLoading] = useState<boolean>(false);
  const [observationsNotice, setObservationsNotice] = useState<string | null>(null);
  const [observationDatesMeta, setObservationDatesMeta] = useState<ObservationDatesResponse | null>(
    null,
  );
  const [liveDatasets, setLiveDatasets] = useState<ScientificDataset[]>([]);

  const activeObsCtrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('terrabeyond-theme', theme);
  }, [theme]);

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

  const refreshObservations = useCallback(
    (opts?: { date?: string; sourceId?: number }) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      activeObsCtrlRef.current?.abort();
      const controller = new AbortController();
      activeObsCtrlRef.current = controller;
      setObservationsLoading(true);
      const reqBody = selectedBodyId;

      void fetchLatestObservations(
        { bodyId: reqBody, date: opts?.date, sourceId: opts?.sourceId, limit: 6 },
        controller.signal,
      )
        .then((res) => {
          if (controller.signal.aborted) return;
          setLiveObservations(res.observations);
          setObservationsNotice(
            res.notice ??
              (res.providerErrors.length > 0
                ? `Partial availability (${res.providerErrors.map((e) => e.providerId).join(', ')})`
                : null),
          );
          setObservationsLoading(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setObservationsLoading(false);
          }
        });

      void fetchObservationDates(reqBody, controller.signal).then((meta) => {
        if (!controller.signal.aborted && meta) {
          setObservationDatesMeta(meta);
        }
      });
    },
    [selectedBodyId],
  );

  // Lazy load observations when user opens Observations / Scientific Map / Discover / Explore
  // Never triggers during Globe orbital animation or rapid selector clicking (§23)
  useEffect(() => {
    const needsLiveObs =
      (section === 'observe' &&
        (observeViewMode === 'observations' || observeViewMode === 'map')) ||
      section === 'discover' ||
      section === 'explore';

    if (!needsLiveObs) return;

    const timer = setTimeout(() => {
      refreshObservations();
    }, 280);

    return () => {
      clearTimeout(timer);
      activeObsCtrlRef.current?.abort();
    };
  }, [section, observeViewMode, selectedBodyId, refreshObservations]);

  // Sync collection metadata only when Discover / Research / Explore need it
  useEffect(() => {
    if (section !== 'discover' && section !== 'explore') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchScientificDatasets({ bodyId: selectedBodyId, limit: 6 }, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) setLiveDatasets(res.datasets);
        })
        .catch(() => {
          // Non-fatal
        });
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [section, selectedBodyId]);

  const unifiedDatasets = useMemo(() => {
    const obsEvidence = observationProductsToEvidenceDatasets(liveObservations);
    const seen = new Set(CURATED_DATASETS.map((d) => d.id));
    const merged: ScientificDataset[] = [...CURATED_DATASETS];
    for (const ds of [...liveDatasets, ...obsEvidence]) {
      if (!seen.has(ds.id)) {
        seen.add(ds.id);
        merged.push(ds);
      }
    }
    return merged;
  }, [liveDatasets, liveObservations]);

  useEffect(() => {
    const onPop = () => {
      const next = readInitialUrlState();
      setSectionState(next.section);
      setObserveViewMode(next.observeView);
      setSelectedBodyId(next.bodyId);
      setActiveQuestionId(next.questionId);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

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
        observeViewMode,
        setObserveViewMode,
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
        earth3dLayerId,
        setEarth3dLayerId,
        imageryDateStr,
        setImageryDateStr,
        liveObservations,
        observationsLoading,
        observationsNotice,
        observationDatesMeta,
        refreshObservations,
        liveDatasets,
        setLiveDatasets,
        unifiedDatasets,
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
