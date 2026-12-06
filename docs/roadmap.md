# TerraBeyond Roadmap

## v1.0.0 (Current Release)

- Unified 11-body registry (`Sun`, 8 planets, `Moon`, `Pluto`) with capability guards and full provenance.
- Lazy-loaded 3D Three.js/R3F Solar System Observatory + automatic 2D Ecliptic Planisphere fallback.
- `Astronomy Engine` ephemerides benchmarked against 40 JPL Horizons DE441 vectors.
- Observation-to-Discovery & Next Best Observation Engine with weight sensitivity + OpenLayers Knowledge-Gap Map + Web Worker Change Detection.
- Interplanetary Travel Lab (Hohmann + synodic windows + 3D Universal-Variable Lambert solver + BVAD consumables + Resource Intelligence + Mission Evidence Graph).
- Comparative Planetary Lab, live/offline PDS & CMR dataset search, IndexedDB notes, reproducible exports, and offline PWA.

## Post-v1.0 Planned Milestones (Only Added After Independent Verification)

- **Natural Satellite Systems:** Galilean moons (Europa, Ganymede, Io, Callisto) and Saturnian moons (Titan, Enceladus) using verified JPL/NAIF satellite ephemerides.
- **Small-Body & NEA Opportunity Module:** Controlled build-time/cached SBDB catalog integration for Mars-crosser and accessible Near-Earth Asteroids.
- **ESA PSA & JAXA DARTS Adapters:** Contract-tested TAP/PDAP clients once schema fixtures and rate-limit tests pass.
- **Porkchop Contour Grid Worker:** Web Worker Lambert C3 contour grid generator benchmarked against NASA Trajectory Browser cases.
