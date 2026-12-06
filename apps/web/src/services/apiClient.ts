import {
  ALL_PLANETARY_LAYERS,
  TILE_MATRIX_DEFINITIONS,
  evaluateFreshnessStatus,
  getLayersForBody,
  getReferenceFrameForBody,
  type ObservationProduct,
  type PlanetaryLayer,
  type PlanetaryReferenceFrame,
  type ScientificDataset,
  type TileMatrixDefinition,
} from '@terrabeyond/domain';
import {
  buildCanonicalCacheKey,
  searchBundledDatasets,
  type SpaceWeatherSummary,
} from '@terrabeyond/providers';
import {
  cacheDatasetQueryResult,
  cacheObservationQueryResult,
  getCachedDatasetQueryResult,
  getCachedObservationQueryResult,
} from './storage.js';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export function buildApiUrl(pathWithLeadingSlash: string): string {
  return `${API_BASE}${pathWithLeadingSlash}`;
}

export interface DatasetQueryResponse {
  status: 'live' | 'cached' | 'stale' | 'degraded_fallback' | 'bundled_only' | 'local_offline';
  notice: string | null;
  totalLiveHits: number | null;
  datasets: ScientificDataset[];
  retrievedAtUtc: string;
}

export interface LayersApiResponse {
  bodyId: string;
  referenceFrame: PlanetaryReferenceFrame | null;
  layers: PlanetaryLayer[];
  tileMatrices: TileMatrixDefinition[];
  retrievedAtUtc: string;
}

export interface ObservationsApiResponse {
  bodyId: string;
  observations: ObservationProduct[];
  providerErrors: Array<{ providerId: string; message: string }>;
  retrievedAtUtc: string;
  servedFromCache: boolean;
  notice?: string | null;
}

export interface ObservationDatesResponse {
  bodyId: string;
  availableDates: string[];
  supportsArbitraryDateSelection: boolean;
  earliestUtc: string | null;
  latestUtc: string | null;
  channels?: Array<{ sourceId: number; label: string; wavelength: string }>;
  cadenceSummary: string;
}

export async function fetchScientificDatasets(
  params: { bodyId?: string; query?: string; limit?: number; offset?: number; live?: boolean },
  signal?: AbortSignal,
): Promise<DatasetQueryResponse> {
  const key = buildCanonicalCacheKey('client-datasets', 'search', {
    bodyId: params.bodyId,
    q: params.query,
    limit: params.limit ?? 8,
    offset: params.offset ?? 0,
  });
  const bundled = searchBundledDatasets({ bodyId: params.bodyId, query: params.query });

  if (params.live === false || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const cached = await getCachedDatasetQueryResult(key);
    const expired = cached ? Date.now() > Date.parse(cached.expiresAtUtc) : false;
    return {
      status: cached ? (expired ? 'stale' : 'cached') : 'local_offline',
      notice: cached
        ? `Offline/Cached (${expired ? 'stale' : 'within TTL'}): metadata stored ${cached.storedAtUtc.slice(0, 16)}Z.`
        : 'Offline mode: serving bundled verified PDS/CMR reference catalog.',
      totalLiveHits: null,
      datasets: cached ? cached.datasets : bundled,
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
    };
  }

  const sp = new URLSearchParams();
  if (params.bodyId) sp.set('bodyId', params.bodyId);
  if (params.query) sp.set('q', params.query);
  sp.set('limit', String(params.limit ?? 8));
  if (params.offset) sp.set('offset', String(params.offset));
  sp.set('live', 'true');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const res = await fetch(buildApiUrl(`/api/v1/datasets/search?${sp.toString()}`), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);

    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as DatasetQueryResponse;
    if (json.status === 'live') {
      await cacheDatasetQueryResult(key, json.datasets, 21600);
    }
    return json;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    const cached = await getCachedDatasetQueryResult(key);
    const expired = cached ? Date.now() > Date.parse(cached.expiresAtUtc) : false;
    return {
      status: cached ? (expired ? 'stale' : 'cached') : 'degraded_fallback',
      notice:
        'Scientific gateway unavailable or offline; serving verified bundled catalog' +
        (cached
          ? ` (+ ${expired ? 'stale' : 'cached'} query from ${cached.storedAtUtc.slice(0, 16)}Z).`
          : '.'),
      totalLiveHits: null,
      datasets: cached && cached.datasets.length > bundled.length ? cached.datasets : bundled,
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
    };
  }
}

