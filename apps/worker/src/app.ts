import { Hono } from 'hono';
import { z } from 'zod';
import { ENGINE_VERSION, getCelestialBody } from '@terrabeyond/domain';
import {
  PROVIDER_CAPABILITIES,
  ProviderError,
  buildCanonicalCacheKey,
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
  live: z.enum(['true', 'false']).default('true'),
});

export function createWorkerApp(deps: WorkerRuntimeDeps = {}) {
  const app = new Hono<{ Bindings: WorkerBindings }>();

  // Security headers on every API response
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

  app.get('/api/v1/datasets/search', async (c) => {
    const parsedQuery = DatasetSearchQuerySchema.safeParse({
      bodyId: c.req.query('bodyId'),
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      live: c.req.query('live'),
    });

    if (!parsedQuery.success) {
      return c.json(
        { error: 'Invalid query parameters', details: parsedQuery.error.flatten() },
        400,
      );
    }

    const { bodyId, q, limit, live } = parsedQuery.data;
    if (bodyId && !getCelestialBody(bodyId)) {
      return c.json({ error: `Unknown celestial body "${bodyId}".` }, 400);
    }

    const bundled = searchBundledDatasets({ bodyId, query: q }).slice(0, limit);
    const ttlSec = Number(c.env?.CACHE_TTL_DATASETS_SECONDS ?? '21600') || 21600;
    const cacheKey = buildCanonicalCacheKey('datasets', 'search', { bodyId, q, limit });

    // Check optional KV cache first
    if (live === 'true' && c.env?.TERRABEYOND_KV) {
      try {
        const cached = await c.env.TERRABEYOND_KV.get(cacheKey, 'text');
        if (cached) {
          c.header('X-TerraBeyond-Cache', 'kv-hit');
          return c.json(JSON.parse(cached));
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
    let totalLiveHits = 0;
    let upstreamStatus: 'live' | 'degraded_fallback' | 'bundled_only' =
      live === 'false' ? 'bundled_only' : 'live';
    let upstreamNotice: string | null = null;

    if (live === 'true') {
      try {
        if (bodyId === 'earth') {
          liveDatasets = await queryNasaCmrEarthCollections(q || 'terra', limit, fetchOpts);
          totalLiveHits = liveDatasets.length;
        } else if (bodyId && bodyId !== 'sun') {
          const pds = await queryPdsCollections(bodyId, limit, fetchOpts);
          liveDatasets = pds.datasets;
          totalLiveHits = pds.totalHits;
        } else if (bodyId === 'sun') {
          upstreamStatus = 'bundled_only';
          upstreamNotice =
            'Solar operational indices are served via /api/v1/space-weather/summary.';
        }
      } catch (err) {
        upstreamStatus = 'degraded_fallback';
        upstreamNotice =
          err instanceof ProviderError
            ? `Upstream archive unavailable (${err.code}); serving verified bundled catalog.`
            : 'Upstream archive unreachable; serving verified bundled catalog.';
      }
    }

    // Deduplicate by dataset id, bundled first
    const seen = new Set(bundled.map((d) => d.id));
    const merged = [...bundled, ...liveDatasets.filter((d) => !seen.has(d.id))].slice(0, 25);

    const payload = {
      status: upstreamStatus,
      notice: upstreamNotice,
      totalLiveHits,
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
          c.header('X-TerraBeyond-Cache', 'kv-hit');
          return c.json(JSON.parse(cached));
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
      // Graceful fallback to deterministic template
      return c.json(deterministic);
    }
  });

  // Unapproved proxy paths are explicitly rejected
  app.all('/api/*', (c) => {
    return c.json({ error: 'Not found' }, 404);
  });

  return app;
}
