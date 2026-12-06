# TerraBeyond Worker API Documentation

All API routes live under `/api/v1/*` on the single Cloudflare Worker (`apps/worker`). Static frontend assets bypass the Worker via Workers Static Assets (`run_worker_first: ["/api/*"]`).

## Endpoints

### `GET /api/v1/health`

Returns Worker status, engine version, and optional binding presence (`kvCacheBound`, `workersAiEnabled`). Never exposes credentials.

### `GET /api/v1/providers`

Returns the verified `ProviderCapability[]` registry documenting rate limits, licenses, CORS policies, and contract verification statuses.

### `GET /api/v1/datasets/search`

Query parameters:

- `bodyId` (optional): canonical celestial body ID (`mercury`, `venus`, `earth`, `moon`, `mars`, `jupiter`, `saturn`, `uranus`, `neptune`, `pluto`, `sun`).
- `q` (optional, max 120 chars): free-text query.
- `limit` (1–20, default 8).
- `live` (`true` | `false`, default `true`).

Behavior:

- Searches bundled verified catalog (`CURATED_DATASETS`).
- When `live=true`, routes Earth queries to NASA Earthdata CMR (`cmr.earthdata.nasa.gov`) and planetary queries to NASA PDS Search API v1 (`pds.nasa.gov/api/search/1/classes/collection`) via host-allowlisted `fetchJsonWithResilience` (5 s timeout, 512 KB cap).
- Returns `status: "degraded_fallback"` with verified bundled datasets if upstream APIs time out or error.

### `GET /api/v1/space-weather/summary`

Queries NOAA SWPC `planetary_k_index_1m.json` (15-minute cache TTL). On upstream failure, returns `{ status: "unavailable", summary: null }` without substituting synthetic measurements.

### `POST /api/v1/ai/explain`

Request body (`<= 8 KB`): `{ question, bodyId, deterministicSummary, suppliedDatasetIds }`.

- Sanitizes untrusted strings against prompt injection (`sanitizeUntrustedScientificText`).
- When `WORKERS_AI_ENABLED !== "true"` or `AI` binding is absent (default), returns deterministic template `{ mode: "deterministic_template", ... }`.
- When enabled, runs Workers AI with a 4.5 s timeout, parses strict JSON (`AiExplanationResponseSchema`), strips any hallucinated citation IDs not in `suppliedDatasetIds`, and falls back to the deterministic template on error.
