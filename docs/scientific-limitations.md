# Scientific Model Limitations & Disclosures

TerraBeyond explicitly discloses the validity boundaries of every model it executes:

1. **Astronomical Ephemeris Scope:** `Astronomy Engine` is validated over `1700-01-01` to `2200-01-01 UTC` at arcsecond-to-arcminute precision. It is **not** certified for operational spacecraft navigation, DSN pointing, or planetary entry targeting (use NAIF SPICE / JPL Horizons DE441 kernels for flight operations).
2. **Omitted Light-Time Physics:** Light-time estimates assume vacuum straight-line propagation, omitting relativistic Shapiro delay near the Sun and solar-corona radio dispersion.
3. **Rotational Approximations:** Linear IAU WGCCRE secular spin models omit lunar physical librations, solar differential rotation, and outer-planet nutation terms.
4. **Heuristic NBO Priority Scores:** Multi-criteria NBO scores (`compositePriorityIndex`) are configurable prioritisation aids (`modelled`), **not** formal Bayesian information-gain probabilities. TerraBeyond cannot command or schedule spacecraft.
5. **Archive Completeness:** Empty dataset queries reflect only the indexed NASA PDS Search v1, NASA CMR, and curated TerraBeyond records; missing hits never prove no observations exist globally.
6. **Two-Body Patched-Conic Trajectories:** Hohmann and Lambert solvers omit third-body perturbations (Jupiter/Moon), planetary oblateness, solar radiation pressure, finite-burn gravity losses, aerocapture heating, EDL, and ascent staging. Near-180° coplanar opposition transfers represent a classic two-body Lambert plane singularity.
7. **Human Survival Calculations:** Parameterised BVAD sizing omits acute Solar Particle Event (SPE) stochastic dosimetry, long-duration partial-gravity physiology unknowns, and crew psychological dynamics. TerraBeyond never declares a mission safe or generates synthetic survival probabilities.
8. **Planetary Textures:** 3D planetary maps are visual equirectangular composites (`CC BY 4.0` Solar System Scope / Public Domain New Horizons) and must not be used as quantitative radiometric measurements. Pluto's far southern latitudes were un-imaged during the 2015 flyby.
