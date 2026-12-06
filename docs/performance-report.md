# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T01:34:25.867Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget | Target | Measured | Status |
| :--- | ---: | ---: | :--- |
| Initial Shell JS incl. modulepreload (gzip) | <= 250.0 KB | 152.38 KB | PASS |
| Initial Shell Transfer (HTML/JS/CSS gzip) | <= 500.0 KB | 158.58 KB | PASS |
| Default 3D Overview Textures | <= 3,072.0 KB | 178.05 KB | PASS |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 949.54 KB (assets\three-engine-DD5cObsm.js) | PASS |

## Entry Shell Assets

- `/assets/index-B3MJx39u.js`: 262.0 KB raw / 59.28 KB gzip
- `/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/assets/index-DgD8Qol4.css`: 30.8 KB raw / 6.20 KB gzip

## Lazy & Split Chunks

- `three-engine-DD5cObsm.js`: 949.5 KB raw / 255.76 KB gzip
- `openlayers-map-KurDrjbE.js`: 283.0 KB raw / 82.84 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `index-B3MJx39u.js`: 262.0 KB raw / 59.28 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `ExploreWorkspace-CAg1yPz8.js`: 37.5 KB raw / 12.47 KB gzip
- `DiscoverWorkspace-Des7ye2C.js`: 31.6 KB raw / 10.33 KB gzip
- `ResearchWorkspace-B8XQCFTr.js`: 18.2 KB raw / 5.89 KB gzip
- `ObservatoryScene-CnCehb--.js`: 8.5 KB raw / 3.59 KB gzip
- `apiClient-BfDkLuPN.js`: 6.1 KB raw / 2.44 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
- `PlanetaryOverlayMap-BhMlvck_.js`: 2.6 KB raw / 1.29 KB gzip
