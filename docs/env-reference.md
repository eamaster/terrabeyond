# Environment Variable Reference

All runtime environment variables are optional; TerraBeyond operates on the Cloudflare Free plan and static subpath hosts (GitHub Pages) with zero secret keys required.

## Frontend Build Variables (`apps/web`)

| Variable            | Default | Scope             | Description                                                                                     |
| :------------------ | :------ | :---------------- | :---------------------------------------------------------------------------------------------- |
| `VITE_BASE_PATH`    | `"/"`   | Frontend (`vite`) | Deployment base subpath (`"/terrabeyond/"` for GitHub Pages / `https://hesam.me/terrabeyond/`). |
| `VITE_API_BASE_URL` | `""`    | Frontend (`vite`) | Worker API origin (`"https://terrabeyond.smah0085.workers.dev"` when hosted on GitHub Pages).   |

## Cloudflare Worker Variables (`apps/worker`)

| Variable                          | Default                            | Scope             | Description                                                                          |
| :-------------------------------- | :--------------------------------- | :---------------- | :----------------------------------------------------------------------------------- |
| `WORKERS_AI_ENABLED`              | `"false"`                          | Worker (`vars`)   | Enables optional Workers AI explanation enhancement when `AI` binding is configured. |
| `WORKERS_AI_MODEL`                | `"@cf/meta/llama-3.1-8b-instruct"` | Worker (`vars`)   | Configurable Workers AI model identifier.                                            |
| `CACHE_TTL_DATASETS_SECONDS`      | `"21600"` (6 h)                    | Worker (`vars`)   | Edge/KV cache TTL for PDS and Earthdata CMR queries.                                 |
| `CACHE_TTL_SPACE_WEATHER_SECONDS` | `"900"` (15 m)                     | Worker (`vars`)   | Edge/KV cache TTL for NOAA SWPC geomagnetic index.                                   |
| `TERRABEYOND_USER_AGENT`          | `"TerraBeyond/2.1 (...)"`          | Worker (`vars`)   | Identifying User-Agent header sent to NASA/NOAA/USGS/STScI public metadata APIs.     |
| `ALLOWED_ORIGIN`                  | unset (reflects Origin)            | Worker (optional) | Optional strict CORS origin restriction for production domains.                      |

Optional Cloudflare bindings (`TERRABEYOND_KV` for Workers KV, `AI` for Workers AI) are omitted from `wrangler.jsonc` by default so deployments succeed cleanly without account-specific resource IDs.
