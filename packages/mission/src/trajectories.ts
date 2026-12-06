import {
  AU_KM,
  GM_KM3_S2,
  SECONDS_PER_DAY,
  SPACECRAFT_SOLVER_CONFIG,
  STANDARD_GRAVITY_M_S2,
  lightTimeSecondsFromKm,
  normalizeDeg360,
  requireCelestialBody,
  type Vector3,
} from '@terrabeyond/domain';
import {
  computeBodyEphemeris,
  computeHeliocentricStateEqj,
  equatorialToEclipticJ2000,
} from '@terrabeyond/astronomy';

export type AstrodynamicsErrorCode =
  | 'INVALID_INPUT'
  | 'MISSING_BODY_PARAMETER'
  | 'UNSUPPORTED_BODY'
  | 'UNSUPPORTED_MISSION_CLASS'
  | 'DEGENERATE_GEOMETRY'
  | 'UNCONVERGED_TRAJECTORY'
  | 'NUMERICAL_OVERFLOW';

export class AstrodynamicsError extends Error {
  readonly code: AstrodynamicsErrorCode;
  constructor(code: AstrodynamicsErrorCode, message: string) {
    super(message);
    this.name = 'AstrodynamicsError';
    this.code = code;
  }
}

export interface PropulsionInput {
  ispSeconds: number;
  dryMassKg: number;
  parkingOrbitAltitudeKm?: number;
  arrivalOrbitAltitudeKm?: number;
  missionClass?: 'flyby' | 'orbiter' | 'crewed_surface' | 'robotic_lander';
}

export interface HohmannTransferResult {
  modelName: 'Idealised Coplanar Circular Hohmann + Ephemeris Phase Alignment';
  departureBodyId: string;
  destinationBodyId: string;
  departureEpochUtc: string;
  r1Au: number;
  r2Au: number;
  transferTimeDays: number;
  deltaVDepartureKmS: number;
  deltaVArrivalKmS: number;
  totalHeliocentricDeltaVKmS: number;
  requiredPhaseAngleDeg: number;
  actualPhaseAngleDeg: number;
  phaseAlignmentErrorDeg: number;
  isLaunchWindowAligned: boolean;
  nextAlignedDepartureUtc: string | null;
  earliestHohmannReturnUtc: string | null;
  propellantMassKg: number;
  wetMassKg: number;
  assumptions: string[];
  omittedPhysics: string[];
}

export interface LambertTransferResult {
  modelName: 'Patched-Conic Two-Body Heliocentric Universal-Variable Lambert Solver';
  referenceFrame: 'J2000 Ecliptic (ECLIPJ2000)';
  timeSystem: 'UTC';
  departureBodyId: string;
  destinationBodyId: string;
  departureEpochUtc: string;
  arrivalEpochUtc: string;
  timeOfFlightDays: number;
  c3DepartureKm2S2: number;
  vInfinityDepKmS: number;
  vInfinityArrKmS: number;
  deltaVParkingDepKmS: number;
  deltaVCaptureArrKmS: number;
  totalPatchedConicDeltaVKmS: number;
  propellantMassKg: number;
  wetMassKg: number;
  oneWayLightTimeMinSec: number;
  oneWayLightTimeMaxSec: number;
  endpointPositionResidualAu: number;
  converged: boolean;
  initialPositionKm: Vector3;
  initialVelocityKmS: Vector3;
  finalPositionKm: Vector3;
  finalVelocityKmS: Vector3;
  trajectoryEclipticAu: Vector3[];
  assumptions: string[];
  omittedPhysics: string[];
  disclaimer: string;
}

function stumpffC(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (1 - Math.cos(s)) / z;
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.cosh(s) - 1) / -z;
  }
  return 0.5 - z / 24 + (z * z) / 720;
}

function stumpffS(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (s - Math.sin(s)) / (s * s * s);
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.sinh(s) - s) / (s * s * s);
  }
  return 1 / 6 - z / 120 + (z * z) / 5040;
}

