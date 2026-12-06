import { AU_KM, type Vector3, requireCelestialBody } from '@terrabeyond/domain';
import {
  computeBodyEphemeris,
  computeBodyOrientation,
  computeGeocentricMoonAu,
  sampleOrbitalPathEclipticAu,
} from '@terrabeyond/astronomy';

export type ScaleMode = 'overview' | 'relative_size' | 'physical_distance';

export interface RenderTransformMeta {
  scaleMode: ScaleMode;
  isVisuallyExaggerated: boolean;
  scaleDisclosure: string;
  unitsPerAu: number;
}

export interface RenderBodyPosition {
  bodyId: string;
  renderPosition: Vector3;
  visualRadius: number;
  scientificHeliocentricEclipticAu: Vector3;
  spinAngleRad: number;
  obliquityRad: number;
}

/**
 * Right-handed J2000 Ecliptic -> Three.js World mapping (+Y = North Ecliptic Pole, det = +1).
 */
export function eclipticAuToThreeCoords(v: Vector3): Vector3 {
  return {
    x: v.x,
    y: v.z,
    z: -v.y,
  };
}

/**
 * Monotonic radial distance compression for Overview mode preserving exact heliocentric direction.
 */
export function overviewRadiusFromAu(au: number): number {
  if (au <= 0) return 0;
  return 8.5 * Math.log(1 + au * 3.1);
}

/**
 * Computes visual body sphere radius for each scale mode.
 */
export function computeVisualRadius(bodyId: string, scaleMode: ScaleMode): number {
  const body = requireCelestialBody(bodyId);
  const rKm =
    body.physical.equatorialRadiusKm.status === 'available'
      ? body.physical.equatorialRadiusKm.value
      : 6378;

  if (scaleMode === 'relative_size') {
    // Preserve exact diameter ratios relative to Earth = 0.65 scene units (Sun capped/noted separately)
    const earthRatio = rKm / 6378.137;
    return bodyId === 'sun' ? Math.min(earthRatio * 0.25, 18) : earthRatio * 0.65;
  }

  if (scaleMode === 'physical_distance') {
    // True 1 AU = 40 scene units -> 1 km = 40 / AU_KM; clamp minimum clickable radius with honest disclosure
    return Math.max((rKm / AU_KM) * 40, bodyId === 'sun' ? 0.55 : 0.14);
  }

  // Overview mode: legible hierarchical sizing
  if (bodyId === 'sun') return 1.85;
  if (bodyId === 'moon') return 0.15;
  if (bodyId === 'jupiter' || bodyId === 'saturn') return 0.78;
  if (bodyId === 'uranus' || bodyId === 'neptune') return 0.52;
  if (bodyId === 'pluto') return 0.19;
  if (bodyId === 'mercury') return 0.24;
  return 0.36;
}

export function getScaleModeMetadata(scaleMode: ScaleMode): RenderTransformMeta {
  switch (scaleMode) {
    case 'overview':
      return {
        scaleMode,
        isVisuallyExaggerated: true,
        scaleDisclosure:
          'Overview Scale: planetary radii and logarithmic radial spacing are exaggerated for legibility; scientific metrics use exact unscaled ephemerides.',
        unitsPerAu: 8.5,
      };
    case 'relative_size':
      return {
        scaleMode,
        isVisuallyExaggerated: true,
        scaleDisclosure:
          'Relative Size Comparison: planetary diameters preserve true ratios relative to Earth (Sun capped at 25% of true 109x ratio; orbital spacing compressed).',
        unitsPerAu: 6.0,
      };
    case 'physical_distance':
      return {
        scaleMode,
        isVisuallyExaggerated: false,
        scaleDisclosure:
          'Physical Distance Scale (1 AU = 40 scene units, camera-relative floating origin): true interplanetary orbital distances preserved; body spheres enlarged to minimum clickable size.',
        unitsPerAu: 40,
      };
  }
}

/**
 * Projects heliocentric ecliptic AU vector into scene coordinates for the active scale mode,
 * supporting camera-relative floating-origin subtraction in physical_distance mode.
 */
export function projectEclipticAuToScene(
  eclipticAu: Vector3,
  scaleMode: ScaleMode,
  floatingOriginAu: Vector3 = { x: 0, y: 0, z: 0 },
): Vector3 {
  const threeVec = eclipticAuToThreeCoords(eclipticAu);
  if (scaleMode === 'physical_distance') {
    const originThree = eclipticAuToThreeCoords(floatingOriginAu);
    const scale = 40;
    return {
      x: (threeVec.x - originThree.x) * scale,
      y: (threeVec.y - originThree.y) * scale,
      z: (threeVec.z - originThree.z) * scale,
    };
  }

  const r = Math.hypot(threeVec.x, threeVec.y, threeVec.z);
  if (r === 0) return { x: 0, y: 0, z: 0 };

  if (scaleMode === 'relative_size') {
    // Linear spacing per body index/distance compressed so comparison remains visible
    const compressedR = 16 + 11 * Math.sqrt(r);
    const factor = compressedR / r;
    return { x: threeVec.x * factor, y: threeVec.y * factor, z: threeVec.z * factor };
  }

  const rScene = overviewRadiusFromAu(r);
  const factor = rScene / r;
  return { x: threeVec.x * factor, y: threeVec.y * factor, z: threeVec.z * factor };
}

