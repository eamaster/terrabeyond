# ADR 0003: Astronomy Engine & Scientific vs Render Coordinate Separation

- **Status:** Accepted
- **Date:** 2026-12-04

## Context

Real planetary radii (1,188–71,492 km) and interplanetary distances (0.39–39.5 AU) span ~5 orders of magnitude, preventing simultaneous legible display at true 1:1 physical scale without visual adjustment, while naive float32 GPU coordinates degrade beyond ~20 AU.

## Decision

1. Wrap `astronomy-engine` in `packages/astronomy` as the sole authoritative local ephemeris engine, benchmarked against 40 NASA/JPL Horizons DE441 vectors.
2. Separate unscaled scientific coordinates (`ECLIPJ2000` AU) from render coordinates in `packages/visualisation`.
3. Provide three explicitly labelled scale modes (`overview`, `relative_size`, `physical_distance`), using camera-relative floating-origin subtraction in `physical_distance` mode and explicit visual-exaggeration disclosures in `overview` and `relative_size`.

## Consequences

- Earth-to-target distance, light-time, phase angles, and trajectory endpoints always use unscaled `ECLIPJ2000` / `ICRF` calculations regardless of active visual scale mode.
