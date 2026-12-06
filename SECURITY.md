# Security Policy

## Reporting a Vulnerability

Please report suspected security issues (such as SSRF bypasses, XSS, unsafe AI prompt handling, or dependency vulnerabilities) responsibly through private repository security advisories before public disclosure.

## Security Guarantees & Controls

- **No arbitrary URL proxy:** Upstream fetches in `@terrabeyond/providers` enforce `https:` and a strict hostname allowlist (`pds.nasa.gov`, `services.swpc.noaa.gov`, `cmr.earthdata.nasa.gov`).
- **Bounded payloads & timeouts:** Upstream responses are capped at 512 KB with 5–6 second `AbortController` timeouts and Zod schema validation.
- **No exposed secrets:** All Cloudflare credentials and optional AI bindings remain server-side; `.env.example` contains placeholders only.
- **Untrusted metadata sanitisation:** Upstream text and AI inputs pass through `sanitizeUntrustedScientificText` and strict JSON citation validation against supplied dataset IDs.
- **Local-first privacy:** Observer coordinates and research notes stay in the browser (`localStorage` / `IndexedDB`); browser geolocation is requested only upon explicit user action.
