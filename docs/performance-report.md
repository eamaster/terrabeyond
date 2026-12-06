# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T10:44:08.803Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget | Target | Measured | Status |
| :--- | ---: | ---: | :--- |
| Initial Shell JS incl. modulepreload (gzip) | <= 250.0 KB | 182.94 KB | PASS |
| Initial Shell Transfer (HTML/JS/CSS gzip) | <= 500.0 KB | 189.70 KB | PASS |
| Default 3D Overview Textures | <= 3,072.0 KB | 178.05 KB | PASS |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 949.54 KB (assets\three-engine-DD5cObsm.js) | PASS |

## Entry Shell Assets

- `/assets/index-B5gS57Gg.js`: 389.5 KB raw / 89.84 KB gzip
- `/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/assets/index-DKAisjpC.css`: 34.6 KB raw / 6.75 KB gzip

## Lazy & Split Chunks

- `three-engine-DD5cObsm.js`: 949.5 KB raw / 255.76 KB gzip
- `openlayers-map-Co0WQOTg.js`: 324.9 KB raw / 95.35 KB gzip
- `index-B5gS57Gg.js`: 389.5 KB raw / 89.84 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `ExploreWorkspace-CDgawQKf.js`: 47.1 KB raw / 14.95 KB gzip
- `DiscoverWorkspace-Ba7-6zA4.js`: 34.2 KB raw / 10.90 KB gzip
- `ResearchWorkspace-MK40L268.js`: 19.9 KB raw / 6.34 KB gzip
- `ObservatoryScene-DGpHJ5d5.js`: 11.0 KB raw / 4.51 KB gzip
- `PlanetaryOverlayMap-Dr9NJkJg.js`: 11.9 KB raw / 4.43 KB gzip
- `ObservationViewer-Ck3DiPXl.js`: 9.2 KB raw / 3.02 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
