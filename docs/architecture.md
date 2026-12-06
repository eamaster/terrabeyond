# TerraBeyond Architecture Overview

TerraBeyond is organized as a modular TypeScript `pnpm` monorepo designed around **one canonical scientific data model**, **browser-first deterministic computation**, and a **thin Cloudflare Worker gateway** compatible with the Cloudflare Free plan.

## Workspace Layers

1. **`packages/domain` (`@terrabeyond/domain`)**: Single source of truth for CODATA/IAU/DE441 physical constants, lossless unit conversions, all 24 Zod scientific schemas (including explicit `available | unavailable | unknown | not_applicable` semantics), and the validated 11-body celestial registry (`scientific-data/celestial-bodies.json`).
2. **`packages/astronomy` (`@terrabeyond/astronomy`)**: Local deterministic wrapper around `astronomy-engine` computing heliocentric J2000 equatorial/ecliptic states, geocentric geometric vs apparent coordinates, one-way/two-way light time, topocentric horizon visibility, IAU WGCCRE body orientations, orbital path samples, and oppositions/elongations.
3. **`packages/visualisation` (`@terrabeyond/visualisation`)**: Pure scientific-to-render coordinate transforms separating unscaled physics from `Overview`, `Relative Size`, and `Physical Distance` (with camera-relative floating origin), radial Saturn ring UV mapping, and bounded LRU GPU texture budgeting.
4. **`packages/providers` (`@terrabeyond/providers`)**: Provider capability registry and SSRF-safe, host-allowlisted HTTP resilience layer (`fetchJsonWithResilience`) integrating NASA PDS Search v1, NOAA SWPC, NASA Earthdata CMR, and verified bundled catalogs.
5. **`packages/observation` (`@terrabeyond/observation`)**: Knowledge-Gap coverage grid calculator and 10-check Planetary Change Detection compatibility validator (executed in a browser Web Worker).
6. **`packages/evidence` (`@terrabeyond/evidence`)**: Observation-to-Discovery requirement assessment and the 10-step Next Best Observation Engine with physical capability gating and 4-profile sensitivity analysis.
7. **`packages/mission` (`@terrabeyond/mission`)**: Analytical Hohmann + synodic alignment calculator, universal-variable 3D Keplerian Lambert solver, Tsiolkovsky mass sizing, NASA BVAD human survival sizing, planetary resource intelligence, and Mission Evidence Graph traversal.
8. **`packages/research` (`@terrabeyond/research`)**: Unit-compatible planetary comparisons, deterministic JSON/CSV/Markdown/Manifest exporters with input digest hashing, and prompt-injection-safe optional AI explanation contracts.
9. **`packages/ui` (`@terrabeyond/ui`)**: Shared accessible scientific classification badges and quantified value displays.
10. **`apps/web` (`@terrabeyond/web`)**: React 19 + Vite 7 + Tailwind v4 + lazy-loaded Three.js/R3F + lazy-loaded OpenLayers + PWA (`vite-plugin-pwa`) + IndexedDB (`idb`) frontend.
11. **`apps/worker` (`@terrabeyond/worker`)**: Hono Cloudflare Worker routing `/api/v1/*` while serving built frontend static assets directly via Cloudflare Workers Static Assets (`run_worker_first: ["/api/*"]`).

## Architectural Decision Records

- [ADR 0001 — Browser-First Computation & Single Cloudflare Worker](adr/0001-browser-first-cloudflare-worker-architecture.md)
- [ADR 0002 — Canonical Scientific Domain & Missing-Data Semantics](adr/0002-canonical-scientific-domain-and-missing-data-semantics.md)
- [ADR 0003 — Astronomy Engine & Scientific/Render Coordinate Separation](adr/0003-astronomy-engine-and-3d-coordinate-separation.md)
- [ADR 0004 — Explainable NBO Scoring & Deterministic Mission Evidence Graph](adr/0004-explainable-nbo-and-mission-evidence-graph.md)
