# Contributing to TerraBeyond

TerraBeyond prioritizes **scientific correctness, provenance preservation, maintainability, and zero mandatory paid infrastructure**.

## Before Opening a Pull Request

1. **Maintain a single source of truth:** Do not duplicate planetary constants, unit conversions, ephemeris math, or schemas across packages.
2. **Preserve missing-data semantics:** Use `unavailable | unknown | not_applicable` in `QuantifiedValue`; never substitute `0` for missing measurements.
3. **Preserve provenance:** Every scientific measurement, dataset, and asset requires explicit source URL, attribution, classification, and license metadata.
4. **Verify locally:** Run the full gate before pushing:
   ```bash
   pnpm verify
   ```
5. **Respect upstream API policies:** Never add direct browser calls or Worker proxies to JPL Horizons / SSD endpoints; keep benchmark reference fetches sequential and build-time only.
