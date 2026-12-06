import { Hono } from 'hono';
import { z } from 'zod';
import {
  ALL_PLANETARY_LAYERS,
  ENGINE_VERSION,
  TILE_MATRIX_DEFINITIONS,
  evaluateFreshnessStatus,
  getCelestialBody,
  getLayersForBody,
  getReferenceFrameForBody,
} from '@terrabeyond/domain';
import {
  HELIOVIEWER_CHANNELS,
  PROVIDER_CAPABILITIES,
  ProviderError,
  buildCanonicalCacheKey,
  fetchBodyObservations,
  queryEpicAvailableDates,
  queryNasaCmrEarthCollections,
  queryNoaaSpaceWeatherKp,
  queryPdsCollections,
  searchBundledDatasets,
  type ResilientFetchOptions,
} from '@terrabeyond/providers';
import {
  AiExplainRequestSchema,
  AiExplanationResponseSchema,
  generateDeterministicExplanation,
  sanitizeUntrustedScientificText,
  validateAiCitationsAgainstEvidence,
} from '@terrabeyond/research';

export interface WorkerBindings {
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
  TERRABEYOND_KV?: {
    get: (key: string, type: 'text') => Promise<string | null>;
    put: (key: string, value: string, opts?: { expirationTtl?: number }) => Promise<void>;
  };
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  };
  WORKERS_AI_ENABLED?: string;
  WORKERS_AI_MODEL?: string;
  CACHE_TTL_DATASETS_SECONDS?: string;
  CACHE_TTL_SPACE_WEATHER_SECONDS?: string;
  TERRABEYOND_USER_AGENT?: string;
  ALLOWED_ORIGIN?: string;
}

export interface WorkerRuntimeDeps {
  fetchImpl?: typeof fetch;
}

const DatasetSearchQuerySchema = z.object({
  bodyId: z.string().min(1).max(40).optional(),
  q: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
  offset: z.coerce.number().int().min(0).max(200).default(0),
  live: z.enum(['true', 'false']).default('true'),
});

const ObservationsLatestQuerySchema = z.object({
  bodyId: z.string().min(1).max(40).default('mars'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/)
    .optional(),
  sourceId: z.coerce.number().int().positive().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(12).default(6),
});

