# TerraBeyond Scientific Methodology

## 1. Ephemerides, Time Systems & Coordinate Frames

- **Heliocentric & Geocentric States:** Computed locally using `astronomy-engine` (VSOP87 analytical planetary series, ELP2000-82B lunar theory, and JPL DE405-fitted outer planet series).
- **Reference Frames:** `ICRF / J2000 Equatorial (EQJ)` rotated to `J2000 Ecliptic (ECLIPJ2000)` using IAU 2006 mean obliquity $\varepsilon_0 = 23.43929111^\circ$.
- **Geometric vs Apparent:** Geocentric distances and light-time (`distanceKm / 299792.458`) use geometric states; sky RA/Dec and topocentric altitude/azimuth apply annual aberration and standard atmospheric refraction (`Astronomy.Horizon(..., 'normal')`).
- **Rotational Orientation:** Uses IAU WGCCRE 2015 (Archinal et al., 2018) pole $(\alpha_0, \delta_0)$ and linear prime-meridian $W(t) = (W_0 + \dot{W} d_{\text{J2000}}) \bmod 360^\circ$.

## 2. Observation-to-Discovery & Next Best Observation Engine

1. **Requirement Extraction:** A `ScientificQuestion` decomposes into `EvidenceRequirement[]` specifying target body, region, observable quantity, required spatial resolution (m), temporal baseline (days), and modality.
2. **Archive Evaluation:** Datasets matching body and observable quantity are evaluated against modality, spatial resolution, temporal coverage, and hypothesis conflict flags to classify each requirement as `satisfied`, `partially_satisfied`, `contradictory`, `unsatisfied`, or `unknown`.
3. **Feasibility Gate:** Physical constraints (e.g., lack of solid surface on gas/ice giants) disqualify infeasible modalities before ranking.
4. **Transparent Multi-Criteria Scoring:** Remaining candidates are ranked by a weighted linear combination of uncertainty reduction potential, theoretical geometric feasibility, instrument suitability, and exploration relevance, accompanied by 4-profile sensitivity analysis.

## 3. Knowledge-Gap Mapping & Planetary Change Detection

- **Knowledge-Gap Grid:** Partitions the planet into $30^\circ \times 45^\circ$ equirectangular cells checking dataset footprint overlap, best resolution, modality diversity, and `archiveSearchCompleteness` without inventing arbitrary global completeness percentages.
- **Change Detection:** Enforces 10 metadata compatibility checks (target body, CRS, spatial co-registration, $\le 2\times$ resolution ratio, radiometric calibration, physical units, instrument consistency, $\le 15^\circ$ incidence angle delta, distinct timestamps, array integrity) inside a Web Worker; any failed check downgrades the workflow to `qualitative_visual_comparison`.

## 4. Interplanetary Trajectory & Exploration Analysis

- **Hohmann & Synodic Phase Check:** Computes circular coplanar transfer $\Delta v$ and time of flight alongside actual ecliptic phase-angle error at the selected epoch and next aligned departure/return windows.
- **Universal-Variable 3D Lambert Solver:** Solves the two-body heliocentric boundary-value problem using Stumpff functions $C(z), S(z)$, validates convergence by forward Keplerian propagation residual ($< 10^{-4}$ AU), computes $C_3$, $v_\infty$, patched-conic parking-orbit burns, and Tsiolkovsky propellant/wet mass.

## 5. Planetary Geodesy, Layer Freshness & Visual Comparisons (`v2.1`)

- **Body-Specific Geodesy (`planetaryCoordinates.ts`):** Converts between planetocentric ($\phi_c$) and planetographic ($\phi_g$) latitudes using each body's ellipsoid ($\tan\phi_g = (a/b)^2 \tan\phi_c$), normalizes longitudes across `east_180`, `east_360`, and `west_360` conventions, splits antimeridian-crossing footprints cleanly into valid `[-180, 180]` segments, and calculates spherical distances and zone areas using body-specific radii $R_{\text{body}}$ (never substituting Earth's radius for Mars, Moon, Mercury, or Venus).
- **Verified WMTS Tile Matrices (`planetary-layers.json`):** Encodes exact origin/resolution/dimension levels (`gibs-epsg4326-250m` with $512\times 512$ tiles and $z_0 = 0.5625^\circ/\text{px}$ vs `trek-eq-default028mm-*` with $256\times 256$ tiles and $z_0 = 0.703125^\circ/\text{px}$).
- **Epistemic & Temporal Separation:** Distinguishes `ScientificClassification` from `DeliveryFreshnessStatus` (`near_real_time`, `recently_published`, `historical_observation`, `cached`, `stale`, `reference_texture`, `unavailable`, `not_applicable`) and warns whenever astronomical simulation epoch diverges from observation acquisition timestamps.
- **Calibrated Evidence vs Qualitative Comparison:** Only calibrated georeferenced footprints (`PDS ODE`) update the Evidence Sufficiency Matrix automatically; uncalibrated browse images (`EPIC`, `Helioviewer`, `OPUS`, `MAST`, `Mars Rovers`) support Side-by-Side / Swipe visual inspection only, separate from synthetic Web Worker change-detection fixtures.

## 6. Observation-Driven Spacecraft Systems & Mission Simulation (`v3.0.0`)

- **Canonical Mutually Exclusive Mass Ledger (`budgets.ts`):** Separates dry mass strictly into non-overlapping buckets (`structuralMassKg`, `subsystemDryMassKg`, `payloadMassKg`) plus `reservesAndMarginsKg`, BVAD-coupled `storedConsumablesKg`, and single-pass backward per-burn Flight Performance Reserve (FPR) `usablePropellantKg + reservePropellantKg` (enforcing conservation residual $< 10^{-6}\text{ kg}$ and overflow protection). Non-impulsive (`SEP`, Solar Sail) and theoretical concepts explicitly produce incomplete/unsupported mass closure rather than fabricated impulsive delta-v estimates.
- **Solar Irradiance, MMRTG & Day-by-Day Coupled Battery Conservation:** Models solar generation via $S(r_{\text{AU}}) = 1361 / r_{\text{AU}}^2\text{ W/m}^2$ scaled by array area, cell efficiency, cosine pointing, system losses, and annual degradation, summed with distance-independent MMRTG electrical output, integrated day-by-day across sunlit and eclipse windows (tracking negative daytime balance, charge/discharge efficiencies, curtailed generation, cumulative unmet demand, and `minReserveSocFraction = 0.20`).
- **Thermal & Geometric Link Calculations:** Evaluates radiative heat rejection at minimum heliocentric distance via Stefan-Boltzmann grey-body emission $Q_{\text{rad}} = \varepsilon \sigma A T^4$ ($\sigma = 5.670374419 \times 10^{-8}\text{ W m}^{-2}\text{K}^{-4}$) and geometric Friis free-space path loss, EIRP, and one-way light time across S/X/Ka bands while leaving operational link closure `unknown` (omitting ground receiver $G/T$, weather, and solar conjunction).
- **Independent Outbound/Return Keplerian Propagation & Trade Analysis (`simulator.ts`, `analysis.ts`):** Solves outbound (`departureBodyId -> destinationBodyId`) and return (`destinationBodyId -> departureBodyId`) trajectories independently, propagates heliocentric/geocentric states with explicit `ECLIPJ2000` velocity vectors, runs inside a cancellable Web Worker computing off-thread observation links (`observation-engineering-rules.json`, never falsely marked `satisfied` from archive presence alone), 3 separated sensitivity sweeps, 9 assumed contingencies, and non-dominated `>=2`-design Pareto comparison (`wetMassKg` vs `totalMissionDays`).