/**
 * Computes complete render positions & axial orientations for all primary bodies at epoch.
 */
export function computeRenderSceneState(
  bodyIds: readonly string[],
  epoch: Date,
  scaleMode: ScaleMode,
  floatingOriginAu: Vector3 = { x: 0, y: 0, z: 0 },
): RenderBodyPosition[] {
  const earthEph = computeBodyEphemeris('earth', epoch);
  const earthScene = projectEclipticAuToScene(
    earthEph.heliocentricEclipticAu,
    scaleMode,
    floatingOriginAu,
  );

  return bodyIds.map((bodyId) => {
    const eph = computeBodyEphemeris(bodyId, epoch);
    const orient = computeBodyOrientation(bodyId, epoch);
    const visualRadius = computeVisualRadius(bodyId, scaleMode);

    let renderPosition: Vector3;
    if (bodyId === 'moon' && scaleMode !== 'physical_distance') {
      // Preserve true geocentric direction unit vector while avoiding visual overlap with Earth sphere
      const moonGeo = computeGeocentricMoonAu(epoch).eclipticAu;
      const moonThree = eclipticAuToThreeCoords(moonGeo);
      const len = Math.hypot(moonThree.x, moonThree.y, moonThree.z) || 1;
      const clearance = computeVisualRadius('earth', scaleMode) + visualRadius + 0.55;
      renderPosition = {
        x: earthScene.x + (moonThree.x / len) * clearance,
        y: earthScene.y + (moonThree.y / len) * clearance,
        z: earthScene.z + (moonThree.z / len) * clearance,
      };
    } else {
      renderPosition = projectEclipticAuToScene(
        eph.heliocentricEclipticAu,
        scaleMode,
        floatingOriginAu,
      );
    }

    return {
      bodyId,
      renderPosition,
      visualRadius,
      scientificHeliocentricEclipticAu: eph.heliocentricEclipticAu,
      spinAngleRad: (orient.primeMeridianAngleDeg * Math.PI) / 180,
      obliquityRad: ((orient.obliquityDeg ?? 0) * Math.PI) / 180,
    };
  });
}

/**
 * Computes Moon's orbital path relative to Earth in Three.js scene offsets (centered at [0,0,0] Earth),
 * so 3D rendering can translate the orbital ring imperatively with Earth at 60 FPS.
 */
export function computeMoonRelativeOrbitPath(
  epoch: Date,
  scaleMode: ScaleMode,
  segments = 128,
): Vector3[] {
  const pts = sampleOrbitalPathEclipticAu('moon', epoch, segments);
  if (scaleMode === 'physical_distance') {
    const scale = 40;
    return pts.map((geo) => {
      const t = eclipticAuToThreeCoords(geo);
      return { x: t.x * scale, y: t.y * scale, z: t.z * scale };
    });
  }
  const clearance =
    computeVisualRadius('earth', scaleMode) + computeVisualRadius('moon', scaleMode) + 0.55;
  return pts.map((geo) => {
    const t = eclipticAuToThreeCoords(geo);
    const len = Math.hypot(t.x, t.y, t.z) || 1;
    return {
      x: (t.x / len) * clearance,
      y: (t.y / len) * clearance,
      z: (t.z / len) * clearance,
    };
  });
}

/**
 * Computes real orbital path vertices in scene coordinates from ephemeris samples.
 */
export function computeRenderOrbitPath(
  bodyId: string,
  epoch: Date,
  scaleMode: ScaleMode,
  floatingOriginAu: Vector3 = { x: 0, y: 0, z: 0 },
  segments = 160,
): Vector3[] {
  if (bodyId === 'sun') return [];
  if (bodyId === 'moon') {
    const earthEph = computeBodyEphemeris('earth', epoch);
    const earthScene = projectEclipticAuToScene(
      earthEph.heliocentricEclipticAu,
      scaleMode,
      floatingOriginAu,
    );
    return computeMoonRelativeOrbitPath(epoch, scaleMode, segments).map((rel) => ({
      x: earthScene.x + rel.x,
      y: earthScene.y + rel.y,
      z: earthScene.z + rel.z,
    }));
  }

  return sampleOrbitalPathEclipticAu(bodyId, epoch, segments).map((pt) =>
    projectEclipticAuToScene(pt, scaleMode, floatingOriginAu),
  );
}

/**
 * Computes radial UVs (u in [0,1] from innerRadius to outerRadius) for Three.js RingGeometry buffers.
 */
export function computeRadialRingUvs(
  positions: ArrayLike<number>,
  innerRadius: number,
  outerRadius: number,
): Float32Array {
  const vertexCount = Math.floor(positions.length / 3);
  const uvs = new Float32Array(vertexCount * 2);
  const span = Math.max(1e-6, outerRadius - innerRadius);
  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    const r = Math.hypot(x, y, z);
    const u = Math.max(0, Math.min(1, (r - innerRadius) / span));
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = 0.5;
  }
  return uvs;
}