export async function fetchBodyLayers(
  bodyId?: string,
  signal?: AbortSignal,
): Promise<LayersApiResponse> {
  const norm = bodyId?.toLowerCase();
  const bundledLayers = norm ? getLayersForBody(norm) : [...ALL_PLANETARY_LAYERS];
  const bundledFrame = norm ? (getReferenceFrameForBody(norm) ?? null) : null;
  const fallback: LayersApiResponse = {
    bodyId: norm ?? 'all',
    referenceFrame: bundledFrame,
    layers: bundledLayers,
    tileMatrices: [...TILE_MATRIX_DEFINITIONS],
    retrievedAtUtc: new Date().toISOString(),
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return fallback;
  }

  try {
    const qs = norm ? `?bodyId=${encodeURIComponent(norm)}` : '';
    const res = await fetch(buildApiUrl(`/api/v1/layers${qs}`), {
      signal,
      headers: { Accept: 'application/json' },
    });
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) return fallback;
    return (await res.json()) as LayersApiResponse;
  } catch {
    return fallback;
  }
}

export async function fetchLatestObservations(
  params: { bodyId: string; date?: string; sourceId?: number; limit?: number },
  signal?: AbortSignal,
): Promise<ObservationsApiResponse> {
  const norm = params.bodyId.toLowerCase();
  const key = buildCanonicalCacheKey('client-obs', 'latest', {
    bodyId: norm,
    date: params.date,
    sourceId: params.sourceId,
    limit: params.limit ?? 6,
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = await getCachedObservationQueryResult(key);
    const nowMs = Date.now();
    return {
      bodyId: norm,
      observations: cached
        ? cached.observations.map((o) => ({
            ...o,
            deliveryStatus: evaluateFreshnessStatus(o, nowMs, true),
          }))
        : [],
      providerErrors: [],
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
      servedFromCache: Boolean(cached),
      notice: cached
        ? `Offline: displaying cached observation metadata stored ${cached.storedAtUtc.slice(0, 16)}Z.`
        : 'Offline: no cached live observations for this target.',
    };
  }

  const sp = new URLSearchParams({ bodyId: norm, limit: String(params.limit ?? 6) });
  if (params.date) sp.set('date', params.date);
  if (params.sourceId) sp.set('sourceId', String(params.sourceId));

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const res = await fetch(buildApiUrl(`/api/v1/observations/latest?${sp.toString()}`), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);

    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as ObservationsApiResponse;
    if (json.observations.length > 0 && !json.servedFromCache) {
      const ttl = norm === 'sun' ? 900 : norm === 'earth' || norm === 'mars' ? 3600 : 21600;
      await cacheObservationQueryResult(key, json.observations, ttl);
    }
    return json;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    const cached = await getCachedObservationQueryResult(key);
    const nowMs = Date.now();
    return {
      bodyId: norm,
      observations: cached
        ? cached.observations.map((o) => ({
            ...o,
            deliveryStatus: evaluateFreshnessStatus(o, nowMs, true),
          }))
        : [],
      providerErrors: [{ providerId: 'gateway', message: 'Live observation gateway unreachable' }],
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
      servedFromCache: Boolean(cached),
      notice: cached
        ? `Gateway unreachable: serving cached observation metadata from ${cached.storedAtUtc.slice(0, 16)}Z.`
        : 'Observation gateway unreachable and no local cache exists for this query.',
    };
  }
}

export async function fetchObservationDates(
  bodyId: string,
  signal?: AbortSignal,
): Promise<ObservationDatesResponse | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const res = await fetch(
      buildApiUrl(`/api/v1/observations/dates?bodyId=${encodeURIComponent(bodyId)}`),
      { signal, headers: { Accept: 'application/json' } },
    );
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) return null;
    return (await res.json()) as ObservationDatesResponse;
  } catch {
    return null;
  }
}

export async function fetchSpaceWeatherSummary(): Promise<{
  status: 'live' | 'cached' | 'stale' | 'unavailable';
  summary: SpaceWeatherSummary | null;
  notice?: string;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'unavailable',
      summary: null,
      notice: 'Offline: live NOAA SWPC Kp feed unavailable.',
    };
  }
  try {
    const res = await fetch(buildApiUrl('/api/v1/space-weather/summary'));
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as {
      status: 'live' | 'cached' | 'stale' | 'unavailable';
      summary: SpaceWeatherSummary | null;
      notice?: string;
    };
  } catch {
    return {
      status: 'unavailable',
      summary: null,
      notice: 'Live NOAA SWPC endpoint unreachable.',
    };
  }
}
