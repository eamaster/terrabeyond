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
- **Human Survival & Mission Evidence Graph:** Applies NASA BVAD metabolic/ECLSS baselines (`26.2 kg` gross water, `0.84 kg` $O_2$, `0.62 kg` dry food per crew-member-day) and deterministic DAG traversal linking observation uncertainties to engineering constraints.
