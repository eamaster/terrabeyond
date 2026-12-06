# ADR 0001: Browser-First Scientific Computation & Single Cloudflare Worker

- **Status:** Accepted
- **Date:** 2026-12-04

## Context

TerraBeyond must deliver interactive 3D rendering, real-time orbital animation, planetary ephemeris computation, preliminary interplanetary trajectory analysis, and archive search within the **Cloudflare Workers Free plan** (100,000 req/day, 10 ms CPU/invocation, 128 MB RAM).

## Decision

1. Execute 3D rendering, orbital animation, `Astronomy Engine` ephemerides, Lambert trajectory solving, evidence scoring, and bounded grid change detection **inside the browser**.
2. Use **one** Cloudflare Worker (`apps/worker`) with Hono solely for `/api/v1/*` provider coordination, SSRF-safe host allowlisting, metadata caching, and optional Workers AI.
3. Serve all frontend static assets (`apps/web/dist`) directly through Cloudflare Workers Static Assets with `"run_worker_first": ["/api/*"]`, bypassing Worker CPU invocations for HTML/JS/CSS/WebP traffic.

## Consequences

- Ordinary 3D interaction, time scrubbing, and local trajectory design consume **zero** Worker requests and **zero** KV writes.
- The application remains scientifically functional offline or during Worker outages.
