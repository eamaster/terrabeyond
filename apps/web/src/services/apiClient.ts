import type { ScientificDataset } from '@terrabeyond/domain';
import { searchBundledDatasets, type SpaceWeatherSummary } from '@terrabeyond/providers';
import { cacheDatasetQueryResult, getCachedDatasetQueryResult } from './storage.js';

export interface DatasetQueryResponse {
  status: 'live' | 'degraded_fallback' | 'bundled_only' | 'local_offline';
  notice: string | null;
  totalLiveHits: number;
  datasets: ScientificDataset[];
  retrievedAtUtc: string;
}

export async function fetchScientificDatasets(
  params: { bodyId?: string; query?: string; limit?: number; live?: boolean },
  signal?: AbortSignal,
): Promise<DatasetQueryResponse> {
  const key = `${params.bodyId ?? 'all'}:${(params.query ?? '').toLowerCase()}`;
  const bundled = searchBundledDatasets({ bodyId: params.bodyId, query: params.query });

  if (params.live === false || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const cached = await getCachedDatasetQueryResult(key);
    return {
      status: 'local_offline',
      notice: cached
        ? `Offline mode: serving cached metadata from ${cached.storedAtUtc.slice(0, 16)}Z and bundled catalog.`
        : 'Offline mode: serving bundled verified PDS/CMR reference catalog.',
      totalLiveHits: 0,
      datasets: cached ? cached.datasets : bundled,
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
    };
  }

  const sp = new URLSearchParams();
  if (params.bodyId) sp.set('bodyId', params.bodyId);
  if (params.query) sp.set('q', params.query);
  sp.set('limit', String(params.limit ?? 8));
  sp.set('live', 'true');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const res = await fetch(`/api/v1/datasets/search?${sp.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as DatasetQueryResponse;
    await cacheDatasetQueryResult(key, json.datasets);
    return json;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    const cached = await getCachedDatasetQueryResult(key);
    return {
      status: 'degraded_fallback',
      notice:
        'Scientific gateway unavailable or offline; serving verified bundled catalog' +
        (cached ? ` (+ cached query from ${cached.storedAtUtc.slice(0, 16)}Z).` : '.'),
      totalLiveHits: 0,
      datasets: cached && cached.datasets.length > bundled.length ? cached.datasets : bundled,
      retrievedAtUtc: cached?.storedAtUtc ?? new Date().toISOString(),
    };
  }
}

export async function fetchSpaceWeatherSummary(): Promise<{
  status: 'live' | 'unavailable';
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
    const res = await fetch('/api/v1/space-weather/summary');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as {
      status: 'live' | 'unavailable';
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
