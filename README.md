# TerraBeyond

**Observe further. Understand better. Explore smarter.**

**Live Observatory:** https://terrabeyond.smah0085.workers.dev

TerraBeyond is an open-source 3D solar system observatory and planetary scientific intelligence platform. Rather than acting as a passive sky simulator or static factsheet, TerraBeyond connects real planetary observations, deterministic astronomical calculations, scientific knowledge-gap identification, future observation prioritisation, and preliminary interplanetary exploration analysis inside a browser-first, offline-capable application built for the Cloudflare Free plan.

## Core Scientific Capabilities

1. **Observe (Interactive 3D Solar System & Planetary Explorer)**
   - Real-time local calculation of heliocentric, geocentric, and observer-relative ephemerides via `Astronomy Engine` (benchmarked against NASA/JPL Horizons DE441).
   - Three.js / React Three Fiber 3D scene featuring the Sun, all eight planets, Earth's Moon, and Pluto with progressively loaded WebP textures, radial-UV Saturn rings, explicit scale-mode disclosures (`Overview`, `Relative Size`, `Physical Distance` with floating origin), and automatic 2D Ecliptic Planisphere fallback.
   - Synchronised scientific inspector with Earth-to-target distance, one-way/two-way light time, topocentric horizon/rise/transit/set, physical parameters with explicit `Unavailable` / `Not Applicable` states, and dataset provenance.

2. **Discover (Observation-to-Discovery & Next Best Observation Engine)**
   - Evaluates structured `EvidenceRequirement` criteria against curated and live NASA PDS / Earthdata CMR archives.
   - Distinguishes satisfied evidence, resolution/modality gaps, scientific contradictions, and incomplete archive search uncertainty.
   - Prioritises candidate future observations with physical feasibility gating before scoring, explicit theoretical-visibility disclaimers, and 4-profile sensitivity analysis.
   - Includes a lazy-loaded OpenLayers equirectangular Knowledge-Gap Map and Web Worker-powered Planetary Change Detection enforcing 10 compatibility checks before quantitative differencing.

3. **Explore (Interplanetary Travel Laboratory & Mission Evidence Graph)**
   - Analytical Hohmann transfer + ephemeris phase-alignment window analysis and universal-variable 3D Keplerian Lambert trajectory solver with Tsiolkovsky mass sizing.
   - Capability-driven enforcement disabling solid-surface landing scenarios for gas/ice giants (`Jupiter`, `Saturn`, `Uranus`, `Neptune`) and the Sun.
   - Parameterised NASA BVAD human life-support consumables, Planetary Resource Intelligence (TRL & COSPAR planetary protection), and deterministic Mission Evidence Graph dependency tracing.

4. **Research (Comparative Planetary Laboratory & Reproducible Exports)**
   - Unit- and definition-compatible cross-planet comparison table and relative diameter visualiser.
   - Debounced abortable dataset search (live PDS/CMR with automatic offline/degraded fallback), local IndexedDB research notes, offline storage management, and deterministic JSON, CSV, Markdown, and Portable Research Manifest exports.

## Architecture & Free-Tier Compatibility

- **Browser-first computation:** 3D rendering, orbital animation, astronomical ephemeris calculations, Lambert trajectories, evidence assessment, and change detection run locally in the browser with zero per-frame API calls.
- **Single Cloudflare Worker gateway:** Validates inputs, enforces SSRF host allowlists (`pds.nasa.gov`, `services.swpc.noaa.gov`, `cmr.earthdata.nasa.gov`), caches metadata, and optionally enhances explanations with Workers AI while static assets bypass Worker invocation.
- **Zero mandatory paid services:** All core workflows operate without KV, D1, R2, Durable Objects, or Workers AI bindings.

## Quick Start

```bash
pnpm install
pnpm dev          # Start frontend dev server
pnpm test         # Run unit & property tests
pnpm test:science # Run JPL Horizons, mission & evidence benchmarks
pnpm verify       # Full CI verification gate (format, lint, typecheck, tests, build, perf, security, Playwright, Wrangler dry-run)
```

## Documentation Index

- [Architecture Overview](docs/architecture.md) & [ADRs](docs/adr/0001-browser-first-cloudflare-worker-architecture.md)
- [Scientific Methodology](docs/scientific-methodology.md) & [Model Limitations](docs/scientific-limitations.md)
- [Prior-Art Assessment](docs/prior-art.md)
- [Data Providers & Policies](docs/data-providers.md) & [Asset Attribution](docs/asset-attribution.md)
- [3D Rendering Architecture](docs/3d-rendering-architecture.md) & [UI/UX Specification](docs/ui-ux-specification.md)
- [API Documentation](docs/api-documentation.md) & [Cloudflare Free-Tier Budget & Deployment](docs/cloudflare-budget-and-deployment.md)
- [Security Threat Model](docs/security-threat-model.md) & [Requirements Traceability](docs/requirements-traceability.md)
- [Scientific Benchmark Report](docs/scientific-benchmark-report.md), [Performance Report](docs/performance-report.md) & [Final Verification Report](docs/verification-report.md)

## Disclaimer

TerraBeyond is an open-source scientific research and exploration platform. It is **not** certified flight navigation software, **cannot** command or schedule spacecraft, and does **not** imply endorsement by NASA, JPL, ESA, JAXA, NOAA, or USGS.
