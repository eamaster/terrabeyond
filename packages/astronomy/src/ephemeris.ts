import * as Astronomy from 'astronomy-engine';
import {
  AU_KM,
  J2000_OBLIQUITY_DEG,
  dateToJulianDate,
  daysSinceJ2000,
  degToRad,
  lightTimeSecondsFromKm,
  normalizeDeg360,
  requireCelestialBody,
  type Ephemeris,
  type Vector3,
} from '@terrabeyond/domain';

export interface ObserverSite {
  latitudeDeg: number;
  longitudeDeg: number;
  elevationM?: number;
}

export interface StateVectorAuDay {
  positionAu: Vector3;
  velocityAuPerDay: Vector3;
}

export interface BodyOrientationState {
  bodyId: string;
  epochUtc: string;
  poleRaDeg: number;
  poleDecDeg: number;
  primeMeridianAngleDeg: number;
  obliquityDeg: number | null;
  modelName: string;
  isApproximation: boolean;
}

export interface AstronomicalEvent {
  bodyId: string;
  eventType: 'opposition' | 'conjunction' | 'greatest_elongation' | 'full_moon' | 'new_moon';
  epochUtc: string;
  details: string;
}

export const ASTRONOMY_VALIDITY_START_UTC = '1700-01-01T00:00:00.000Z';
export const ASTRONOMY_VALIDITY_STOP_UTC = '2200-01-01T00:00:00.000Z';
export const ASTRONOMY_MODEL_NAME =
  'Astronomy Engine (VSOP87/ELP2000-82B + JPL DE405 outer planet fit)';

const OBLIQUITY_RAD = degToRad(J2000_OBLIQUITY_DEG);
const COS_OBL = Math.cos(OBLIQUITY_RAD);
const SIN_OBL = Math.sin(OBLIQUITY_RAD);

const BODY_MAP: Record<string, Astronomy.Body> = {
  sun: Astronomy.Body.Sun,
  mercury: Astronomy.Body.Mercury,
  venus: Astronomy.Body.Venus,
  earth: Astronomy.Body.Earth,
  moon: Astronomy.Body.Moon,
  mars: Astronomy.Body.Mars,
  jupiter: Astronomy.Body.Jupiter,
  saturn: Astronomy.Body.Saturn,
  uranus: Astronomy.Body.Uranus,
  neptune: Astronomy.Body.Neptune,
  pluto: Astronomy.Body.Pluto,
};

export function toAstronomyBody(bodyId: string): Astronomy.Body {
  const mapped = BODY_MAP[bodyId.toLowerCase()];
  if (!mapped) {
    throw new Error(`No Astronomy Engine ephemeris model for body "${bodyId}".`);
  }
  return mapped;
}

/**
 * Validates epoch stays within the documented analytical/ephemeris validity window.
 */
export function assertSupportedEpoch(date: Date): Date {
  const ms = date.getTime();
  if (!Number.isFinite(ms)) {
    throw new Error('Invalid astronomical epoch timestamp.');
  }
  const minMs = Date.parse(ASTRONOMY_VALIDITY_START_UTC);
  const maxMs = Date.parse(ASTRONOMY_VALIDITY_STOP_UTC);
  if (ms < minMs || ms > maxMs) {
    throw new Error(
      `Epoch ${date.toISOString()} is outside validated range (${ASTRONOMY_VALIDITY_START_UTC} to ${ASTRONOMY_VALIDITY_STOP_UTC}).`,
    );
  }
  return date;
}

/**
 * Rotates J2000 Equatorial (EQJ/ICRF) Cartesian coordinates into J2000 Ecliptic (ECLIPJ2000).
 */
export function equatorialToEclipticJ2000(v: Vector3): Vector3 {
  return {
    x: v.x,
    y: v.y * COS_OBL + v.z * SIN_OBL,
    z: -v.y * SIN_OBL + v.z * COS_OBL,
  };
}

