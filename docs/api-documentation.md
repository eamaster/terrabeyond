# TerraBeyond Worker API Documentation (`v2.1`)

All API routes live under `/api/v1/*` on the single Cloudflare Worker (`apps/worker`). Static frontend assets bypass the Worker via Cloudflare Workers Static Assets (`run_worker_first: ["/api/*"]`).

## Security & Resilience Invariants

- Strict host allowlist (`ALLOWED_UPSTREAM_HOSTS`) validating `https:` and blocking private/loopback IPs.
- Manual redirect handling (`redirect: "manual"`, max 3 hops, every `Location` re-checked against `ALLOWED_UPSTREAM_HOSTS`).
- Streaming byte caps via `ReadableStream` (`<= 512 KB` default), HTML-on-200 error rejection, pre-aborted signal short-circuiting, and canonical cache keys (`tb:v2:...`).
- Optional `TERRABEYOND_KV` binding preserves explicit `cached` and `stale` `deliveryStatus` degradation when entries expire or upstream APIs fail.

## Endpoints

### `GET /api/v1/health`

Returns Worker status, engine version (`2.1.0`), and optional binding presence (`kvCacheBound`, `workersAiEnabled`). Never exposes credentials.

### `GET /api/v1/providers`

Returns the verified `ProviderCapability[]` registry documenting rate limits, licenses, CORS policies, and contract verification statuses across all 16 catalogued scientific providers.

### `GET /api/v1/layers`

Query parameter: `bodyId` (optional).
Returns matching `PlanetaryLayer[]`, body-specific `PlanetaryReferenceFrame` (`IAU_MARS_2000`, `IAU_MOON_2000`, `WGS84`, etc.), and verified `TileMatrixDefinition[]` (`gibs-epsg4326-250m` `512px`, `trek-eq-default028mm-z5/z7/z8` `256px`).

### `GET /api/v1/observations/latest`

Query parameters:

- `bodyId` (required): canonical celestial body ID.
- `date` (optional, YYYY-MM-DD or ISO timestamp): requested acquisition date where supported (Earth EPIC, Sun Helioviewer).
- `sourceId` (optional integer): Helioviewer solar observatory/wavelength channel (`13`, `11`, `10`, `19`, `18`, `4`).
- `limit` (1–12, default `6`).

Behavior:

- Dispatches only to contract-verified providers for the selected body (Sun: Helioviewer; Earth: DSCOVR EPIC; Mars: Perseverance, Curiosity, PDS ODE HiRISE, STScI MAST; Moon: PDS ODE LRO Diviner; Mercury: PDS ODE MESSENGER MDIS; Venus: PDS ODE Magellan C1MIDR; Outer planets & Pluto: PDS OPUS + STScI MAST).
- Preserves truthful `classification` and `deliveryStatus` (`near_real_time`, `recently_published`, `historical_observation`, `cached`, `stale`) without ever relabelling historical flybys as real-time.
- Returns `providerErrors` transparently on partial upstream failures.

### `GET /api/v1/observations/dates`

Query parameter: `bodyId` (required).
Returns available observation dates (EPIC natural dates), solar wavelength channel metadata (Helioviewer), `supportsArbitraryDateSelection`, and explicit cadence summary.

### `GET /api/v1/datasets/search`

Query parameters:

- `bodyId` (optional): canonical celestial body ID.
- `q` (optional, max 120 chars): free-text search applied to both bundled and live queries (PDS `title eq "*...*"` predicate, CMR `keyword`).
- `limit` (1–20, default 8), `offset` (0–200, default 0).
- `live` (`true` | `false`, default `true`).

Behavior:

- Searches bundled verified catalog (`CURATED_DATASETS`). When `live=false` (or no live upstream queried), returns `status: "bundled_only"` and `totalLiveHits: null`.
- When `live=true`, routes Earth queries to NASA Earthdata CMR (`offset` supported) and planetary queries to NASA PDS Search API v1 (`pds.nasa.gov/api/search/1/classes/collection`) via `fetchJsonWithResilience`.
- Returns `status: "degraded_fallback"` with verified bundled datasets if upstream APIs time out or error.

### `GET /api/v1/space-weather/summary`

Queries NOAA SWPC `planetary_k_index_1m.json` (15-minute cache TTL). On upstream failure, returns `{ status: "unavailable", summary: null }` without substituting synthetic measurements.

### `POST /api/v1/ai/explain`

Request body (`<= 8 KB`): `{ question, bodyId, deterministicSummary, suppliedDatasetIds }`.

- Sanitizes untrusted strings against prompt injection (`sanitizeUntrustedScientificText`).
- When `WORKERS_AI_ENABLED !== "true"` or `AI` binding is absent (default), returns deterministic template `{ mode: "deterministic_template", ... }`.
- When enabled, runs Workers AI with a 4.5 s timeout, parses strict JSON (`AiExplanationResponseSchema`), strips any hallucinated citation IDs not in `suppliedDatasetIds`, and falls back to the deterministic template on error.
