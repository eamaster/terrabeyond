import { describe, expect, it } from 'vitest';
import { PRIMARY_SOLAR_SYSTEM_IDS } from '@terrabeyond/domain';
import {
  LruTextureBudget,
  computeRadialRingUvs,
  computeRenderOrbitPath,
  computeRenderSceneState,
  eclipticAuToThreeCoords,
  getScaleModeMetadata,
  overviewRadiusFromAu,
  projectEclipticAuToScene,
} from '../src/index.js';

describe('@terrabeyond/visualisation coordinates and LRU texture budget', () => {
  const epoch = new Date('2025-01-01T00:00:00Z');

  it('keeps overview radial mapping strictly monotonic', () => {
    expect(overviewRadiusFromAu(0)).toBe(0);
    expect(overviewRadiusFromAu(0.39)).toBeLessThan(overviewRadiusFromAu(1.0));
    expect(overviewRadiusFromAu(1.0)).toBeLessThan(overviewRadiusFromAu(5.2));
    expect(overviewRadiusFromAu(5.2)).toBeLessThan(overviewRadiusFromAu(30.07));
  });

  it('maps ecliptic north pole (+Z_ecl) to Three.js +Y and preserves norm', () => {
    const t = eclipticAuToThreeCoords({ x: 1, y: 2, z: 3 });
    expect(t).toEqual({ x: 1, y: 3, z: -2 });
    expect(Math.hypot(t.x, t.y, t.z)).toBeCloseTo(Math.hypot(1, 2, 3), 12);
  });

  it('prevents floating-point origin drift in physical_distance mode using floating origin', () => {
    const targetAu = { x: 30.000001, y: -0.000002, z: 0.000003 };
    const anchorAu = { x: 30.0, y: 0, z: 0 };
    const rel = projectEclipticAuToScene(targetAu, 'physical_distance', anchorAu);
    expect(Math.hypot(rel.x, rel.y, rel.z)).toBeLessThan(0.001);
  });

  it('computes render state for all 11 primary bodies and non-empty orbit paths', () => {
    const state = computeRenderSceneState(PRIMARY_SOLAR_SYSTEM_IDS, epoch, 'overview');
    expect(state.length).toBe(11);
    const marsPath = computeRenderOrbitPath('mars', epoch, 'overview', undefined, 32);
    expect(marsPath.length).toBe(33);
    expect(getScaleModeMetadata('overview').isVisuallyExaggerated).toBe(true);
    expect(getScaleModeMetadata('physical_distance').isVisuallyExaggerated).toBe(false);
  });

  it('computes radial ring UVs from inner to outer radius', () => {
    const uvs = computeRadialRingUvs([1.24, 0, 0, 2.32, 0, 0], 1.24, 2.32);
    expect(uvs[0]).toBeCloseTo(0, 6);
    expect(uvs[2]).toBeCloseTo(1, 6);
  });

  it('evicts and disposes oldest GPU textures when exceeding budget', () => {
    const disposed: string[] = [];
    const budget = new LruTextureBudget<{ id: string; dispose: () => void }>(2);
    budget.set('a', { id: 'a', dispose: () => disposed.push('a') });
    budget.set('b', { id: 'b', dispose: () => disposed.push('b') });
    budget.get('a'); // touch 'a' so 'b' becomes LRU
    const evicted = budget.set('c', { id: 'c', dispose: () => disposed.push('c') });
    expect(evicted).toEqual(['b']);
    expect(disposed).toEqual(['b']);
    expect(budget.size()).toBe(2);
    budget.disposeAll();
    expect(budget.size()).toBe(0);
  });
});
