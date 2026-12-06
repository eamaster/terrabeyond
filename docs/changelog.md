# Changelog

## [3.0.0] — 2026-12-06

### Added — Observation-Driven Spacecraft Engineering & Mission Simulation Platform

- **Canonical Spacecraft & Credibility Domain (`@terrabeyond/domain`):** Added Zodiac/Zod schemas for `TechnologyDefinition`, `ComponentDefinition` (13 subsystem categories), `ModelCredibilityRecord` (NASA-STD-7009B aligned documentation), `SpacecraftConfiguration`, `MissionScenario`, `MissionPhase`, `MassBudget`, `PowerBudget`, `ThermalBudget`, `ConsumablesBudget`, `SimulationState`, `DesignAlternative`, `MissionImpactAssessment`, and `ReproducibleSimulationManifest`.
- **Attributed Technology & Component Catalogues (`scientific-data/`):** Added `spacecraft-technologies.json` (11 NASA/ESA referenced technologies with honest maturity & human-rated notes), `spacecraft-components.json` (17 conceptual modular subsystems with 3D `geometry` metadata & uncertainty bounds), and `model-credibility.json`.
- **Systems Engineering & Deterministic Simulation Core (`@terrabeyond/mission/src/spacecraft/`):** Implemented dependency & incompatibility validation, mutually exclusive Tsiolkovsky mass conservation via single-pass backward per-burn Flight Performance Reserve (FPR) closure (`residual < 1e-6 kg`), independent outbound & return Keplerian propagation targeting configured `departureBodyId` (zero fabricated telemetry on solver failure), inverse-square solar power & day-by-day coupled sunlit/eclipse battery SOC conservation, Stefan-Boltzmann radiative thermal rejection, geometric S/X/Ka FSPL/EIRP calculations with honest `unknown` operational link status, BVAD-coupled consumables, cooperative cancellable Web Worker simulator (`AbortSignal`), coupled observation-to-engineering evidence links, 3 separated sensitivity sweeps, 9 assumed contingency evaluations, and >=2-design Pareto optimality comparison.
- **Reproducible Manifest Export & Hardened Importer (`@terrabeyond/research`):** Added canonical `SHA-256` manifest digesting (`SimulationRunEnvelope` `scenarioDigest` & `deterministicContentHash`), JSON/CSV/Markdown exports, and security-validated JSON manifest import (`<= 512 KB`, depth `<= 12`, prototype-pollution key rejection, catalog component ID, derived-property, timestamp/monotonicity, digest, and array-bound verification).
- **Web Worker, Procedural 3D/2D Spacecraft Viewers & 5-Stage `Explore` Workflow (`apps/web`):** Migrated IndexedDB safely from `v2` to `v3` preserving existing v2 notes/observations with graceful fallback warnings; added cancellable Web Worker (`missionSimulation.worker.ts`) computing both simulation and off-thread sensitivity/contingency analysis; bound reports/analysis to immutable `SimulationRunEnvelope` (`scenarioDigest`) snapshots; lazy `Spacecraft3DViewer.tsx` + `Spacecraft2DFallback.tsx`; and refactored `ExploreWorkspace` into `1. Mission -> 2. Spacecraft -> 3. Simulation -> 4. Analysis -> 5. Research Report`.
- **Benchmarks, Cross-Browser E2E & Governance:** Added `benchmarks/fixtures/spacecraft-reference-cases.json`, 10 coupled Section 6 spacecraft benchmarks (including vis-viva Keplerian energy conservation and SHA-256 deterministic replay), cross-browser Chromium/Firefox/WebKit Playwright E2E + real 3D tests (`spacecraft-engineering.spec.ts`, `spacecraft-3d.spec.ts`), CI pre-merge `/terrabeyond/` subpath check, `CITATION.cff`, `docs/model-credibility-records.md`, and `docs/migration-and-rollback.md`.

## [2.2.0] — 2026-12-06

### Fixed — Confirmed Scientific Defect Remediation

