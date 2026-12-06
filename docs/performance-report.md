# TerraBeyond Performance & Asset Budget Report

- **Measured At (UTC):** `2026-12-06T16:34:42.811Z`
- **Budget Gate Status:** PASS

## Initial Shell & Asset Measurements

| Budget                                          |         Target |                                    Measured | Status |
| :---------------------------------------------- | -------------: | ------------------------------------------: | :----- |
| Initial Shell JS incl. modulepreload (gzip)     |    <= 250.0 KB |                                   187.50 KB | PASS   |
| Initial Shell Transfer (HTML/JS/CSS gzip)       |    <= 500.0 KB |                                   195.12 KB | PASS   |
| Default 3D Overview Textures                    |  <= 3,072.0 KB |                                   178.05 KB | PASS   |
| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | 949.59 KB (assets\three-engine-BHfWADpN.js) | PASS   |

## Entry Shell Assets

- `/terrabeyond/assets/index-8zYHg1Zl.js`: 405.5 KB raw / 94.39 KB gzip
- `/terrabeyond/assets/react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `/terrabeyond/assets/astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `/terrabeyond/assets/index-EtXbbew4.css`: 41.0 KB raw / 7.62 KB gzip

## Lazy & Split Chunks

- `three-engine-BHfWADpN.js`: 949.6 KB raw / 255.79 KB gzip
- `missionSimulation.worker-NtHzoNt0.js`: 483.0 KB raw / 124.84 KB gzip
- `openlayers-map-Co0WQOTg.js`: 324.9 KB raw / 95.35 KB gzip
- `index-8zYHg1Zl.js`: 405.5 KB raw / 94.39 KB gzip
- `react-vendor-Rq4ldji6.js`: 219.8 KB raw / 68.48 KB gzip
- `ExploreWorkspace-CHrJL6VF.js`: 175.8 KB raw / 49.90 KB gzip
- `astronomy-core-BJlX2qK7.js`: 57.5 KB raw / 24.63 KB gzip
- `ai-BmjZdB89.js`: 40.7 KB raw / 12.45 KB gzip
- `DiscoverWorkspace-B31KDNWU.js`: 34.2 KB raw / 10.91 KB gzip
- `ResearchWorkspace-B8ZRb0DX.js`: 16.4 KB raw / 5.14 KB gzip
- `ObservatoryScene-4YZ2MLKW.js`: 11.0 KB raw / 4.52 KB gzip
- `PlanetaryOverlayMap-eQAuL9xE.js`: 11.9 KB raw / 4.44 KB gzip
- `ObservationViewer-COAOO-aP.js`: 9.2 KB raw / 3.02 KB gzip
- `Spacecraft3DViewer-BvNb2DrK.js`: 5.7 KB raw / 2.53 KB gzip
- `workbox-window.prod.es5-BBnX5xw4.js`: 5.6 KB raw / 2.30 KB gzip
- `changeDetection.worker-CKhZ26go.js`: 3.1 KB raw / 1.37 KB gzip
