import {
  AU_KM,
  AU_M,
  J2000_JD,
  SECONDS_PER_DAY,
  SPEED_OF_LIGHT_KM_S,
  UNIX_EPOCH_JD,
} from './constants.js';

export function auToKm(au: number): number {
  return au * AU_KM;
}

export function kmToAu(km: number): number {
  return km / AU_KM;
}

export function auToMetres(au: number): number {
  return au * AU_M;
}

export function metresToKm(metres: number): number {
  return metres / 1000;
}

export function kmToMetres(km: number): number {
  return km * 1000;
}

export function kelvinToCelsius(kelvin: number): number {
  return kelvin - 273.15;
}

export function celsiusToKelvin(celsius: number): number {
  return celsius + 273.15;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function arcsecToDeg(arcsec: number): number {
  return arcsec / 3600;
}

export function degToArcmin(deg: number): number {
  return deg * 60;
}

export function pascalToBar(pa: number): number {
  return pa / 100_000;
}

export function barToPascal(bar: number): number {
  return bar * 100_000;
}

/** One-way vacuum light-time in seconds from distance in kilometres. */
export function lightTimeSecondsFromKm(distanceKm: number): number {
  return Math.abs(distanceKm) / SPEED_OF_LIGHT_KM_S;
}

/** Converts a UTC Date or epoch ms to Julian Date (UTC-aligned scale). */
export function dateToJulianDate(date: Date | number): number {
  const ms = typeof date === 'number' ? date : date.getTime();
  return UNIX_EPOCH_JD + ms / (SECONDS_PER_DAY * 1000);
}

/** Days elapsed since J2000.0 (2000-01-01T12:00:00Z). */
export function daysSinceJ2000(date: Date | number): number {
  return dateToJulianDate(date) - J2000_JD;
}

/** Normalises an angle in degrees to [0, 360). */
export function normalizeDeg360(deg: number): number {
  const mod = deg % 360;
  const res = mod < 0 ? mod + 360 : mod;
  return res >= 360 || Object.is(res, -0) ? 0 : res;
}

/** Formats duration in seconds into readable h/m/s or days. */
export function formatLightTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return 'unavailable';
  }
  if (seconds < 60) {
    return `${seconds.toFixed(2)} s`;
  }
  const mins = Math.floor(seconds / 60);
  const remSec = seconds - mins * 60;
  if (mins < 60) {
    return `${mins}m ${remSec.toFixed(1)}s`;
  }
  const hours = Math.floor(mins / 60);
  const remMin = mins - hours * 60;
  return `${hours}h ${remMin}m ${remSec.toFixed(0)}s`;
}
