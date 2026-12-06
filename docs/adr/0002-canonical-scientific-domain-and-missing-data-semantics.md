# ADR 0002: Canonical Scientific Domain & Explicit Missing-Data Semantics

- **Status:** Accepted
- **Date:** 2026-12-04

## Context

Scientific platforms often silently substitute `0` for missing or non-applicable values (e.g., `0 bar` surface pressure on Jupiter or `0 T·m³` magnetic dipole on Venus) or strip provenance metadata during normalisation.

## Decision

1. Define a single Zod-validated canonical model in `packages/domain` (`QuantifiedValueSchema`, `CelestialBodySchema`, `ScientificDatasetSchema`, `ScientificClassificationSchema`, etc.).
2. Represent every physical quantity with a discriminated union: `available` (value, unit, classification, provenance, optional uncertainty) or `unavailable | unknown | not_applicable` (with explicit reason).
3. Enforce capability-driven UI/analysis guards (`BodyCapabilitiesSchema.supportsLandingAnalysis`) so solid-surface landing and drilling are disabled on Sun, Jupiter, Saturn, Uranus, and Neptune.

## Consequences

- Missing or physically undefined quantities can never be rendered or compared as `0`.
- Provenance and classification (`observed`, `derived`, `calculated`, `modelled`, `predicted`, `hypothesised`, `unknown`) stay attached end-to-end including exports.
