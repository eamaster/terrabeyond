# TerraBeyond

**Observe further. Understand better. Explore smarter.**

- **Primary Web Application (Custom Domain):** https://hesam.me/terrabeyond/
- **GitHub Pages Mirror (Redirects to `hesam.me`):** https://eamaster.github.io/terrabeyond/
- **Cloudflare Worker + Static Gateway:** https://terrabeyond.smah0085.workers.dev

TerraBeyond (`v3.0.0`) is an open-source 3D solar system observatory, multi-planet scientific mapping environment, planetary intelligence platform, and observation-driven conceptual spacecraft engineering laboratory. Rather than acting as a passive sky simulator or static factsheet, TerraBeyond connects live and archived spacecraft/telescope observations, multi-planet WMTS/WMS mapping, deterministic astronomical calculations, scientific knowledge-gap identification, future observation prioritisation, modular conceptual spacecraft sizing, and deterministic mission simulation inside a browser-first, offline-capable application built for the Cloudflare Free plan.

> **Research Disclosure:** TerraBeyond is unaccredited open-source research software (`unaccredited_open_source_research_software`) intended for education, scientific exploration, and conceptual Phase-A trade studies — **not** flight-certified spacecraft engineering or human-rating software.

## Core Scientific Capabilities

1. **Observe (3D Solar System, Scientific Map & Latest Observations)**
   - **Globe (`3D/2D`):** Real-time local calculation of heliocentric, geocentric, and observer-relative ephemerides via `Astronomy Engine` (benchmarked against 40 NASA/JPL Horizons DE441 state vectors). Renders Sun, all eight planets, Moon, and Pluto with progressive WebP reference textures, optional Earth 3D NASA GIBS satellite WMS projection, 3D observation footprints, radial-UV Saturn rings, explicit scale-mode disclosures (`Overview`, `Relative Size`, `Physical Distance` with floating origin), and automatic 2D Ecliptic Planisphere fallback.
   - **Scientific Map (`OpenLayers`):** Capability-driven multi-planet WMTS/WMS mapping across Earth (`NASA GIBS EPSG:4326 512px` tiles), Mars (`NASA Trek Viking / MOLA`), Moon (`NASA Trek LROC WAC / LOLA`), Mercury (`NASA Trek MESSENGER MDIS`), and Venus (`USGS Astrogeology Magellan SAR / Topography`), plus static equirectangular fallback for outer planets, overlay opacity control, date selector, antimeridian-split footprints, and body-specific planetocentric/planetographic (`east_180`, `east_360`, `west_360`) coordinate readouts.
   - **Latest Observations (`ObservationViewer`):** Contract-verified live and historical imagery products across all 11 primary bodies (`NASA DSCOVR EPIC`, `Helioviewer SDO/SOHO`, `PDS ODE`, `NASA Mars 2020 Perseverance / MSL Curiosity`, `PDS OPUS`, `STScI MAST HST/JWST`), separated by `ScientificClassification` and `DeliveryFreshnessStatus` (`near_real_time`, `recently_published`, `historical_observation`, `cached`, `stale`), with Side-by-Side and Swipe visual comparison and bounded IndexedDB offline saving.

2. **Discover (Observation-to-Discovery & Next Best Observation Engine)**
   - Evaluates structured `EvidenceRequirement` criteria against curated catalogs, live NASA PDS / Earthdata CMR archives, and calibrated georeferenced observation footprints.
   - Distinguishes satisfied evidence, resolution/modality gaps, scientific contradictions, and incomplete archive search uncertainty.
   - Prioritises candidate future observations with physical feasibility gating before scoring, explicit theoretical-visibility disclaimers, and 4-profile sensitivity analysis.
   - Explicitly isolates synthetic educational raster change-detection fixtures (Browser Web Worker enforcing 10 compatibility checks) from live qualitative browse comparisons.