export function createWorkerApp(deps: WorkerRuntimeDeps = {}) {
  const app = new Hono<{ Bindings: WorkerBindings }>();

  app.use('/api/*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    const allowedOrigin = c.env?.ALLOWED_ORIGIN;
    const reqOrigin = c.req.header('Origin');
    if (reqOrigin && (!allowedOrigin || reqOrigin === allowedOrigin)) {
      c.header('Access-Control-Allow-Origin', allowedOrigin ?? reqOrigin);
      c.header('Vary', 'Origin');
    }
  });

  app.options('/api/*', (c) => {
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    return c.body(null, 204);
  });

  app.get('/api/v1/health', (c) => {
    const kvBound = Boolean(c.env?.TERRABEYOND_KV);
    const aiEnabled = Boolean(c.env?.AI) && c.env?.WORKERS_AI_ENABLED === 'true';
    return c.json({
      status: 'ok',
      service: 'terrabeyond-worker',
      engineVersion: ENGINE_VERSION,
      timestampUtc: new Date().toISOString(),
      capabilities: {
        kvCacheBound: kvBound,
        workersAiEnabled: aiEnabled,
      },
    });
  });

  app.get('/api/v1/providers', (c) => {
    return c.json({
      providers: PROVIDER_CAPABILITIES,
      retrievedAtUtc: new Date().toISOString(),
    });
  });

  app.get('/api/v1/layers', (c) => {
    const bodyId = c.req.query('bodyId')?.trim().toLowerCase();
    if (bodyId && !getCelestialBody(bodyId)) {
      return c.json({ error: `Unknown celestial body "${bodyId}".` }, 400);
    }
    const layers = bodyId ? getLayersForBody(bodyId) : ALL_PLANETARY_LAYERS;
    const referenceFrame = bodyId ? (getReferenceFrameForBody(bodyId) ?? null) : null;
    const matrixIds = new Set(
      layers.map((l) => l.tileMatrixDefinitionId).filter((id): id is string => Boolean(id)),
    );
    const tileMatrices = TILE_MATRIX_DEFINITIONS.filter((m) => matrixIds.has(m.id));
    c.header('Cache-Control', 'public, max-age=3600');
    return c.json({
      bodyId: bodyId ?? 'all',
      referenceFrame,
      layers,
      tileMatrices,
      retrievedAtUtc: new Date().toISOString(),
    });
  });

  app.get('/api/v1/observations/dates', async (c) => {
    const bodyId = (c.req.query('bodyId') ?? 'earth').trim().toLowerCase();
    if (!getCelestialBody(bodyId)) {
      return c.json({ error: `Unknown celestial body "${bodyId}".` }, 400);
    }
    const fetchOpts: ResilientFetchOptions = {
      fetchImpl: deps.fetchImpl,
      userAgent: c.env?.TERRABEYOND_USER_AGENT,
      timeoutMs: 5000,
      maxBytes: 262_144,
    };

    if (bodyId === 'earth') {
      try {
        const epicDates = await queryEpicAvailableDates(fetchOpts);
        c.header('Cache-Control', 'public, max-age=1800');
        return c.json({
          bodyId,
          availableDates: epicDates.slice(-45),
          supportsArbitraryDateSelection: true,
          earliestUtc: epicDates[0] ?? '2000-02-24',
          latestUtc: epicDates[epicDates.length - 1] ?? null,
          cadenceSummary: 'NASA GIBS daily since 2000-02-24; DSCOVR EPIC sunlit-disk dates listed.',
        });
      } catch {
        return c.json({
          bodyId,
          availableDates: [],
          supportsArbitraryDateSelection: true,
          earliestUtc: '2000-02-24',
          latestUtc: null,
          cadenceSummary:
            'EPIC date list temporarily unreachable; GIBS WMTS daily tiles remain selectable since 2000-02-24.',
        });
      }
    }

    if (bodyId === 'sun') {
      c.header('Cache-Control', 'public, max-age=1800');
      return c.json({
        bodyId,
        availableDates: [],
        supportsArbitraryDateSelection: true,
        earliestUtc: '2010-05-01',
        latestUtc: new Date().toISOString().slice(0, 10),
        channels: HELIOVIEWER_CHANNELS.map((ch) => ({
          sourceId: ch.sourceId,
          label: ch.label,
          wavelength: ch.wavelength,
        })),
        cadenceSummary:
          'SDO AIA/HMI near-real-time cadence since 2010-05-01; SOHO LASCO C2 since 1997.',
      });
    }

    return c.json({
      bodyId,
      availableDates: [],
      supportsArbitraryDateSelection: false,
      earliestUtc: null,
      latestUtc: null,
      cadenceSummary:
        'Historical/intermittent archival cadence; select from returned observation timestamps.',
    });
  });

  app.get('/api/v1/observations/latest', async (c) => {
    const parsed = ObservationsLatestQuerySchema.safeParse({
      bodyId: c.req.query('bodyId'),
      date: c.req.query('date'),
      sourceId: c.req.query('sourceId'),
      limit: c.req.query('limit'),
    });
    if (!parsed.success) {
      return c.json(
        { error: 'Invalid observation query parameters', details: parsed.error.flatten() },
        400,
      );
    }

    const { bodyId, date, sourceId, limit } = parsed.data;
    const norm = bodyId.toLowerCase();
    if (!getCelestialBody(norm)) {
      return c.json({ error: `Unknown celestial body "${bodyId}".` }, 400);
    }

    const ttlSec = norm === 'sun' ? 900 : norm === 'earth' || norm === 'mars' ? 3600 : 21600;
    const cacheKey = buildCanonicalCacheKey('observations', 'latest', {
      bodyId: norm,
      date,
      sourceId,
      limit,
    });

    if (c.env?.TERRABEYOND_KV) {
      try {
        const cached = await c.env.TERRABEYOND_KV.get(cacheKey, 'text');
        if (cached) {
          const obj = JSON.parse(cached) as Awaited<ReturnType<typeof fetchBodyObservations>> & {
            cachedAtUtc?: string;
          };
          const nowMs = Date.now();
          c.header('X-TerraBeyond-Cache', 'kv-hit');
          return c.json({
            ...obj,
            servedFromCache: true,
            observations: obj.observations.map((obs) => ({
              ...obs,
              deliveryStatus: evaluateFreshnessStatus(obs, nowMs, true),
            })),
          });
        }
      } catch {
        // Non-fatal KV fallback
      }
    }

    const fetchOpts: ResilientFetchOptions = {
      fetchImpl: deps.fetchImpl,
      userAgent: c.env?.TERRABEYOND_USER_AGENT,
      timeoutMs: 6000,
      maxBytes: 524_288,
    };

    const payload = await fetchBodyObservations(
      norm,
      { dateUtc: date, sourceId, limit },
      fetchOpts,
    );

    if (c.env?.TERRABEYOND_KV && payload.observations.length > 0) {
      try {
        await c.env.TERRABEYOND_KV.put(
          cacheKey,
          JSON.stringify({ ...payload, cachedAtUtc: new Date().toISOString() }),
          { expirationTtl: ttlSec },
        );
      } catch {
        // Non-fatal
      }
    }

    c.header('Cache-Control', `public, max-age=${Math.min(ttlSec, 1800)}`);
    c.header('X-TerraBeyond-Cache', payload.observations.length > 0 ? 'origin-live' : 'empty');
    return c.json({
      ...payload,
      servedFromCache: false,
    });
  });

  app.get('/api/v1/datasets/search', async (c) => {
    const parsedQuery = DatasetSearchQuerySchema.safeParse({
      bodyId: c.req.query('bodyId'),
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      offset: c.req.query('offset'),
      live: c.req.query('live'),
    });

    if (!parsedQuery.success) {
      return c.json(
        { error: 'Invalid query parameters', details: parsedQuery.error.flatten() },
        400,
      );
    }

    const { bodyId, q, limit, offset, live } = parsedQuery.data;
    if (bodyId && !getCelestialBody(bodyId)) {
      return c.json({ error: `Unknown celestial body "${bodyId}".` }, 400);
    }

    const bundled = searchBundledDatasets({ bodyId, query: q }).slice(offset, offset + limit);
    const ttlSec = Number(c.env?.CACHE_TTL_DATASETS_SECONDS ?? '21600') || 21600;
    const cacheKey = buildCanonicalCacheKey('datasets', 'search', {
      bodyId,
      q,
      limit,
      offset,
    });

    if (live === 'true' && c.env?.TERRABEYOND_KV) {
      try {
        const cached = await c.env.TERRABEYOND_KV.get(cacheKey, 'text');
        if (cached) {
          const parsedCached = JSON.parse(cached) as {
            retrievedAtUtc?: string;
            status: string;
            [k: string]: unknown;
          };
          const ageSec = parsedCached.retrievedAtUtc
            ? (Date.now() - Date.parse(parsedCached.retrievedAtUtc)) / 1000
            : ttlSec + 1;
          c.header('X-TerraBeyond-Cache', 'kv-hit');
          return c.json({
            ...parsedCached,
            status: ageSec > ttlSec ? 'stale' : 'cached',
            servedFromCache: true,
          });
        }
      } catch {
        // Ignore transient KV errors; degrade cleanly
      }
    }

    const fetchOpts: ResilientFetchOptions = {
      fetchImpl: deps.fetchImpl,
      userAgent: c.env?.TERRABEYOND_USER_AGENT,
      timeoutMs: 5000,
      maxBytes: 524_288,
    };

    let liveDatasets = [] as typeof bundled;
    let totalLiveHits: number | null = null;
    let upstreamStatus: 'live' | 'degraded_fallback' | 'bundled_only' =
      live === 'false' ? 'bundled_only' : 'live';
    let upstreamNotice: string | null = null;

    if (live === 'true') {
      try {
        if (bodyId === 'earth') {
          liveDatasets = await queryNasaCmrEarthCollections(
            q || 'Earth observation',
            limit,
            fetchOpts,
            offset,
          );
          totalLiveHits = null; // CMR collection feed does not populate guaranteed total hits cleanly in JSON feed body
        } else if (bodyId === 'sun') {
          upstreamStatus = 'bundled_only';
          totalLiveHits = null;
          upstreamNotice =
            'Solar Helioviewer & SWPC streams are served via /api/v1/observations/latest?bodyId=sun and /api/v1/space-weather/summary.';
        } else if (bodyId || (q && q.trim().length > 0)) {
          const pds = await queryPdsCollections(bodyId, limit, fetchOpts, q, offset);
          liveDatasets = pds.datasets;
          totalLiveHits = pds.totalHits;
        } else {
          upstreamStatus = 'bundled_only';
          totalLiveHits = null;
          upstreamNotice =
            'Select a celestial body or enter a keyword filter to query live NASA PDS / CMR archives.';
        }
      } catch (err) {
        upstreamStatus = 'degraded_fallback';
        totalLiveHits = null;
        upstreamNotice =
          err instanceof ProviderError
            ? `Upstream archive unavailable (${err.code}); serving verified bundled catalog.`
            : 'Upstream archive unreachable; serving verified bundled catalog.';
      }
    }

    const seen = new Set(bundled.map((d) => d.id));
    const merged = [...bundled, ...liveDatasets.filter((d) => !seen.has(d.id))].slice(0, 25);

    const payload = {
      status: upstreamStatus,
      notice: upstreamNotice,
      totalLiveHits,
      offset,
      count: merged.length,
      datasets: merged,
      retrievedAtUtc: new Date().toISOString(),
    };

    if (upstreamStatus === 'live' && c.env?.TERRABEYOND_KV) {
      try {
        await c.env.TERRABEYOND_KV.put(cacheKey, JSON.stringify(payload), {
          expirationTtl: ttlSec,
        });
      } catch {
        // Non-fatal
      }
    }

    c.header('Cache-Control', `public, max-age=${Math.min(ttlSec, 3600)}`);
    c.header('X-TerraBeyond-Cache', upstreamStatus === 'live' ? 'origin-live' : 'fallback');
    return c.json(payload);
  });

  app.get('/api/v1/space-weather/summary', async (c) => {
    const ttlSec = Number(c.env?.CACHE_TTL_SPACE_WEATHER_SECONDS ?? '900') || 900;
    const cacheKey = buildCanonicalCacheKey('noaa-swpc', 'kp', {});

    if (c.env?.TERRABEYOND_KV) {
      try {
        const cached = await c.env.TERRABEYOND_KV.get(cacheKey, 'text');
        if (cached) {
          const parsedCached = JSON.parse(cached) as {
            summary?: { provenance?: { retrievalTimeUtc?: string } } | null;
          };
          const retrieved = parsedCached.summary?.provenance?.retrievalTimeUtc;
          const ageSec = retrieved ? (Date.now() - Date.parse(retrieved)) / 1000 : ttlSec + 1;
          c.header('X-TerraBeyond-Cache', 'kv-hit');
          return c.json({
            ...parsedCached,
            status: ageSec > ttlSec ? 'stale' : 'cached',
            servedFromCache: true,
          });
        }
      } catch {
        // Ignore KV failure
      }
    }

    try {
      const summary = await queryNoaaSpaceWeatherKp({
        fetchImpl: deps.fetchImpl,
        userAgent: c.env?.TERRABEYOND_USER_AGENT,
        timeoutMs: 5000,
      });
      const payload = { status: 'live', summary };
      if (c.env?.TERRABEYOND_KV) {
        try {
          await c.env.TERRABEYOND_KV.put(cacheKey, JSON.stringify(payload), {
            expirationTtl: ttlSec,
          });
        } catch {
          // Non-fatal
        }
      }
      c.header('Cache-Control', `public, max-age=${ttlSec}`);
      return c.json(payload);
    } catch {
      return c.json({
        status: 'unavailable',
        summary: null,
        notice:
          'NOAA SWPC live feed currently unreachable; no synthetic space-weather numbers substituted.',
      });
    }
  });

  app.post('/api/v1/ai/explain', async (c) => {
    let rawBody: unknown;
    try {
      const text = await c.req.text();
      if (text.length > 8192) {
        return c.json({ error: 'Request payload exceeds 8 KB limit.' }, 413);
      }
      rawBody = JSON.parse(text);
    } catch {
      return c.json({ error: 'Malformed JSON body.' }, 400);
    }

    const parsed = AiExplainRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Invalid AI request', details: parsed.error.flatten() }, 400);
    }

    const deterministic = generateDeterministicExplanation(parsed.data);
    const aiEnabled = Boolean(c.env?.AI) && c.env?.WORKERS_AI_ENABLED === 'true';
    const model = c.env?.WORKERS_AI_MODEL ?? '@cf/meta/llama-3.1-8b-instruct';

    if (!aiEnabled || !c.env?.AI) {
      return c.json(deterministic);
    }

    try {
      const safeQuestion = sanitizeUntrustedScientificText(parsed.data.question);
      const safeSummary = sanitizeUntrustedScientificText(parsed.data.deterministicSummary);
      const aiResult = await Promise.race([
        c.env.AI.run(model, {
          messages: [
            {
              role: 'system',
              content:
                'You are a scientific assistant. Respond ONLY in JSON matching {explanation, keyUncertainties, citedDatasetIds, limitationsDisclosure}. Never invent measurements or dataset IDs not in the provided list.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                bodyId: parsed.data.bodyId,
                question: safeQuestion,
                deterministicSummary: safeSummary,
                allowedDatasetIds: parsed.data.suppliedDatasetIds,
              }),
            },
          ],
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('AI timeout')), 4500)),
      ]);

      const responseText =
        typeof aiResult === 'object' &&
        aiResult !== null &&
        'response' in aiResult &&
        typeof (aiResult as { response: unknown }).response === 'string'
          ? (aiResult as { response: string }).response
          : '';
      const candidate = AiExplanationResponseSchema.parse({
        ...JSON.parse(responseText),
        mode: 'workers_ai_verified',
      });
      return c.json(validateAiCitationsAgainstEvidence(candidate, parsed.data.suppliedDatasetIds));
    } catch {
      return c.json(deterministic);
    }
  });

  app.all('/api/*', (c) => {
    return c.json({ error: 'Not found' }, 404);
  });

  return app;
}