- Removed silent Mars fallback in `getMissionEvidenceGraph` (`null` + explicit `unavailable` status in `getMissionEvidenceGraphStatus`).
- Replaced arbitrary `+30/+15` mission-duration offsets with explicit `MissionPhaseDurations`; separated transit, orbital, and surface GCR dose tracking (returning `null` for Jovian/Saturnian belts and unmeasured surfaces).
- Removed Earth/Mars physical constant fallbacks (`AstrodynamicsError('MISSING_BODY_PARAMETER')`), added flyby vs capture `deltaVCaptureArrKmS` differentiation, strict `UNCONVERGED_TRAJECTORY` rejection, and `Math.exp` overflow guards.
- Restricted `observationProductsToEvidenceDatasets` strictly to `verified_calibrated_footprint`, removed unverified EPIC/Helioviewer publication claims, added MOXIE O2 & Apollo lunar sample PDS datasets, and neutralized CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

## [2.1.0] — 2026-12-06

### Added & Changed

- **Dynamic Planetary Imagery & Observation Products:** Added contract-verified adapters across NASA GIBS (`EPSG:4326` 512px WMTS + 3D WMS), NASA DSCOVR EPIC, Helioviewer API v2 (SDO AIA/HMI & SOHO), NASA Solar System Treks WMTS (`default028mm` 256px for Mars, Moon, Mercury), USGS Astrogeology Venus Magellan WMS, PDS Geosciences ODE (`RDRV11`, `GDR_L3`, `RTMNAC`, `C1MIDR` footprints), PDS OPUS (Jupiter–Pluto), STScI MAST (HST/JWST), and NASA Mars Rovers (Perseverance & Curiosity).
- **Epistemic, Temporal & Coordinate Integrity:** Added `DeliveryFreshnessStatus`, `PlanetaryReferenceFrame`, `TileMatrixDefinition`, `PlanetaryLayer`, `ObservationProduct`, `<FreshnessBadge />`, oblate planetocentric/planetographic geodesy, longitude convention normalizers, antimeridian splitting, body-radius spherical geometry, and removed all fabricated dataset defaults.
- **Reusable OpenLayers & Observation Viewer:** Unified `WMTS`/`WMS`/`ImageStatic` OpenLayers layer factory, added `Globe (3D/2D)` / `Scientific Map` / `Latest Observations` viewing modes with Side-by-Side & Swipe visual comparison, ref-counted LRU textures, 3D observation footprints, and separated synthetic Web Worker change demos.
- **Security & Dual-Origin Hosting:** Remediated high/critical dependency advisories (`zod >= 4.6.7`, `pnpm.overrides`), hardened SSRF manual redirect & streaming byte caps, and added `VITE_BASE_PATH` / `VITE_API_BASE_URL` support with automated GitHub Pages deployment for `https://hesam.me/terrabeyond/` and `https://eamaster.github.io/terrabeyond/`.

### Fixed

- Synchronized Moon's geocentric orbital ring imperatively with Earth at 60 FPS during live 3D playback (`computeMoonRelativeOrbitPath` + `SimulationClockDriver`) and added Moon's moving geocentric orbit circle in the 2D Planisphere fallback.
- Unified `physical_distance` floating-origin offset across planetary meshes, heliocentric orbit curves, and solar `<pointLight>`, and wired paused `frameloop="demand"` invalidation for timeline date scrubbing.
- Corrected Earth's `Illumination / Mag` inspector readout from `Self-luminous` to `Not Applicable (Observer)`.

## [1.0.0] — 2026-12-06

### Added

- Canonical TypeScript/Zod scientific domain (`@terrabeyond/domain`) and validated 11-body celestial registry.
- Local astronomical engine (`@terrabeyond/astronomy`) benchmarked against 40 JPL Horizons DE441 vectors.
- Progressive WebP planetary textures (`178.1 KB` overview total) and verified `assets/manifest.json`.
- 3D Solar System Observatory + 2D Ecliptic Planisphere fallback (`apps/web`, `@terrabeyond/visualisation`).
- Observation-to-Discovery, Next Best Observation Engine, OpenLayers Knowledge-Gap Map, and Web Worker Change Detection (`@terrabeyond/evidence`, `@terrabeyond/observation`).
- Interplanetary Travel Laboratory, NASA BVAD consumables, Resource Intelligence, and Mission Evidence Graph (`@terrabeyond/mission`).
- Comparative Planetary Laboratory, reproducible JSON/CSV/Markdown/Manifest exports, IndexedDB workspace, offline PWA, and Cloudflare Worker gateway (`@terrabeyond/research`, `@terrabeyond/providers`, `apps/worker`).
