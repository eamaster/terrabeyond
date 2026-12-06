# Changelog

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