export function vectorLength(v: Vector3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/**
 * Computes heliocentric J2000 Equatorial state vector (AU and AU/day).
 * Uses Astronomy.HelioState for planets and Sun+GeoMoonState for Moon.
 */
export function computeHeliocentricStateEqj(bodyId: string, epoch: Date): StateVectorAuDay {
  const date = assertSupportedEpoch(epoch);
  const id = bodyId.toLowerCase();
  if (id === 'sun') {
    return {
      positionAu: { x: 0, y: 0, z: 0 },
      velocityAuPerDay: { x: 0, y: 0, z: 0 },
    };
  }
  if (id === 'moon') {
    const earth = Astronomy.HelioState(Astronomy.Body.Earth, date);
    const moonGeo = Astronomy.GeoMoonState(date);
    return {
      positionAu: {
        x: earth.x + moonGeo.x,
        y: earth.y + moonGeo.y,
        z: earth.z + moonGeo.z,
      },
      velocityAuPerDay: {
        x: earth.vx + moonGeo.vx,
        y: earth.vy + moonGeo.vy,
        z: earth.vz + moonGeo.vz,
      },
    };
  }
  const astroBody = toAstronomyBody(id);
  const st = Astronomy.HelioState(astroBody, date);
  return {
    positionAu: { x: st.x, y: st.y, z: st.z },
    velocityAuPerDay: { x: st.vx, y: st.vy, z: st.vz },
  };
}

/**
 * Computes geocentric Moon vector in J2000 Equatorial and Ecliptic frames (AU).
 */
export function computeGeocentricMoonAu(epoch: Date): {
  equatorialAu: Vector3;
  eclipticAu: Vector3;
} {
  const date = assertSupportedEpoch(epoch);
  const v = Astronomy.GeoMoon(date);
  const eq = { x: v.x, y: v.y, z: v.z };
  return {
    equatorialAu: eq,
    eclipticAu: equatorialToEclipticJ2000(eq),
  };
}

/**
 * Computes complete calculated ephemeris for a celestial body at a UTC epoch,
 * optionally including topocentric horizon coordinates and rise/transit/set times.
 */
export function computeBodyEphemeris(
  bodyId: string,
  epoch: Date,
  observer?: ObserverSite,
): Ephemeris {
  const date = assertSupportedEpoch(epoch);
  const id = bodyId.toLowerCase();
  const astroBody = toAstronomyBody(id);

  const helioEq = computeHeliocentricStateEqj(id, date).positionAu;
  const helioEcl = equatorialToEclipticJ2000(helioEq);

  const geoVec =
    id === 'earth' ? { x: 0, y: 0, z: 0 } : Astronomy.GeoVector(astroBody, date, false);
  const geoGeomAu: Vector3 = { x: geoVec.x, y: geoVec.y, z: geoVec.z };

  const earthToTargetDistanceAu = vectorLength(geoGeomAu);
  const earthToTargetDistanceKm = earthToTargetDistanceAu * AU_KM;
  const heliocentricDistanceAu = vectorLength(helioEq);
  const oneWayLightTimeSec = lightTimeSecondsFromKm(earthToTargetDistanceKm);
  const twoWayLightTimeSec = oneWayLightTimeSec * 2;

  const refObs = new Astronomy.Observer(
    observer?.latitudeDeg ?? 0,
    observer?.longitudeDeg ?? 0,
    observer?.elevationM ?? 0,
  );

  let raHours = 0;
  let decDeg = 0;
  let apparentDistAu = earthToTargetDistanceAu;

  if (id !== 'earth') {
    const eqApp = Astronomy.Equator(astroBody, date, refObs, false, true);
    raHours = eqApp.ra;
    decDeg = eqApp.dec;
    apparentDistAu = eqApp.dist;
  }

  let phaseAngleDeg: number | null = null;
  let illuminatedFraction: number | null = null;
  let elongationDeg: number | null = null;
  let visualMagnitude: number | null = null;

  if (id !== 'earth') {
    const illum = Astronomy.Illumination(astroBody, date);
    phaseAngleDeg = id === 'sun' ? null : illum.phase_angle;
    illuminatedFraction = id === 'sun' ? null : illum.phase_fraction;
    visualMagnitude = illum.mag;
    if (id !== 'sun') {
      const elong = Astronomy.Elongation(astroBody, date);
      elongationDeg = elong.elongation;
    }
  }

  let observerHorizon: Ephemeris['observerHorizon'] = null;
  if (observer && id !== 'earth') {
    const eqOfDate = Astronomy.Equator(astroBody, date, refObs, true, true);
    const hor = Astronomy.Horizon(date, refObs, eqOfDate.ra, eqOfDate.dec, 'normal');
    const rise = Astronomy.SearchRiseSet(astroBody, refObs, +1, date, 2, 0);
    const set = Astronomy.SearchRiseSet(astroBody, refObs, -1, date, 2, 0);
    const transit = Astronomy.SearchHourAngle(astroBody, refObs, 0, date, +1);
    observerHorizon = {
      latitudeDeg: observer.latitudeDeg,
      longitudeDeg: observer.longitudeDeg,
      altitudeDeg: hor.altitude,
      azimuthDeg: hor.azimuth,
      isAboveHorizon: hor.altitude > 0,
      nextRiseUtc: rise ? rise.date.toISOString() : null,
      nextTransitUtc: transit?.time ? transit.time.date.toISOString() : null,
      nextSetUtc: set ? set.date.toISOString() : null,
    };
  }

  return {
    bodyId: id,
    epochUtc: date.toISOString(),
    julianDate: dateToJulianDate(date),
    referenceFrame: 'J2000 Equatorial (ICRF) / ECLIPJ2000',
    timeSystem: 'UTC (Astronomy Engine internal TT via Espenak-Meeus DeltaT)',
    heliocentricEquatorialAu: helioEq,
    heliocentricEclipticAu: helioEcl,
    geocentricGeometricAu: geoGeomAu,
    geocentricApparentEquatorial: {
      raHours,
      decDeg,
      distanceAu: apparentDistAu,
    },
    earthToTargetDistanceAu,
    earthToTargetDistanceKm,
    heliocentricDistanceAu,
    oneWayLightTimeSec,
    twoWayLightTimeSec,
    phaseAngleDeg,
    illuminatedFraction,
    elongationDeg,
    visualMagnitude,
    observerHorizon,
    classification: 'calculated',
    modelName: ASTRONOMY_MODEL_NAME,
    limitations: [
      'Analytical/semi-analytical VSOP87 + DE405 fit (~arcsecond-to-arcminute accuracy); NOT certified for operational spacecraft navigation.',
      'Light-time values assume vacuum straight-line propagation (neglecting Shapiro gravitational delay and solar corona dispersion).',
      'Earth-centred Earth-Moon barycentre vs centre offsets apply to outer-planet barycentric comparisons.',
    ],
  };
}

/**
 * Computes IAU WGCCRE linear-secular spin angle and pole orientation at the given epoch.
 */
export function computeBodyOrientation(bodyId: string, epoch: Date): BodyOrientationState {
  const date = assertSupportedEpoch(epoch);
  const body = requireCelestialBody(bodyId);
  const d = daysSinceJ2000(date);
  const wDeg = normalizeDeg360(
    body.rotation.primeMeridianW0Deg + body.rotation.rotationRateDegPerDay * d,
  );

  return {
    bodyId: body.id,
    epochUtc: date.toISOString(),
    poleRaDeg: body.rotation.poleRaDeg,
    poleDecDeg: body.rotation.poleDecDeg,
    primeMeridianAngleDeg: wDeg,
    obliquityDeg:
      body.rotation.obliquityToOrbitDeg.status === 'available'
        ? body.rotation.obliquityToOrbitDeg.value
        : null,
    modelName: body.rotation.orientationModel,
    isApproximation: body.rotation.orientationIsApproximation,
  };
}

/**
 * Searches upcoming solar-system viewing geometry events (oppositions, elongations, lunar phases).
 */
export function computeUpcomingAstronomicalEvents(
  bodyId: string,
  startEpoch: Date,
  maxEvents = 3,
): AstronomicalEvent[] {
  const date = assertSupportedEpoch(startEpoch);
  const id = bodyId.toLowerCase();
  const events: AstronomicalEvent[] = [];

  if (id === 'sun' || id === 'earth') {
    return events;
  }

  if (id === 'moon') {
    const nextNew = Astronomy.SearchMoonPhase(0, date, 35);
    const nextFull = Astronomy.SearchMoonPhase(180, date, 35);
    if (nextNew) {
      events.push({
        bodyId: id,
        eventType: 'new_moon',
        epochUtc: nextNew.date.toISOString(),
        details:
          'New Moon (low lunar glare; optimal for deep-space or polar illumination geometry shifts).',
      });
    }
    if (nextFull) {
      events.push({
        bodyId: id,
        eventType: 'full_moon',
        epochUtc: nextFull.date.toISOString(),
        details:
          'Full Moon (zero phase-angle opposition surge for lunar nearside spectrophotometry).',
      });
    }
    return events.sort((a, b) => a.epochUtc.localeCompare(b.epochUtc)).slice(0, maxEvents);
  }

  const astroBody = toAstronomyBody(id);

  if (id === 'mercury' || id === 'venus') {
    const elong = Astronomy.SearchMaxElongation(astroBody, date);
    events.push({
      bodyId: id,
      eventType: 'greatest_elongation',
      epochUtc: elong.time.date.toISOString(),
      details: `Greatest ${elong.visibility} elongation (${elong.elongation.toFixed(1)} deg from Sun).`,
    });
    const infConj = Astronomy.SearchRelativeLongitude(astroBody, 0, date);
    events.push({
      bodyId: id,
      eventType: 'conjunction',
      epochUtc: infConj.date.toISOString(),
      details:
        'Inferior conjunction (minimum Earth distance; high solar glare prevents optical observation).',
    });
  } else {
    const opp = Astronomy.SearchRelativeLongitude(astroBody, 0, date);
    events.push({
      bodyId: id,
      eventType: 'opposition',
      epochUtc: opp.date.toISOString(),
      details: 'Solar opposition (minimum Earth distance and full-night target visibility).',
    });
    const conj = Astronomy.SearchRelativeLongitude(astroBody, 180, date);
    events.push({
      bodyId: id,
      eventType: 'conjunction',
      epochUtc: conj.date.toISOString(),
      details: 'Solar conjunction (target behind Sun from Earth; radio/optical blackout window).',
    });
  }

  return events.sort((a, b) => a.epochUtc.localeCompare(b.epochUtc)).slice(0, maxEvents);
}

/**
 * Samples real heliocentric orbital path points across one orbital period for 3D/2D rendering.
 */
export function sampleOrbitalPathEclipticAu(
  bodyId: string,
  centerEpoch: Date,
  segments = 160,
): Vector3[] {
  const id = bodyId.toLowerCase();
  if (id === 'sun') return [];

  const minMs = Date.parse(ASTRONOMY_VALIDITY_START_UTC) + 86_400_000;
  const maxMs = Date.parse(ASTRONOMY_VALIDITY_STOP_UTC) - 86_400_000;

  if (id === 'moon') {
    const periodMs = 27.3217 * 86_400_000;
    const startMs = Math.max(
      minMs,
      Math.min(maxMs - periodMs, centerEpoch.getTime() - periodMs * 0.5),
    );
    const pts: Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = new Date(startMs + (i / segments) * periodMs);
      pts.push(computeGeocentricMoonAu(t).eclipticAu);
    }
    return pts;
  }

  const astroBody = toAstronomyBody(id);
  const periodMs = Astronomy.PlanetOrbitalPeriod(astroBody) * 86_400_000;
  // Center one full orbital period around centerEpoch, clamped within [1700, 2200] (500y > 248y Pluto period)
  const startMs = Math.max(
    minMs,
    Math.min(maxMs - periodMs, centerEpoch.getTime() - periodMs * 0.5),
  );
  const pts: Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = new Date(startMs + (i / segments) * periodMs);
    const eq = computeHeliocentricStateEqj(id, t).positionAu;
    pts.push(equatorialToEclipticJ2000(eq));
  }
  return pts;
}
