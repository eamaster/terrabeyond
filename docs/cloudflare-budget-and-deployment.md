# Cloudflare Free-Plan Resource Budget & Deployment Guide

## 1. Verified Cloudflare Workers Free-Plan Limits

| Resource             | Free-Plan Quota                           | TerraBeyond Architecture Alignment                                                                      |
| :------------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| Worker Requests      | 100,000 / day                             | Static HTML/JS/CSS/WebP bypass Worker completely (`run_worker_first: ["/api/*"]`).                      |
| Worker CPU Time      | 10 ms / invocation                        | Worker only parses bounded JSON (<512 KB) and queries KV/Edge cache; zero heavy numeric or image loops. |
| Worker Memory        | 128 MB                                    | Lightweight Hono router + Zod schemas; Worker upload size is ~394 KiB (~73 KiB gzip).                   |
| Subrequests          | 50 / invocation                           | At most 1 upstream fetch per `/api/v1/datasets/search` or `/space-weather/summary` cache miss.          |
| Static Asset Files   | 20,000 / version                          | Built `apps/web/dist` contains ~53 files.                                                               |
| Max Individual Asset | 25 MiB                                    | Largest asset is ~972 KB raw JS / ~598 KB WebP texture (< 4% of limit).                                 |
| Optional Workers KV  | 100,000 reads/day, 1,000 writes/day, 1 GB | Optional binding only (`TERRABEYOND_KV`); 6h dataset TTL & 15m SWPC TTL keep writes well below 100/day. |

## 2. Operational Traffic Targets (Engineering Budget)

- **Ordinary 3D animation & local time navigation:** `0` dynamic Worker requests.
- **Initial observatory landing workflow:** `0–2` dynamic Worker requests (`<= 3` target).
- **Daily budget under 1,000 sessions/day:** `< 3,000` dynamic Worker requests (`< 10,000` target), `< 5,000` KV reads, `< 100` KV writes, `< 50 MB` cache footprint.
- **Quota Limitation Disclosure:** Because Workers KV writes are eventually consistent, KV is never used as a strict global distributed rate counter; resilience relies on long edge TTLs, bounded query limits, and client debouncing/caching.

## 3. Deployment Steps (When Authorized)

```bash
pnpm build
pnpm deploy:dry-run          # Validates Wrangler config, asset bundling & upload size
# Authorized production deploy only:
# pnpm --filter @terrabeyond/worker exec wrangler deploy
```

Never add paid D1, R2, Durable Objects, or paid Workers plans without explicit user approval.
