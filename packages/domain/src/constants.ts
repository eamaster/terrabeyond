/**
 * Authoritative physical, astronomical, and planetary gravitational constants.
 * Sources:
 * - CODATA 2022 Recommended Values of the Fundamental Physical Constants (NIST)
 * - IAU 2012 Resolution B2 (redefinition of the astronomical unit)
 * - IAU 2015 Resolution B3 (nominal solar and planetary conversion constants)
 * - JPL DE440 / DE441 Planetary and Lunar Ephemerides (Park et al., 2021, AJ 161:105)
 */

export const ENGINE_VERSION = '3.0.0';
export const CATALOG_VERSION = '1.0.0';

/** CODATA 2022 Stefan-Boltzmann constant (W m^-2 K^-4). */
export const STEFAN_BOLTZMANN_W_M2_K4 = 5.670374419e-8;

/** Exact IAU 2012 astronomical unit in metres. */
export const AU_M = 149_597_870_700;

/** Exact IAU 2012 astronomical unit in kilometres. */
export const AU_KM = 149_597_870.7;

/** Exact SI speed of light in vacuum (m/s). */
export const SPEED_OF_LIGHT_M_S = 299_792_458;

/** Exact SI speed of light in vacuum (km/s). */
export const SPEED_OF_LIGHT_KM_S = 299_792.458;

/** Standard Earth gravitational acceleration (m/s^2), BIPM 1901. */
export const STANDARD_GRAVITY_M_S2 = 9.80665;

/** CODATA 2022 Newtonian constant of gravitation (m^3 kg^-1 s^-2). */
export const G_SI = 6.6743e-11;

/** Seconds per Julian day. */
export const SECONDS_PER_DAY = 86_400;

/** Julian days per Julian year (IAU). */
export const DAYS_PER_JULIAN_YEAR = 365.25;

/** Julian Date of J2000.0 epoch (2000-01-01T12:00:00 TT/TDB). */
export const J2000_JD = 2_451_545.0;

/** Unix epoch (1970-01-01T00:00:00Z) in Julian Days. */
export const UNIX_EPOCH_JD = 2_440_587.5;

/** IAU 2006 / J2000.0 mean obliquity of the ecliptic (degrees). */
export const J2000_OBLIQUITY_DEG = 23.43929111;

/** Nominal solar irradiance at 1 AU (TSI, W/m^2), IAU 2015 Resolution B3. */
export const SOLAR_CONSTANT_1AU_W_M2 = 1361.0;

/** Canonical heliocentric and planetocentric gravitational parameters GM (km^3 / s^2). */
export const GM_KM3_S2 = {
  sun: 1.327_124_400_412_794_2e11,
  mercury: 22_031.868551,
  venus: 324_858.592,
  earth: 398_600.435507,
  moon: 4_902.800118,
  mars: 42_828.375816,
  jupiter: 126_686_531.9,
  saturn: 37_931_206.234,
  uranus: 5_793_951.256,
  neptune: 6_835_099.97,
  pluto: 869.6138,
} as const;

export type KnownGravitationalBodyId = keyof typeof GM_KM3_S2;

export const CONSTANT_PROVENANCE = {
  codata: 'CODATA 2022 Fundamental Physical Constants (NIST)',
  iau2012: 'IAU 2012 Resolution B2 & IAU 2015 Resolution B3',
  de441: 'JPL DE440/DE441 (Park et al. 2021, Astronomical Journal 161:105)',
} as const;

/** Centralized solver, simulation & validation limits for TerraBeyond V3.0. */
export const SPACECRAFT_SOLVER_CONFIG = {
  lambertToleranceAu: 1e-4,
  defaultSimulationMaxSteps: 180,
  minAllowedSimulationSteps: 24,
  maxAllowedSimulationSteps: 360,
  sensitivityMaxSteps: 36,
  cooperativeYieldStepCadence: 15,
  workerTimeoutMs: 30_000,
  maxManifestImportBytes: 512 * 1024,
  maxJsonNestingDepth: 12,
  maxSamplesPerManifest: 361,
  maxModulesPerSpacecraft: 64,
  maxPhasesPerMission: 20,
  schemaVersion: '3.0.0',
  supportedCatalogVersions: ['1.0.0'] as readonly string[],
  supportedEngineVersions: ['3.0.0'] as readonly string[],
  earthMoonMeanDistanceKm: 384_400,
  apertureEfficiency: 0.6,
  carrierFrequencyGHz: {
    S: 2.25,
    X: 8.4,
    Ka: 32.0,
  } as const,
} as const;
