# TerraBeyond Testing Guide

## Test Layers

| Command                 | Scope                                                                                                | Tooling                                   |
| :---------------------- | :--------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| `pnpm test`             | Unit & `fast-check` property invariant tests across all core packages                                | Vitest (`unit` project)                   |
| `pnpm test:coverage`    | Combined unit + integration coverage against thresholds                                              | Vitest (`v8` provider)                    |
| `pnpm test:integration` | Cloudflare Worker Hono routing, KV caching, provider failure degradation, AI citation guards         | Vitest (`integration` project)            |
| `pnpm test:science`     | 40 JPL Horizons DE441 vectors, 3D consistency, Hohmann/Lambert/Tsiolkovsky & 8 Evidence/NBO cases    | `benchmarks/run-benchmarks.ts`            |
| `pnpm test:3d`          | Real WebGL 3D rendering, planet selection, timeline, scale modes & WebGL-disabled 2D fallback        | Playwright Chromium (`SwiftShader` WebGL) |
| `pnpm test:offline`     | Service Worker precache, offline reload, local Mars calculations & offline screenshot                | Playwright                                |
| `pnpm test:e2e`         | Full E2E workflows, 11 responsive viewports, dark/light themes, WCAG 2.2 AA (`@axe-core/playwright`) | Playwright                                |
| `pnpm test:performance` | Initial shell JS/transfer gzip, overview texture size & Cloudflare 25 MiB cap                        | `scripts/check-perf-budgets.mjs`          |
| `pnpm test:security`    | Source credential/private-key scan                                                                   | `scripts/scan-secrets-and-audit.mjs`      |
| `pnpm verify`           | Executes every mandatory gate sequentially and exits non-zero on first failure                       | `scripts/verify-all.mjs`                  |
