import { describe, expect, it } from 'vitest';
import {
  ALL_CELESTIAL_BODIES,
  EIGHT_PLANET_IDS,
  auToKm,
  celsiusToKelvin,
  degToRad,
  formatLightTime,
  getCelestialBody,
  kelvinToCelsius,
  kmToAu,
  lightTimeSecondsFromKm,
  listCelestialBodies,
  normalizeDeg360,
  radToDeg,
  requireCelestialBody,
  searchCelestialBodies,
} from '../src/index.js';

describe('@terrabeyond/domain registry and units', () => {
  it('registers Sun, Moon, Pluto, and all eight planets', () => {
    expect(ALL_CELESTIAL_BODIES.length).toBe(11);
    for (const planetId of EIGHT_PLANET_IDS) {
      const body = getCelestialBody(planetId);
      expect(body).toBeDefined();
      expect(body?.naifId).toBeGreaterThan(0);
    }
    expect(requireCelestialBody('sun').classification).toBe('star');
    expect(requireCelestialBody('moon').parentBodyId).toBe('earth');
    expect(requireCelestialBody('pluto').classification).toBe('dwarf_planet');
  });

  it('enforces capability-driven constraints for gas and ice giants', () => {
    for (const id of ['sun', 'jupiter', 'saturn', 'uranus', 'neptune']) {
      const body = requireCelestialBody(id);
      expect(body.capabilities.hasSolidSurface).toBe(false);
      expect(body.capabilities.supportsLandingAnalysis).toBe(false);
      expect(body.physical.surfacePressureBar.status).toBe('not_applicable');
    }

    for (const id of ['mercury', 'venus', 'earth', 'moon', 'mars', 'pluto']) {
      const body = requireCelestialBody(id);
      expect(body.capabilities.hasSolidSurface).toBe(true);
      expect(body.capabilities.supportsLandingAnalysis).toBe(true);
    }
  });

  it('never substitutes zero for unavailable magnetic dipole fields', () => {
    for (const id of ['venus', 'moon', 'mars', 'pluto']) {
      const body = requireCelestialBody(id);
      expect(body.physical.magneticDipoleMomentTM3.status).toBe('unavailable');
    }
  });

  it('performs lossless unit conversions', () => {
    expect(kmToAu(auToKm(2.5))).toBeCloseTo(2.5, 12);
    expect(kelvinToCelsius(celsiusToKelvin(20))).toBeCloseTo(20, 12);
    expect(radToDeg(degToRad(137.5))).toBeCloseTo(137.5, 12);
    expect(lightTimeSecondsFromKm(299_792.458)).toBeCloseTo(1.0, 9);
    expect(normalizeDeg360(-30)).toBe(330);
    expect(formatLightTime(185.2)).toContain('3m');
  });

  it('filters and searches celestial bodies cleanly', () => {
    expect(listCelestialBodies({ supportsLanding: true }).length).toBe(6);
    expect(searchCelestialBodies('ice giant').map((b) => b.id)).toEqual(['uranus', 'neptune']);
    expect(() => requireCelestialBody('vulcan')).toThrow();
  });
});