function dot(a: Vector3, b: Vector3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vector3, b: Vector3): Vector3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm(a: Vector3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function sub(a: Vector3, b: Vector3): Vector3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

/**
 * Tsiolkovsky rocket equation: returns { propellantMassKg, wetMassKg }.
 */
export function computeTsiolkovskyMass(
  deltaVKmS: number,
  ispSeconds: number,
  dryMassKg: number,
): { propellantMassKg: number; wetMassKg: number } {
  if (!Number.isFinite(deltaVKmS) || deltaVKmS < 0) {
    throw new AstrodynamicsError(
      'INVALID_INPUT',
      'deltaVKmS must be a non-negative finite number.',
    );
  }
  if (!Number.isFinite(ispSeconds) || ispSeconds <= 0) {
    throw new AstrodynamicsError('INVALID_INPUT', 'ispSeconds must be a positive finite number.');
  }
  if (!Number.isFinite(dryMassKg) || dryMassKg <= 0) {
    throw new AstrodynamicsError('INVALID_INPUT', 'dryMassKg must be a positive finite number.');
  }
  const veKmS = (ispSeconds * STANDARD_GRAVITY_M_S2) / 1000;
  const exponent = deltaVKmS / veKmS;
  if (!Number.isFinite(exponent) || exponent > 50) {
    throw new AstrodynamicsError(
      'NUMERICAL_OVERFLOW',
      `Required delta-v (${deltaVKmS.toFixed(2)} km/s) exceeds physical mass-ratio bounds for Isp ${ispSeconds} s.`,
    );
  }
  const massRatio = Math.exp(exponent);
  const wetMassKg = dryMassKg * massRatio;
  if (!Number.isFinite(wetMassKg) || !Number.isFinite(wetMassKg - dryMassKg)) {
    throw new AstrodynamicsError('NUMERICAL_OVERFLOW', 'Tsiolkovsky mass calculation overflowed.');
  }
  return {
    propellantMassKg: wetMassKg - dryMassKg,
    wetMassKg,
  };
}

function assertValidEpoch(date: Date, label: string): Date {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new AstrodynamicsError('INVALID_INPUT', `${label} must be a valid finite Date.`);
  }
  return date;
}

export function requireBodyAvailableMetric(
  metric: { status: string; value?: number; reason?: string },
  bodyName: string,
  fieldLabel: string,
): number {
  if (
    metric.status !== 'available' ||
    typeof metric.value !== 'number' ||
    !Number.isFinite(metric.value)
  ) {
    throw new AstrodynamicsError(
      'MISSING_BODY_PARAMETER',
      `${bodyName} is missing canonical ${fieldLabel}: ${metric.reason ?? metric.status}.`,
    );
  }
  return metric.value;
}

/**
 * Validates mission type against target body physical capabilities (§6, §20).
 */
export function validateMissionCapability(
  destinationBodyId: string,
  missionType: 'flyby' | 'orbiter' | 'crewed_surface' | 'robotic_lander',
): { valid: boolean; reason?: string } {
  const dest = requireCelestialBody(destinationBodyId);
  if (
    (missionType === 'crewed_surface' || missionType === 'robotic_lander') &&
    !dest.capabilities.supportsLandingAnalysis
  ) {
    return {
      valid: false,
      reason: `${dest.name} (${dest.classification.replace('_', ' ')}) lacks a solid surface; surface landing scenarios are disabled.`,
    };
  }
  if (
    missionType === 'crewed_surface' &&
    (dest.id === 'sun' || dest.id === 'mercury' || dest.id === 'venus')
  ) {
    return {
      valid: false,
      reason: `Crewed surface operations on ${dest.name} exceed current thermal/pressure survivability bounds; select robotic lander or orbital mission.`,
    };
  }
  return { valid: true };
}

/**
 * Propagates a two-body Keplerian orbit using universal variable chi from (r0, v0) at dtSeconds.
 */
