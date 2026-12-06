# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T06:34:11.816Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget                                          |         Target |                                    Measured | Status |
| :---------------------------------------------- | -------------: | ------------------------------------------: | :----- |
| Initial Shell JS incl. modulepreload (gzip)     |    <= 250.0 KB |                                   181.97 KB | PASS   |
| Initial Shell Transfer (HTML/JS/CSS gzip)       |    <= 500.0 KB |                                   188.58 KB | PASS   |
| Default 3D Overview Textures                    |  <= 3,072.0 KB |                                   178.05 KB | PASS   |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 949.54 KB (assets\three-engine-DD5cObsm.js) | PASS   |

## Entry Shell Assets

- `/assets/index-DIlcMgtM.js`: 385.5 KB raw / 88.86 KB gzip
- `/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/assets/index-BTLh_tWW.css`: 33.8 KB raw / 6.61 KB gzip

## Lazy & Split Chunks

- `three-engine-DD5cObsm.js`: 949.5 KB raw / 255.76 KB gzip
- `openlayers-map-Co0WQOTg.js`: 324.9 KB raw / 95.35 KB gzip
- `index-DIlcMgtM.js`: 385.5 KB raw / 88.86 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `ExploreWorkspace-Cgq4u1hi.js`: 39.0 KB raw / 12.83 KB gzip
- `DiscoverWorkspace-C8kjNDfN.js`: 34.2 KB raw / 10.90 KB gzip
- `ResearchWorkspace-BrrvIvZJ.js`: 19.9 KB raw / 6.30 KB gzip
- `ObservatoryScene-CPr_nODU.js`: 10.9 KB raw / 4.50 KB gzip
- `PlanetaryOverlayMap-BGAV-e-w.js`: 11.8 KB raw / 4.40 KB gzip
- `ObservationViewer-BgxFVwTx.js`: 9.2 KB raw / 3.02 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
