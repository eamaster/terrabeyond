# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T17:51:02.907Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget | Target | Measured | Status |
| :--- | ---: | ---: | :--- |
| Initial Shell JS incl. modulepreload (gzip) | <= 250.0 KB | 188.22 KB | PASS |
| Initial Shell Transfer (HTML/JS/CSS gzip) | <= 500.0 KB | 195.85 KB | PASS |
| Default 3D Overview Textures | <= 3,072.0 KB | 178.05 KB | PASS |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 942.11 KB (assets\three-engine-CWGqx9Ns.js) | PASS |

## Entry Shell Assets

- `/terrabeyond/assets/index-gHKYDJlv.js`: 407.6 KB raw / 95.11 KB gzip
- `/terrabeyond/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/terrabeyond/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/terrabeyond/assets/index-DsKD8uZY.css`: 41.0 KB raw / 7.64 KB gzip

## Lazy & Split Chunks

- `three-engine-CWGqx9Ns.js`: 942.1 KB raw / 253.27 KB gzip
- `missionSimulation.worker-NtHzoNt0.js`: 483.0 KB raw / 124.84 KB gzip
- `openlayers-map-Co0WQOTg.js`: 324.9 KB raw / 95.35 KB gzip
- `index-gHKYDJlv.js`: 407.6 KB raw / 95.11 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `ExploreWorkspace-CTsCZlUf.js`: 175.9 KB raw / 49.95 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `ai-BXl0fG2w.js`: 40.7 KB raw / 12.45 KB gzip
- `DiscoverWorkspace-CWZSi2x2.js`: 34.2 KB raw / 10.91 KB gzip
- `ResearchWorkspace-CAiZ3nNp.js`: 16.4 KB raw / 5.14 KB gzip
- `ObservatoryScene-CEAS_R0R.js`: 10.8 KB raw / 4.46 KB gzip
- `PlanetaryOverlayMap-DBPPpGty.js`: 12.0 KB raw / 4.45 KB gzip
- `ObservationViewer-C93D6_CJ.js`: 9.2 KB raw / 3.03 KB gzip
- `Spacecraft3DViewer-Cd7lTl7c.js`: 5.9 KB raw / 2.65 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
- `webglSafeListeners-AYOUD5NY.js`: 1.7 KB raw / 0.79 KB gzip