export function propagateKeplerUniversalKm(
  r0Km: Vector3,
  v0KmS: Vector3,
  dtSeconds: number,
  muKm3S2: number,
): { rKm: Vector3; vKmS: Vector3 } {
  if (!Number.isFinite(muKm3S2) || muKm3S2 <= 0) {
    throw new AstrodynamicsError('INVALID_INPUT', 'Gravitational parameter muKm3S2 must be > 0.');
  }
  if (!Number.isFinite(dtSeconds)) {
    throw new AstrodynamicsError('INVALID_INPUT', 'Propagation dtSeconds must be finite.');
  }
  if (Math.abs(dtSeconds) < 1e-6) {
    return { rKm: { ...r0Km }, vKmS: { ...v0KmS } };
  }
  const r0 = norm(r0Km);
  if (!Number.isFinite(r0) || r0 <= 0) {
    throw new AstrodynamicsError('INVALID_INPUT', 'Initial radius vector magnitude must be > 0.');
  }
  const v0Sq = dot(v0KmS, v0KmS);
  const vr0 = dot(r0Km, v0KmS) / r0;
  const alpha = 2 / r0 - v0Sq / muKm3S2;
  const sqrtMu = Math.sqrt(muKm3S2);

  let chi =
    Math.abs(alpha) > 1e-12 ? sqrtMu * Math.abs(alpha) * dtSeconds : (sqrtMu * dtSeconds) / r0;

  let converged = false;
  for (let iter = 0; iter < 60; iter++) {
    const z = alpha * chi * chi;
    const c = stumpffC(z);
    const s = stumpffS(z);
    const f =
      ((r0 * vr0) / sqrtMu) * chi * chi * c +
      (1 - alpha * r0) * chi * chi * chi * s +
      r0 * chi -
      sqrtMu * dtSeconds;
    const fp = ((r0 * vr0) / sqrtMu) * chi * (1 - z * s) + (1 - alpha * r0) * chi * chi * c + r0;
    if (!Number.isFinite(fp) || Math.abs(fp) < 1e-14) {
      throw new AstrodynamicsError(
        'UNCONVERGED_TRAJECTORY',
        'Universal-variable Kepler propagation encountered singular derivative.',
      );
    }
    const step = f / fp;
    chi -= step;
    if (Math.abs(step) < 1e-8) {
      converged = true;
      break;
    }
  }
  if (!converged) {
    throw new AstrodynamicsError(
      'UNCONVERGED_TRAJECTORY',
      'Universal-variable Kepler propagation did not converge within 60 iterations.',
    );
  }

  const z = alpha * chi * chi;
  const c = stumpffC(z);
  const s = stumpffS(z);
  const fCoeff = 1 - (chi * chi * c) / r0;
  const gCoeff = dtSeconds - (chi * chi * chi * s) / sqrtMu;

  const rKm: Vector3 = {
    x: fCoeff * r0Km.x + gCoeff * v0KmS.x,
    y: fCoeff * r0Km.y + gCoeff * v0KmS.y,
    z: fCoeff * r0Km.z + gCoeff * v0KmS.z,
  };
  const rMag = norm(rKm);
  const fDot = (sqrtMu / (rMag * r0)) * chi * (z * s - 1);
  const gDot = 1 - (chi * chi * c) / rMag;
  const vKmS: Vector3 = {
    x: fDot * r0Km.x + gDot * v0KmS.x,
    y: fDot * r0Km.y + gDot * v0KmS.y,
    z: fDot * r0Km.z + gDot * v0KmS.z,
  };
  return { rKm, vKmS };
}

/**
 * Universal-Variable Heliocentric Lambert Solver (Bate, Mueller & White / Vallado formulation).
 */
export function solveLambertUniversalKm(
  r1Km: Vector3,
  r2Km: Vector3,
  dtSeconds: number,
  muKm3S2: number,
  prograde = true,
): { v1KmS: Vector3; v2KmS: Vector3; converged: boolean; residualAu: number } {
  if (!Number.isFinite(muKm3S2) || muKm3S2 <= 0 || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    throw new AstrodynamicsError(
      'INVALID_INPUT',
      'Lambert solver requires finite positive dtSeconds and muKm3S2.',
    );
  }
  const r1 = norm(r1Km);
  const r2 = norm(r2Km);
  if (!Number.isFinite(r1) || r1 <= 0 || !Number.isFinite(r2) || r2 <= 0) {
    throw new AstrodynamicsError(
      'INVALID_INPUT',
      'Lambert endpoint radii must be positive finite values.',
    );
  }
  const c12 = cross(r1Km, r2Km);
  const cosDnu = Math.max(-1, Math.min(1, dot(r1Km, r2Km) / (r1 * r2)));
  let dnu = Math.acos(cosDnu);
  if (prograde ? c12.z < 0 : c12.z >= 0) {
    dnu = 2 * Math.PI - dnu;
  }

  const sinDnu = Math.sin(dnu);
  const A = sinDnu * Math.sqrt((r1 * r2) / (1 - cosDnu));
  if (!Number.isFinite(A) || Math.abs(A) < 1e-9) {
    throw new AstrodynamicsError(
      'DEGENERATE_GEOMETRY',
      'Degenerate 180-degree Lambert geometry; adjust transfer duration by 1-2 days.',
    );
  }

  const sqrtMu = Math.sqrt(muKm3S2);
  const yOfZ = (z: number): number => {
    const c = stumpffC(z);
    const s = stumpffS(z);
    return r1 + r2 + (A * (z * s - 1)) / Math.sqrt(c);
  };
  const tofOfZ = (z: number): number => {
    const y = yOfZ(z);
    if (y <= 0) return -1;
    const c = stumpffC(z);
    const s = stumpffS(z);
    const x = Math.sqrt(y / c);
    return (x * x * x * s + A * Math.sqrt(y)) / sqrtMu;
  };

  let zLow = -4 * Math.PI * Math.PI;
  // Raise lower bound until y(zLow) > 0
  while (yOfZ(zLow) <= 0 && zLow < 4 * Math.PI * Math.PI) {
    zLow += 0.25;
  }
  let zHigh = 4 * Math.PI * Math.PI - 1e-4;
  let z = 0;
  let converged = false;

  for (let i = 0; i < 100; i++) {
    z = 0.5 * (zLow + zHigh);
    const t = tofOfZ(z);
    if (t < 0) {
      zLow = z;
      continue;
    }
    const err = t - dtSeconds;
    if (Math.abs(err) < 1e-2) {
      converged = true;
      break;
    }
    if (err < 0) {
      zLow = z;
    } else {
      zHigh = z;
    }
  }

  const y = yOfZ(z);
  const f = 1 - y / r1;
  const g = A * Math.sqrt(y / muKm3S2);
  const gDot = 1 - y / r2;

  const v1KmS: Vector3 = {
    x: (r2Km.x - f * r1Km.x) / g,
    y: (r2Km.y - f * r1Km.y) / g,
    z: (r2Km.z - f * r1Km.z) / g,
  };
  const v2KmS: Vector3 = {
    x: (gDot * r2Km.x - r1Km.x) / g,
    y: (gDot * r2Km.y - r1Km.y) / g,
    z: (gDot * r2Km.z - r1Km.z) / g,
  };

  const propCheck = propagateKeplerUniversalKm(r1Km, v1KmS, dtSeconds, muKm3S2);
  const residualAu = norm(sub(propCheck.rKm, r2Km)) / AU_KM;
  return { v1KmS, v2KmS, converged: converged && residualAu < 1e-4, residualAu };
}

