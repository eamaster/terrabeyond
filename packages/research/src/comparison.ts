import {
  requireCelestialBody,
  type CelestialBody,
  type QuantifiedValue,
} from '@terrabeyond/domain';

export type ComparisonMetricId =
  | 'meanRadiusKm'
  | 'surfaceGravityMS2'
  | 'escapeVelocityKmS'
  | 'surfacePressureBar'
  | 'surfaceTemperatureK'
  | 'solarIrradianceWM2'
  | 'semiMajorAxisAu'
  | 'siderealOrbitPeriodDays'
  | 'magneticDipoleMomentTM3';

export interface ComparisonMetricDefinition {
  id: ComparisonMetricId;
  label: string;
  unit: string;
  definitionCaveat: string;
}

export const COMPARISON_METRICS: readonly ComparisonMetricDefinition[] = [
  {
    id: 'meanRadiusKm',
    label: 'Mean Radius',
    unit: 'km',
    definitionCaveat:
      'Solid surface mean radius for terrestrial/rocky bodies; 1-bar atmospheric pressure level for gas/ice giants.',
  },
  {
    id: 'surfaceGravityMS2',
    label: 'Reference Gravity',
    unit: 'm/s^2',
    definitionCaveat:
      'Surface gravity for solid bodies; 1-bar equatorial reference gravity for gas/ice giants.',
  },
  {
    id: 'escapeVelocityKmS',
    label: 'Escape Velocity',
    unit: 'km/s',
    definitionCaveat: 'At solid surface or 1-bar atmospheric reference level.',
  },
  {
    id: 'surfacePressureBar',
    label: 'Surface Pressure',
    unit: 'bar',
    definitionCaveat:
      'Solid-surface pressure only; gas/ice giants are marked Not Applicable (no solid surface).',
  },
  {
    id: 'surfaceTemperatureK',
    label: 'Reference Temperature',
    unit: 'K',
    definitionCaveat:
      'Mean surface temperature for solid bodies; 1-bar level for gas/ice giants; photosphere for Sun.',
  },
  {
    id: 'solarIrradianceWM2',
    label: 'Mean Solar Irradiance (TOA)',
    unit: 'W/m^2',
    definitionCaveat: 'Top-of-atmosphere mean solar flux at semi-major axis.',
  },
  {
    id: 'semiMajorAxisAu',
    label: 'Semi-Major Axis',
    unit: 'AU',
    definitionCaveat: 'Heliocentric mean orbital radius (Moon reported in geocentric AU).',
  },
  {
    id: 'siderealOrbitPeriodDays',
    label: 'Sidereal Orbital Period',
    unit: 'days',
    definitionCaveat: 'Heliocentric orbital period (geocentric for Moon).',
  },
  {
    id: 'magneticDipoleMomentTM3',
    label: 'Magnetic Dipole Moment',
    unit: 'T*m^3',
    definitionCaveat:
      'Intrinsic global dipole only; bodies without an intrinsic dipole are explicitly marked Unavailable.',
  },
];

export interface ComparisonCell {
  bodyId: string;
  bodyName: string;
  quantified: QuantifiedValue;
  comparableDirectly: boolean;
  caveat: string | null;
}

export interface ComparisonRow {
  metric: ComparisonMetricDefinition;
  cells: ComparisonCell[];
}

function extractMetricValue(body: CelestialBody, metricId: ComparisonMetricId): QuantifiedValue {
  switch (metricId) {
    case 'semiMajorAxisAu':
    case 'siderealOrbitPeriodDays':
      return body.orbital[metricId];
    default:
      return body.physical[metricId];
  }
}

export function compareCelestialBodies(
  bodyIds: readonly string[],
  metricIds: readonly ComparisonMetricId[] = COMPARISON_METRICS.map((m) => m.id),
): ComparisonRow[] {
  const bodies = bodyIds.map((id) => requireCelestialBody(id));
  const hasSolid = bodies.some((b) => b.capabilities.hasSolidSurface);
  const hasNonSolid = bodies.some((b) => !b.capabilities.hasSolidSurface);

  return metricIds.map((metricId) => {
    const metric = COMPARISON_METRICS.find((m) => m.id === metricId)!;
    const cells: ComparisonCell[] = bodies.map((body) => {
      const quantified = extractMetricValue(body, metricId);
      const isReferenceLevelMismatch =
        hasSolid &&
        hasNonSolid &&
        (metricId === 'surfaceGravityMS2' ||
          metricId === 'surfaceTemperatureK' ||
          metricId === 'meanRadiusKm') &&
        !body.capabilities.hasSolidSurface;

      return {
        bodyId: body.id,
        bodyName: body.name,
        quantified,
        comparableDirectly: quantified.status === 'available' && !isReferenceLevelMismatch,
        caveat: isReferenceLevelMismatch
          ? '1-bar atmospheric reference level (no solid surface)'
          : quantified.status === 'available' && quantified.condition
            ? quantified.condition
            : null,
      };
    });
    return { metric, cells };
  });
}
