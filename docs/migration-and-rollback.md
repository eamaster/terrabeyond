# Storage Migration & Release Rollback Guide (`v2 -> v3`)

## 1. Non-Destructive IndexedDB Schema Upgrade (`terrabeyond-db`)

`apps/web/src/services/storage.ts` upgrades IndexedDB schema version from `2` (`v2.1.0`) to `3` (`v3.0.0`) inside a guarded `upgrade(db)` transaction:

- **Preserved v2 Object Stores (Zero data modification or deletion):**
  - `notes` (`keyPath: 'id'`)
  - `customQuestions` (`keyPath: 'id'`)
  - `cachedDatasets` (`keyPath: 'cacheKey'`)
  - `cachedObservations` (`keyPath: 'cacheKey'`)
  - `savedObservations` (`keyPath: 'id'`)
- **Additive v3 Object Stores:**
  - `missionDrafts` (`keyPath: 'id'`, max 25 LRU)
  - `spacecraftConfigs` (`keyPath: 'id'`)
  - `simulationRuns` (`keyPath: 'id'`, max 10 LRU)
  - `designAlternatives` (`keyPath: 'id'`, max 20 LRU)

All stores check `if (!db.objectStoreNames.contains(...))` before creation, ensuring safe forward migration on existing browsers and automated Playwright verification (`tests/e2e/spacecraft-engineering.spec.ts`).

## 2. Branch-Isolated Delivery & Rollback Strategy

- V2.2 and V3.0.0 changes live on `feat/v3-spacecraft-engineering`. Production `main`, deployed GitHub Pages sites, and the production Cloudflare Worker remain untouched until every automated check and release gate passes on the exact PR candidate SHA.
- **PWA / Browser Cache Recovery:** New builds regenerate Workbox precache hashes (`sw.js`), evicting outdated chunks cleanly without corrupting `terrabeyond-db`. When IndexedDB is blocked or unavailable, `storage.ts` falls back gracefully with user-visible persistence warnings.
- **Cloudflare Worker Rollback:** Because the Worker endpoints (`/api/*`) remain backwards-compatible and stateless regarding IndexedDB client drafts, rolling back `apps/worker` via `wrangler rollback` (if deployed) leaves persisted browser notes and drafts intact.
- **Manifest Portability:** Users can always export/import self-contained `terrabeyond-mission-simulation-v3` SHA-256 verified JSON manifests across versions, subject to catalog ID, derived-property, and lifecycle verification.
