# TerraBeyond Scientific Benchmark Report

- **Generated At (UTC):** `2026-12-06T16:32:51.759Z`
- **Overall Benchmark Status:** PASS (0 failures)

## 1. Astronomical Ephemeris vs NASA/JPL Horizons DE441

- **Sample Size:** 40 state vectors (10 bodies × 4 epochs: 2000, 2020, 2025, 2033)
- **Reference Frame:** ICRF / J2000 Equatorial (`FRAME`), Heliocentric (`500@10`)
- **Tolerances:** Heliocentric angular error < 2.0 arcmin; relative heliocentric distance error < 5.0e-4
- **Measured Max Angular Error:** 0.2945 arcmin (RMS: 0.1260 arcmin)
- **Measured Max Relative Distance Error:** 6.003e-5

| Body    | Epoch (UTC)          | Angle Error (arcmin) | Rel Distance Error | Status |
| :------ | :------------------- | -------------------: | -----------------: | :----- |
| mercury | 2000-01-01T12:00:00Z |               0.1125 |            1.66e-5 | PASS   |
| mercury | 2020-07-30T00:00:00Z |               0.1213 |            6.00e-5 | PASS   |
| mercury | 2025-01-01T00:00:00Z |               0.2253 |            7.51e-6 | PASS   |
| mercury | 2033-05-01T00:00:00Z |               0.1963 |            9.92e-6 | PASS   |
| venus   | 2000-01-01T12:00:00Z |               0.0799 |            5.78e-7 | PASS   |
| venus   | 2020-07-30T00:00:00Z |               0.0423 |            3.79e-6 | PASS   |
| venus   | 2025-01-01T00:00:00Z |               0.1239 |            1.48e-7 | PASS   |
| venus   | 2033-05-01T00:00:00Z |               0.0484 |            9.63e-6 | PASS   |
| earth   | 2000-01-01T12:00:00Z |               0.0387 |            1.40e-5 | PASS   |
| earth   | 2020-07-30T00:00:00Z |               0.0356 |            5.95e-6 | PASS   |
| earth   | 2025-01-01T00:00:00Z |               0.0659 |            8.72e-7 | PASS   |
| earth   | 2033-05-01T00:00:00Z |               0.0565 |            4.82e-6 | PASS   |
| moon    | 2000-01-01T12:00:00Z |               0.0380 |            1.44e-5 | PASS   |
| moon    | 2020-07-30T00:00:00Z |               0.0365 |            5.58e-6 | PASS   |
| moon    | 2025-01-01T00:00:00Z |               0.0644 |            1.06e-6 | PASS   |
| moon    | 2033-05-01T00:00:00Z |               0.0550 |            5.09e-6 | PASS   |
| mars    | 2000-01-01T12:00:00Z |               0.0728 |            4.23e-6 | PASS   |
| mars    | 2020-07-30T00:00:00Z |               0.0370 |            8.18e-6 | PASS   |
| mars    | 2025-01-01T00:00:00Z |               0.0112 |            5.25e-6 | PASS   |
| mars    | 2033-05-01T00:00:00Z |               0.0485 |            4.15e-6 | PASS   |
| jupiter | 2000-01-01T12:00:00Z |               0.1089 |            2.17e-5 | PASS   |
| jupiter | 2020-07-30T00:00:00Z |               0.0424 |            2.08e-5 | PASS   |
| jupiter | 2025-01-01T00:00:00Z |               0.0543 |            5.02e-6 | PASS   |
| jupiter | 2033-05-01T00:00:00Z |               0.0709 |            1.41e-5 | PASS   |
| saturn  | 2000-01-01T12:00:00Z |               0.0328 |            2.31e-5 | PASS   |
| saturn  | 2020-07-30T00:00:00Z |               0.1478 |            4.25e-5 | PASS   |
| saturn  | 2025-01-01T00:00:00Z |               0.1289 |            3.86e-5 | PASS   |
| saturn  | 2033-05-01T00:00:00Z |               0.2327 |            1.73e-5 | PASS   |
| uranus  | 2000-01-01T12:00:00Z |               0.2076 |            3.87e-7 | PASS   |
| uranus  | 2020-07-30T00:00:00Z |               0.0636 |            2.43e-5 | PASS   |
| uranus  | 2025-01-01T00:00:00Z |               0.0638 |            1.39e-5 | PASS   |
| uranus  | 2033-05-01T00:00:00Z |               0.2807 |            1.80e-5 | PASS   |
| neptune | 2000-01-01T12:00:00Z |               0.2026 |            3.80e-6 | PASS   |
| neptune | 2020-07-30T00:00:00Z |               0.2945 |            2.26e-5 | PASS   |
| neptune | 2025-01-01T00:00:00Z |               0.2498 |            2.12e-5 | PASS   |
| neptune | 2033-05-01T00:00:00Z |               0.1594 |            1.53e-5 | PASS   |
| pluto   | 2000-01-01T12:00:00Z |               0.0022 |            2.43e-6 | PASS   |
| pluto   | 2020-07-30T00:00:00Z |               0.0137 |            1.96e-5 | PASS   |
| pluto   | 2025-01-01T00:00:00Z |               0.0217 |            2.37e-5 | PASS   |
| pluto   | 2033-05-01T00:00:00Z |               0.0414 |            2.97e-5 | PASS   |