3. **Explore — 5-Stage Observation-Driven Spacecraft Engineering (`Mission -> Spacecraft -> Simulation -> Analysis -> Research Report`)**
   - **Mission & Trajectory:** Analytical Hohmann + synodic alignment, universal-variable 3D Keplerian Lambert solver with independent outbound/return legs, explicit flyby vs capture and unconverged-solver rejection, contextual departure windows, explicit phase durations, and capability enforcement disabling solid-surface missions on gas/ice giants.
   - **Modular Spacecraft Assembly (`3D & 2D`):** 13 subsystem categories across attributed NASA/ESA conceptual technologies (`spacecraft-components.json`), dependency & incompatibility checks, lazy Three.js procedural 3D assembly viewer (`Spacecraft3DViewer` with 1:1 quantity meshes and WebGL context recovery), and accessible 2D SVG schematic (`Spacecraft2DFallback`).
   - **Deterministic Web Worker Simulation:** Cooperative cancellable offline Web Worker executing trajectory-synced samples (`0` API calls during simulation/playback), timeline scrubber, phase ledger, single-pass backward per-burn FPR mass closure (`residual < 1e-6 kg`), day-by-day coupled solar/MMRTG/battery SOC conservation, Stefan-Boltzmann thermal rejection, geometric Friis FSPL with honest `unknown` operational link status, and BVAD/GCR radiation budgets.
   - **Observation-Driven Analysis & Credibility Reporting:** Curated observation-to-subsystem evidence links (`observation-engineering-rules.json`), off-thread parameter sensitivity sweeps (`component_quantity`, `environmental_degradation`, `engineering_parameter`), 9 assumed contingency evaluations, `>=2`-design Pareto comparison (`IndexedDB v3`), NASA-STD-7009B aligned model credibility records, reproducible JSON/CSV/Markdown exports, and canonical `SHA-256` verified JSON manifest import/export bound to immutable `SimulationRunEnvelope` snapshots.

4. **Research (Comparative Planetary Laboratory & Reproducible Exports)**
   - Unit- and definition-compatible cross-planet comparison table and relative diameter visualiser.
   - Debounced abortable dataset search (`q`, `offset`, `totalLiveHits: number | null` semantics), local IndexedDB research notes & saved offline observations, offline storage management, and deterministic JSON, CSV, Markdown, and Portable Research Manifest exports.

## Architecture & Free-Tier Compatibility

- **Browser-first computation:** 3D rendering, orbital animation, astronomical ephemeris calculations, planetary geodesy, Lambert trajectories, evidence assessment, and change detection run locally in the browser with zero per-frame API calls.
- **Direct browser tile delivery + Single Cloudflare Worker gateway:** Direct CORS-enabled WMTS/WMS tile servers (`gibs.earthdata.nasa.gov`, `trek.nasa.gov`, `planetarymaps.usgs.gov`) load directly in OpenLayers at zero Worker invocation cost. Dynamic metadata and CORS-restricted observation APIs route through `apps/worker` (`run_worker_first: ["/api/*"]`) with manual redirect SSRF protection, 512 KB byte caps, and TTL caching.
- **Dual-origin ready (`hesam.me/terrabeyond/` & `terrabeyond.smah0085.workers.dev`):** `VITE_BASE_PATH` builds clean subpath bundles for GitHub Pages (`docs` / CI `deploy-pages`), while `VITE_API_BASE_URL` connects subpath origins to the Worker gateway.

## Quick Start

```bash
pnpm install
pnpm dev          # Start frontend dev server (root /)
pnpm test         # Run unit & property tests
pnpm test:science # Run JPL Horizons, geodesy, mission & evidence benchmarks
pnpm verify       # Full CI verification gate (format, lint, typecheck, tests, build, perf, security, Playwright, Wrangler dry-run)

# GitHub Pages / custom subpath build:
VITE_BASE_PATH=/terrabeyond/ VITE_API_BASE_URL=https://terrabeyond.smah0085.workers.dev pnpm build
```

## Documentation Index

- [Architecture Overview](docs/architecture.md), [ADR 0001](docs/adr/0001-browser-first-cloudflare-worker-architecture.md) & [ADR 0005 — Dynamic Planetary Imagery & Layer Architecture](docs/adr/0005-dynamic-planetary-imagery-and-layer-architecture.md)
- [Scientific Methodology](docs/scientific-methodology.md), [Model Limitations](docs/scientific-limitations.md) & [Model Credibility Records](docs/model-credibility-records.md)
- [Prior-Art Assessment](docs/prior-art.md) & [Storage Migration & Rollback Guide](docs/migration-and-rollback.md)
- [Data Providers, Policies & 11-Body Capability Matrix](docs/data-providers.md) & [Asset Attribution](docs/asset-attribution.md)
- [3D Rendering Architecture](docs/3d-rendering-architecture.md) & [UI/UX Specification](docs/ui-ux-specification.md)
- [API Documentation](docs/api-documentation.md) & [Cloudflare Free-Tier & Imagery Request Budget](docs/cloudflare-budget-and-deployment.md)
- [Security Threat Model](docs/security-threat-model.md) & [Requirements Traceability](docs/requirements-traceability.md)
- [Scientific Benchmark Report](docs/scientific-benchmark-report.md), [Performance Report](docs/performance-report.md) & [Final Verification Report](docs/verification-report.md)

## Disclaimer

TerraBeyond is an open-source scientific research and exploration platform. It is **not** certified flight navigation software, **not** landing-site certification software, **cannot** command or schedule spacecraft, and **does not** imply endorsement by NASA, JPL, ESA, JAXA, NOAA, STScI, WUSTL, SETI, or USGS.