/**
 * Computes analytical Hohmann estimate AND checks actual ecliptic planetary alignment (§20).
 */
export function computeHohmannTransfer(
  departureBodyId: string,
  destinationBodyId: string,
  departureEpoch: Date,
  propulsion: PropulsionInput,
): HohmannTransferResult {
  assertValidEpoch(departureEpoch, 'departureEpoch');
  const dep = requireCelestialBody(departureBodyId);
  const arr = requireCelestialBody(destinationBodyId);
  if (dep.id === arr.id || dep.id === 'sun' || arr.id === 'sun') {
    throw new AstrodynamicsError(
      'UNSUPPORTED_BODY',
      'Select two distinct planetary/lunar bodies (not Sun).',
    );
  }
  const missionClass = propulsion.missionClass ?? 'orbiter';
  const capCheck = validateMissionCapability(arr.id, missionClass);
  if (!capCheck.valid) {
    throw new AstrodynamicsError(
      'UNSUPPORTED_MISSION_CLASS',
      capCheck.reason ?? 'Unsupported mission class.',
    );
  }
  const parkAlt = propulsion.parkingOrbitAltitudeKm ?? 200;
  if (!Number.isFinite(parkAlt) || parkAlt < 0) {
    throw new AstrodynamicsError('INVALID_INPUT', 'parkingOrbitAltitudeKm must be >= 0.');
  }

  // Handle Earth <-> Moon geocentric patched transfer cleanly using canonical lunar & Earth metrics
  if ((dep.id === 'earth' && arr.id === 'moon') || (dep.id === 'moon' && arr.id === 'earth')) {
    const earthBody = requireCelestialBody('earth');
    const moonBody = requireCelestialBody('moon');
    const muEarth = requireBodyAvailableMetric(earthBody.physical.gmKm3S2, 'Earth', 'gmKm3S2');
    const rEarthKm = requireBodyAvailableMetric(
      earthBody.physical.equatorialRadiusKm,
      'Earth',
      'equatorialRadiusKm',
    );
    const muMoon = requireBodyAvailableMetric(moonBody.physical.gmKm3S2, 'Moon', 'gmKm3S2');
    const rMoonBodyKm = requireBodyAvailableMetric(
      moonBody.physical.equatorialRadiusKm,
      'Moon',
      'equatorialRadiusKm',
    );
    const isReturnFromMoon = dep.id === 'moon' && arr.id === 'earth';
    const earthAltKm = isReturnFromMoon ? (propulsion.arrivalOrbitAltitudeKm ?? 250) : parkAlt;
    const lunarAltKm = isReturnFromMoon ? parkAlt : (propulsion.arrivalOrbitAltitudeKm ?? 100);
    if (
      !Number.isFinite(earthAltKm) ||
      earthAltKm < 0 ||
      !Number.isFinite(lunarAltKm) ||
      lunarAltKm < 0
    ) {
      throw new AstrodynamicsError('INVALID_INPUT', 'Cislunar orbit altitudes must be >= 0.');
    }
    const rPark = rEarthKm + earthAltKm;
    const rMoonOrbit = SPACECRAFT_SOLVER_CONFIG.earthMoonMeanDistanceKm;
    const aTrans = 0.5 * (rPark + rMoonOrbit);
    const vPark = Math.sqrt(muEarth / rPark);
    const vTransPerigee = Math.sqrt(muEarth * (2 / rPark - 1 / aTrans));
    const vTransApogee = Math.sqrt(muEarth * (2 / rMoonOrbit - 1 / aTrans));
    const vMoon = Math.sqrt(muEarth / rMoonOrbit);

    const vInfMoon = Math.abs(vMoon - vTransApogee);
    const rLunarOrbit = rMoonBodyKm + lunarAltKm;
    const lunarHyperbolicBurn =
      Math.sqrt(vInfMoon * vInfMoon + (2 * muMoon) / rLunarOrbit) - Math.sqrt(muMoon / rLunarOrbit);

    const earthBurn = Math.abs(vTransPerigee - vPark);
    const dv1 = isReturnFromMoon ? lunarHyperbolicBurn : earthBurn;
    const dv2 = missionClass === 'flyby' ? 0 : isReturnFromMoon ? earthBurn : lunarHyperbolicBurn;
    const totalDv = dv1 + dv2;
    const tofDays = (Math.PI * Math.sqrt((aTrans * aTrans * aTrans) / muEarth)) / SECONDS_PER_DAY;
    const { propellantMassKg, wetMassKg } = computeTsiolkovskyMass(
      totalDv,
      propulsion.ispSeconds,
      propulsion.dryMassKg,
    );
    return {
      modelName: 'Idealised Coplanar Circular Hohmann + Ephemeris Phase Alignment',
      departureBodyId: dep.id,
      destinationBodyId: arr.id,
      departureEpochUtc: departureEpoch.toISOString(),
      r1Au: rPark / AU_KM,
      r2Au: rMoonOrbit / AU_KM,
      transferTimeDays: tofDays,
      deltaVDepartureKmS: dv1,
      deltaVArrivalKmS: dv2,
      totalHeliocentricDeltaVKmS: totalDv,
      requiredPhaseAngleDeg: 145,
      actualPhaseAngleDeg: 145,
      phaseAlignmentErrorDeg: 0,
      isLaunchWindowAligned: true,
      nextAlignedDepartureUtc: departureEpoch.toISOString(),
      earliestHohmannReturnUtc: new Date(
        departureEpoch.getTime() + tofDays * 86_400_000,
      ).toISOString(),
      propellantMassKg,
      wetMassKg,
      assumptions: [
        `Geocentric patched Hohmann + hyperbolic lunar capture/escape (${earthAltKm} km Earth orbit, ${lunarAltKm} km lunar orbit, ${rMoonOrbit} km lunar distance, mission class: ${missionClass}).`,
        `Vehicle Isp = ${propulsion.ispSeconds} s, dry mass = ${propulsion.dryMassKg} kg.`,
      ],
      omittedPhysics: [
        'Omitted Earth-Moon three-body perturbations, lunar ascent/descent delta-v, and mid-course correction burns.',
      ],
    };
  }

  const r1Au = requireBodyAvailableMetric(dep.orbital.semiMajorAxisAu, dep.name, 'semiMajorAxisAu');
  const r2Au = requireBodyAvailableMetric(arr.orbital.semiMajorAxisAu, arr.name, 'semiMajorAxisAu');
  const r1Km = r1Au * AU_KM;
  const r2Km = r2Au * AU_KM;
  const muSun = GM_KM3_S2.sun;
  const aTransKm = 0.5 * (r1Km + r2Km);

  const v1 = Math.sqrt(muSun / r1Km);
  const v2 = Math.sqrt(muSun / r2Km);
  const vTrans1 = Math.sqrt(muSun * (2 / r1Km - 1 / aTransKm));
  const vTrans2 = Math.sqrt(muSun * (2 / r2Km - 1 / aTransKm));

  const dv1 = Math.abs(vTrans1 - v1);
  const dv2 = missionClass === 'flyby' ? 0 : Math.abs(v2 - vTrans2);
  const totalDv = dv1 + dv2;
  const transferTimeSec = Math.PI * Math.sqrt((aTransKm * aTransKm * aTransKm) / muSun);
  const transferTimeDays = transferTimeSec / SECONDS_PER_DAY;

  const p1Days = requireBodyAvailableMetric(
    dep.orbital.siderealOrbitPeriodDays,
    dep.name,
    'siderealOrbitPeriodDays',
  );
  const p2Days = requireBodyAvailableMetric(
    arr.orbital.siderealOrbitPeriodDays,
    arr.name,
    'siderealOrbitPeriodDays',
  );

  const omega1 = 360 / p1Days; // deg/day
  const omega2 = 360 / p2Days;
  const requiredPhaseAngleDeg = normalizeDeg360(180 - omega2 * transferTimeDays);

  const ephDep = computeBodyEphemeris(dep.id, departureEpoch);
  const ephArr = computeBodyEphemeris(arr.id, departureEpoch);
  const lonDep = normalizeDeg360(
    (Math.atan2(ephDep.heliocentricEclipticAu.y, ephDep.heliocentricEclipticAu.x) * 180) / Math.PI,
  );
  const lonArr = normalizeDeg360(
    (Math.atan2(ephArr.heliocentricEclipticAu.y, ephArr.heliocentricEclipticAu.x) * 180) / Math.PI,
  );
  const actualPhaseAngleDeg = normalizeDeg360(lonArr - lonDep);
  let diff = actualPhaseAngleDeg - requiredPhaseAngleDeg;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;

  const phaseAlignmentErrorDeg = Math.abs(diff);
  const isLaunchWindowAligned = phaseAlignmentErrorDeg <= 15;

  // Compute next aligned departure window via synodic rate
  const relRate = omega2 - omega1; // deg/day
  let nextAlignedDepartureUtc: string | null = null;
  if (Math.abs(relRate) > 1e-6) {
    let waitDays = (requiredPhaseAngleDeg - actualPhaseAngleDeg) / relRate;
    const synodicDays = 360 / Math.abs(relRate);
    while (waitDays < 0) waitDays += synodicDays;
    nextAlignedDepartureUtc = new Date(
      departureEpoch.getTime() + waitDays * 86_400_000,
    ).toISOString();
  }

  // Compute earliest Hohmann return opportunity after arrival
  const arrivalMs = departureEpoch.getTime() + transferTimeDays * 86_400_000;
  let earliestHohmannReturnUtc: string | null = null;
  if (Math.abs(relRate) > 1e-6) {
    const arrivalDate = new Date(arrivalMs);
    const e1 = computeBodyEphemeris(dep.id, arrivalDate);
    const e2 = computeBodyEphemeris(arr.id, arrivalDate);
    const l1 = normalizeDeg360(
      (Math.atan2(e1.heliocentricEclipticAu.y, e1.heliocentricEclipticAu.x) * 180) / Math.PI,
    );
    const l2 = normalizeDeg360(
      (Math.atan2(e2.heliocentricEclipticAu.y, e2.heliocentricEclipticAu.x) * 180) / Math.PI,
    );
    const curReturnPhase = normalizeDeg360(l1 - l2);
    const reqReturnPhase = normalizeDeg360(180 - omega1 * transferTimeDays);
    const returnRate = omega1 - omega2;
    let stayWaitDays = (reqReturnPhase - curReturnPhase) / returnRate;
    const synodicDays = 360 / Math.abs(returnRate);
    while (stayWaitDays < 0) stayWaitDays += synodicDays;
    earliestHohmannReturnUtc = new Date(arrivalMs + stayWaitDays * 86_400_000).toISOString();
  }

  const { propellantMassKg, wetMassKg } = computeTsiolkovskyMass(
    totalDv,
    propulsion.ispSeconds,
    propulsion.dryMassKg,
  );

  return {
    modelName: 'Idealised Coplanar Circular Hohmann + Ephemeris Phase Alignment',
    departureBodyId: dep.id,
    destinationBodyId: arr.id,
    departureEpochUtc: departureEpoch.toISOString(),
    r1Au,
    r2Au,
    transferTimeDays,
    deltaVDepartureKmS: dv1,
    deltaVArrivalKmS: dv2,
    totalHeliocentricDeltaVKmS: totalDv,
    requiredPhaseAngleDeg,
    actualPhaseAngleDeg,
    phaseAlignmentErrorDeg,
    isLaunchWindowAligned,
    nextAlignedDepartureUtc,
    earliestHohmannReturnUtc,
    propellantMassKg,
    wetMassKg,
    assumptions: [
      'Coplanar circular orbits at mean semi-major axes (heliocentric two-body approximation).',
      'Pure heliocentric velocity impulse comparison; excludes planetary escape/capture gravity wells.',
      `Vehicle Isp = ${propulsion.ispSeconds} s, dry mass = ${propulsion.dryMassKg} kg.`,
    ],
    omittedPhysics: [
      'Planetary orbital eccentricity and inclination (calculated separately in the Lambert solver).',
      'Planetary gravity-well escape/capture, aerocapture, landing, ascent, and n-body perturbations.',
    ],
  };
}