## 2. 3D Scientific Consistency Checks

- Overview radial ordering (Mercury < Earth < Neptune): **PASS**
- Relative size Jupiter/Earth equatorial diameter ratio (11.209 vs 11.209): **PASS**
- Physical distance floating-origin cancellation: **PASS**
- Scale-mode exaggeration disclosures: **PASS**
- Venus retrograde obliquity (177.36°): **PASS**

## 3. Preliminary Mission Astrodynamics Benchmarks

| Case                    | Measured TOF (days) |     Measured Total Δv (km/s) | Status |
| :---------------------- | ------------------: | ---------------------------: | :----- |
| hohmann-earth-mars      |              258.87 |                        5.594 | PASS   |
| hohmann-earth-venus     |              146.08 |                        5.202 | PASS   |
| hohmann-earth-jupiter   |              997.87 |                       14.437 | PASS   |
| hohmann-earth-moon      |                4.98 |                        3.953 | PASS   |
| lambert-earth-mars-210d |               210.0 | 8.147 (residual 2.95e-10 AU) | PASS   |

- Tsiolkovsky mass conservation: **PASS**
- Gas/ice giant landing guard & invalid negative Δv guard: **PASS**

## 4. Evidence & Next Best Observation Benchmarks

- `sufficient_evidence (Moon LOLA topography)`: **PASS**
- `contradictory_and_gap (Mars SHARAD/MONS -> HF GPR)`: **PASS**
- `insufficient_resolution (Mercury south pole)`: **PASS**
- `missing_or_incompatible_modality (Venus SAR)`: **PASS**
- `missing_temporal_coverage (Uranus 1986 flyby)`: **PASS**
- `unknown_unsearched_archive (Pluto unsearched)`: **PASS**
- `unsuitable_instrument_rejected (Saturn drill)`: **PASS**
- `nbo_weight_sensitivity_4_profiles`: **PASS**

## 5. Planetary Geodesy, Tile Matrix & Freshness Invariants

- `mars_oblate_planetocentric_planetographic_roundtrip`: **PASS**
- `longitude_domain_normalization_east180_west360`: **PASS**
- `antimeridian_footprint_splitting`: **PASS**
- `body_radius_great_circle_and_zone_area`: **PASS**
- `wmts_control_points_gibs_512px_trek_256px`: **PASS**
- `historical_and_stale_freshness_invariants`: **PASS**

## 6. V3.0.0 Spacecraft Systems & Mission Simulation Benchmarks

- `inverse_square_solar_flux_1au_mars_jupiter`: **PASS**
- `coupled_negative_daytime_battery_energy_conservation`: **PASS**
- `stefan_boltzmann_radiator_rejection`: **PASS**
- `friis_ka_band_fspl_light_time_and_unknown_comms_ops`: **PASS**
- `manoeuvre_ledger_mass_conservation_and_sha256_replay`: **PASS**
- `kepler_outbound_vis_viva_specific_energy_conservation`: **PASS**
- `non_earth_departure_independent_return_trajectory`: **PASS**
- `earth_moon_geocentric_cislunar_propagation`: **PASS**
- `component_quantity_mass_power_sensitivity_coupling`: **PASS**
- `non_impulsive_sep_explicit_unsupported_guard`: **PASS**
