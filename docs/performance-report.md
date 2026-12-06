# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T11:58:41.959Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget                                          |         Target |                                    Measured | Status |
| :---------------------------------------------- | -------------: | ------------------------------------------: | :----- |
| Initial Shell JS incl. modulepreload (gzip)     |    <= 250.0 KB |                                   186.36 KB | PASS   |
| Initial Shell Transfer (HTML/JS/CSS gzip)       |    <= 500.0 KB |                                   193.93 KB | PASS   |
| Default 3D Overview Textures                    |  <= 3,072.0 KB |                                   178.05 KB | PASS   |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 949.58 KB (assets\three-engine-CvpjjUcz.js) | PASS   |

## Entry Shell Assets

- `/assets/index-DcLvzxJt.js`: 402.2 KB raw / 93.26 KB gzip
- `/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/assets/index-BDjoekvn.css`: 40.7 KB raw / 7.57 KB gzip

## Lazy & Split Chunks

- `three-engine-CvpjjUcz.js`: 949.6 KB raw / 255.78 KB gzip
- `missionSimulation.worker-AG8erIc5.js`: 410.8 KB raw / 104.34 KB gzip
- `openlayers-map-Co0WQOTg.js`: 324.9 KB raw / 95.35 KB gzip
- `index-DcLvzxJt.js`: 402.2 KB raw / 93.26 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `ExploreWorkspace-BVMC85mv.js`: 154.9 KB raw / 43.69 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `DiscoverWorkspace-05eVqfWN.js`: 34.2 KB raw / 10.90 KB gzip
- `ai-CMVtHGKG.js`: 34.3 KB raw / 10.00 KB gzip
- `ResearchWorkspace-CXExZS1t.js`: 16.4 KB raw / 5.14 KB gzip
- `ObservatoryScene-BjuYj9XM.js`: 11.0 KB raw / 4.52 KB gzip
- `PlanetaryOverlayMap-CyC8XlwW.js`: 11.9 KB raw / 4.43 KB gzip
- `ObservationViewer-DRn5-hb5.js`: 9.2 KB raw / 3.02 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `Spacecraft3DViewer-By4C3waC.js`: 4.1 KB raw / 1.90 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
