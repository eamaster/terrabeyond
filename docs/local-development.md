# Local Development Guide

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Python 3** with `Pillow` (only needed to regenerate WebP textures via `scripts/prepare-assets.py`)

## Setup

```bash
pnpm install
cp .env.example .env    # optional; defaults work without any API keys
pnpm dev                # starts Vite frontend at http://localhost:5173
```

To run the Cloudflare Worker locally with static asset serving:

```bash
pnpm build
pnpm dev:worker         # starts Wrangler local dev server
```

## Regenerating Reference Data & Textures

- `python scripts/prepare-assets.py`: downloads verified Wikimedia planetary textures into `.cache/raw-textures/`, encodes `512×256` overview and `2048×1024` high-resolution WebP maps into `apps/web/public/textures/`, and updates `assets/manifest.json`.
- `node scripts/fetch-horizons-benchmarks.mjs`: sequentially fetches the 40 JPL Horizons DE441 reference vectors (only run manually when refreshing benchmark fixtures; obeys 1.2 s spacing).
