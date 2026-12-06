# Cloudflare Free-Plan Resource Budget & Multi-Origin Deployment Guide

## 1. Verified Cloudflare Workers Free-Plan Limits

| Resource             | Free-Plan Quota                           | TerraBeyond V2.1 Alignment                                                                                   |
| :------------------- | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| Worker Requests      | 100,000 / day                             | Static assets bypass Worker (`run_worker_first: ["/api/*"]`); CORS-open tiles fetch directly from NASA/USGS. |
| Worker CPU Time      | 10 ms / invocation                        | Worker only parses bounded JSON (`<= 512 KB`) and checks Cache API / KV; zero tile proxying or image loops.  |
| Worker Memory        | 128 MB                                    | Lightweight Hono router + Zod v4 schemas; compressed Worker upload well under 250 KiB gzip.                  |
| Subrequests          | 50 / invocation                           | `<= 4` parallel bounded metadata fetches on cache miss for Mars `/observations/latest`; 0 on cache hit.      |
| Static Asset Files   | 20,000 / version                          | Built `apps/web/dist` contains ~55 files.                                                                    |
| Max Individual Asset | 25 MiB                                    | Largest static chunk is `< 1.1 MB` raw (`< 5%` of cap).                                                      |
| Optional Workers KV  | 100,000 reads/day, 1,000 writes/day, 1 GB | Optional `TERRABEYOND_KV` binding only; degraded `stale` metadata fallback works cleanly even without KV.    |

## 2. Imagery & Observation Request Budget

- **3D Orbital Animation & Time Scrubbing:** `0` Worker `/api/*` requests and `0` imagery tile requests.
- **Direct Browser Mapping Tiles (`OpenLayers` WMTS/WMS):** `gibs.earthdata.nasa.gov`, `trek.nasa.gov`, and `planetarymaps.usgs.gov` all permit cross-origin browser tile requests (`Access-Control-Allow-Origin: *`) directly from the browser (`0` Worker invocations, `0` Worker CPU ms).
- **Direct 3D Earth Satellite Texture (`GIBS WMS GetMap`):** User-selectable in `Observe` mode (`1` direct `1024×512` JPEG fetch per date/layer switch, managed by LRU texture ref-counting).
- **Direct Image Rendering (`<img>`):** DSCOVR EPIC, Helioviewer PNG screenshots, Mars Rover JPEGs, OPUS previews, and MAST previews load lazily inside `ObservationViewer` only when that mode/product is viewed (`<= 6` metadata summaries per body query).
- **Initial Observatory Landing Workflow:** `0–2` dynamic Worker requests (`<= 3` target).
- **Daily Traffic Target (1,000 sessions/day):** `< 4,500` dynamic Worker requests (`< 10,000` budget), `< 8,000` KV reads, `< 300` KV writes.

## 3. Dual-Origin Production Hosting (`Cloudflare` + `GitHub Pages`)

TerraBeyond runs cleanly across two zero-cost deployment origins sharing the Worker API:

1. **Cloudflare Workers + Static Assets (Root `/`):**
   - URL: `https://terrabeyond.smah0085.workers.dev`
   - Built with default `VITE_BASE_PATH=/` and same-origin `/api/v1/*`.
   - Deploy command:
     ```powershell
     $env:CLOUDFLARE_ACCOUNT_ID = "767ce92674d0bd477eef696c995faf16"
     pnpm build
     pnpm --filter @terrabeyond/worker exec wrangler deploy
     ```
2. **GitHub Pages + Custom Domain (`/terrabeyond/`):**
   - Primary URL: `https://hesam.me/terrabeyond/` (via custom apex domain configured on `eamaster/eamaster.github.io` DNS/TLS).
   - Mirror URL: `https://eamaster.github.io/terrabeyond/` (301 redirect to `https://hesam.me/terrabeyond/`).
   - Automated via [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) `deploy-pages` job on every green push to `main`:
     - Builds `apps/web` with `VITE_BASE_PATH=/terrabeyond/` and `VITE_API_BASE_URL=https://terrabeyond.smah0085.workers.dev`.
     - Emits `.nojekyll` and `404.html` alongside subpath-aware PWA manifest & Service Worker assets.

Never add paid D1, R2, Durable Objects, or paid Workers plans without explicit user approval.