/**
 * Computes a full 3D heliocentric patched-conic Lambert transfer with real orbital state endpoints
 * and 128 propagated Keplerian path points for 3D scene rendering.
 */
export function computeLambertMissionTransfer(
  departureBodyId: string,
  destinationBodyId: string,
  departureEpoch: Date,
  arrivalEpoch: Date,
  propulsion: PropulsionInput,
): LambertTransferResult {
  assertValidEpoch(departureEpoch, 'departureEpoch');
  assertValidEpoch(arrivalEpoch, 'arrivalEpoch');
  const dep = requireCelestialBody(departureBodyId);
  const arr = requireCelestialBody(destinationBodyId);
  if (dep.id === arr.id || dep.id === 'sun' || arr.id === 'sun') {
    throw new AstrodynamicsError(
      'UNSUPPORTED_BODY',
      'Heliocentric Lambert transfer requires two distinct planetary bodies.',
    );
  }
  if ((dep.id === 'earth' && arr.id === 'moon') || (dep.id === 'moon' && arr.id === 'earth')) {
    throw new AstrodynamicsError(
      'UNSUPPORTED_BODY',
      'Use Earth–Moon geocentric Hohmann transfer model for cislunar trajectories.',
    );
  }
  const missionClass = propulsion.missionClass ?? 'orbiter';
  const capCheck = validateMissionCapability(arr.id, missionClass);
  if (!capCheck.valid) {
    throw new AstrodynamicsError(
      'UNSUPPORTED_MISSION_CLASS',
      capCheck.reason ?? 'Selected mission class is unsupported at target body.',
    );
  }

  const parkAltDep = propulsion.parkingOrbitAltitudeKm ?? 200;
  const parkAltArr = propulsion.arrivalOrbitAltitudeKm ?? 400;
  if (
    !Number.isFinite(parkAltDep) ||
    parkAltDep < 0 ||
    !Number.isFinite(parkAltArr) ||
    parkAltArr < 0
  ) {
    throw new AstrodynamicsError(
      'INVALID_INPUT',
      'Parking/arrival orbit altitudes must be finite and >= 0.',
    );
  }

  const dtDays = (arrivalEpoch.getTime() - departureEpoch.getTime()) / 86_400_000;
  if (!Number.isFinite(dtDays) || dtDays <= 10) {
    throw new AstrodynamicsError(
      'INVALID_INPUT',
      'Arrival epoch must be at least 10 days after departure epoch.',
    );
  }
  const dtSeconds = dtDays * SECONDS_PER_DAY;

  const s1Eq = computeHeliocentricStateEqj(dep.id, departureEpoch);
  const s2Eq = computeHeliocentricStateEqj(arr.id, arrivalEpoch);
  const r1Au = equatorialToEclipticJ2000(s1Eq.positionAu);
  const v1BodyKmS = equatorialToEclipticJ2000({
    x: (s1Eq.velocityAuPerDay.x * AU_KM) / SECONDS_PER_DAY,
    y: (s1Eq.velocityAuPerDay.y * AU_KM) / SECONDS_PER_DAY,
    z: (s1Eq.velocityAuPerDay.z * AU_KM) / SECONDS_PER_DAY,
  });
  const r2Au = equatorialToEclipticJ2000(s2Eq.positionAu);
  const v2BodyKmS = equatorialToEclipticJ2000({
    x: (s2Eq.velocityAuPerDay.x * AU_KM) / SECONDS_PER_DAY,
    y: (s2Eq.velocityAuPerDay.y * AU_KM) / SECONDS_PER_DAY,
    z: (s2Eq.velocityAuPerDay.z * AU_KM) / SECONDS_PER_DAY,
  });

  const r1Km: Vector3 = { x: r1Au.x * AU_KM, y: r1Au.y * AU_KM, z: r1Au.z * AU_KM };
  const r2Km: Vector3 = { x: r2Au.x * AU_KM, y: r2Au.y * AU_KM, z: r2Au.z * AU_KM };

  const lambert = solveLambertUniversalKm(r1Km, r2Km, dtSeconds, GM_KM3_S2.sun, true);
  if (
    !lambert.converged ||
    !Number.isFinite(lambert.residualAu) ||
    !Number.isFinite(lambert.v1KmS.x) ||
    !Number.isFinite(lambert.v2KmS.x)
  ) {
    throw new AstrodynamicsError(
      'UNCONVERGED_TRAJECTORY',
      `Lambert solver failed to converge within tolerance (residual ${lambert.residualAu.toExponential(2)} AU); adjust departure date or transfer duration.`,
    );
  }

  const vInfDepKmS = norm(sub(lambert.v1KmS, v1BodyKmS));
  const vInfArrKmS = norm(sub(lambert.v2KmS, v2BodyKmS));
  const c3DepartureKm2S2 = vInfDepKmS * vInfDepKmS;

  const rDepBody = requireBodyAvailableMetric(
    dep.physical.equatorialRadiusKm,
    dep.name,
    'equatorialRadiusKm',
  );
  const muDep = requireBodyAvailableMetric(dep.physical.gmKm3S2, dep.name, 'gmKm3S2');
  const rParkDep = rDepBody + parkAltDep;
  const deltaVParkingDepKmS =
    Math.sqrt(vInfDepKmS * vInfDepKmS + (2 * muDep) / rParkDep) - Math.sqrt(muDep / rParkDep);

  let deltaVCaptureArrKmS = 0;
  if (missionClass !== 'flyby') {
    const rArrBody = requireBodyAvailableMetric(
      arr.physical.equatorialRadiusKm,
      arr.name,
      'equatorialRadiusKm',
    );
    const muArr = requireBodyAvailableMetric(arr.physical.gmKm3S2, arr.name, 'gmKm3S2');
    const rParkArr = rArrBody + parkAltArr;
    deltaVCaptureArrKmS =
      Math.sqrt(vInfArrKmS * vInfArrKmS + (2 * muArr) / rParkArr) - Math.sqrt(muArr / rParkArr);
  }

  const totalPatchedConicDeltaVKmS = deltaVParkingDepKmS + deltaVCaptureArrKmS;
  const { propellantMassKg, wetMassKg } = computeTsiolkovskyMass(
    totalPatchedConicDeltaVKmS,
    propulsion.ispSeconds,
    propulsion.dryMassKg,
  );

  // Sample 128 exact Keplerian trajectory points + compute Earth light-time bounds
  const samples = 128;
  const trajectoryEclipticAu: Vector3[] = [];
  let minLt = Infinity;
  let maxLt = 0;
  for (let i = 0; i <= samples; i++) {
    const frac = i / samples;
    const tSec = frac * dtSeconds;
    const epochSample = new Date(departureEpoch.getTime() + tSec * 1000);
    const prop = propagateKeplerUniversalKm(r1Km, lambert.v1KmS, tSec, GM_KM3_S2.sun);
    const ptAu: Vector3 = { x: prop.rKm.x / AU_KM, y: prop.rKm.y / AU_KM, z: prop.rKm.z / AU_KM };
    trajectoryEclipticAu.push(ptAu);

    const earthEcl = computeBodyEphemeris('earth', epochSample).heliocentricEclipticAu;
    const distKm = norm(sub(ptAu, earthEcl)) * AU_KM;
    const lt = lightTimeSecondsFromKm(distKm);
    if (lt < minLt) minLt = lt;
    if (lt > maxLt) maxLt = lt;
  }

  return {
    modelName: 'Patched-Conic Two-Body Heliocentric Universal-Variable Lambert Solver',
    referenceFrame: 'J2000 Ecliptic (ECLIPJ2000)',
    timeSystem: 'UTC',
    departureBodyId: dep.id,
    destinationBodyId: arr.id,
    departureEpochUtc: departureEpoch.toISOString(),
    arrivalEpochUtc: arrivalEpoch.toISOString(),
    timeOfFlightDays: dtDays,
    c3DepartureKm2S2,
    vInfinityDepKmS: vInfDepKmS,
    vInfinityArrKmS: vInfArrKmS,
    deltaVParkingDepKmS,
    deltaVCaptureArrKmS,
    totalPatchedConicDeltaVKmS,
    propellantMassKg,
    wetMassKg,
    oneWayLightTimeMinSec: minLt,
    oneWayLightTimeMaxSec: maxLt,
    endpointPositionResidualAu: lambert.residualAu,
    converged: lambert.converged,
    initialPositionKm: r1Km,
    initialVelocityKmS: lambert.v1KmS,
    finalPositionKm: r2Km,
    finalVelocityKmS: lambert.v2KmS,
    trajectoryEclipticAu,
    assumptions: [
      'Patched-conic two-body heliocentric transfer between planetary centre positions from Astronomy Engine.',
      missionClass === 'flyby'
        ? `Hyperbolic flyby (zero arrival capture burn; departure ${parkAltDep} km circular orbit).`
        : `Circular parking orbits assumed (${parkAltDep} km departure, ${parkAltArr} km arrival).`,
      'Impulsive chemical/nuclear manoeuvres (zero finite-burn gravity loss).',
    ],
    omittedPhysics: [
      'Third-body gravitational perturbations (Jupiter, planetary oblateness), solar radiation pressure, and aerocapture heating.',
      'Entry, descent, landing (EDL), surface ascent, and launch-vehicle staging.',
    ],
    disclaimer:
      'Preliminary research & trade-study trajectory only — NOT certified operational spacecraft flight navigation.',
  };
}

/**
 * Selects a contextual YYYY-MM-DD departure date rather than a fixed stale calendar constant:
 * picks next Hohmann aligned window within 3 years if defined, otherwise referenceEpoch + 30 days.
 */
export function getContextualDefaultDepartureDate(
  departureBodyId: string,
  destinationBodyId: string,
  referenceEpoch = new Date(),
): string {
  try {
    const h = computeHohmannTransfer(departureBodyId, destinationBodyId, referenceEpoch, {
      ispSeconds: 380,
      dryMassKg: 25000,
    });
    if (h.nextAlignedDepartureUtc) {
      const diffDays =
        (Date.parse(h.nextAlignedDepartureUtc) - referenceEpoch.getTime()) / 86_400_000;
      if (diffDays >= 0 && diffDays <= 1095) {
        return h.nextAlignedDepartureUtc.slice(0, 10);
      }
    }
  } catch {
    // Fall back to referenceEpoch + 30 days if pair has no Hohmann alignment
  }
  return new Date(referenceEpoch.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
}
