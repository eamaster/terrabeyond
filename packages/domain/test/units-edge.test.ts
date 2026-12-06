import { describe, expect, it } from 'vitest';
import {
  auToMetres,
  barToPascal,
  dateToJulianDate,
  daysSinceJ2000,
  degToArcmin,
  arcsecToDeg,
  formatLightTime,
  kmToMetres,
  metresToKm,
  pascalToBar,
} from '../src/units.js';
import { searchCelestialBodies, listCelestialBodies } from '../src/registry.js';

describe('Domain unit & registry edge branches', () => {
  it('covers all metric, pressure, angular, and epoch helpers', () => {
    expect(auToMetres(1)).toBe(149_597_870_700);
    expect(metresToKm(5000)).toBe(5);
    expect(kmToMetres(5)).toBe(5000);
    expect(arcsecToDeg(3600)).toBe(1);
    expect(degToArcmin(1)).toBe(60);
    expect(barToPascal(pascalToBar(101325))).toBeCloseTo(101325, 6);
    expect(dateToJulianDate(Date.UTC(2000, 0, 1, 12, 0, 0))).toBe(2451545.0);
    expect(daysSinceJ2000(new Date('2000-01-01T12:00:00Z'))).toBe(0);

    expect(formatLightTime(-1)).toBe('unavailable');
    expect(formatLightTime(12.34)).toBe('12.34 s');
    expect(formatLightTime(5000)).toContain('1h 23m');
  });

  it('covers empty search and classification filtering', () => {
    expect(searchCelestialBodies('').length).toBe(11);
    expect(listCelestialBodies({ classification: 'ice_giant' }).map((b) => b.id)).toEqual([
      'uranus',
      'neptune',
    ]);
    expect(listCelestialBodies({ supportsLanding: false }).length).toBe(5);
  });
});
