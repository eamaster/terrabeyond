import rawBodies from '../../../scientific-data/celestial-bodies.json' with { type: 'json' };
import { CelestialBodySchema, type CelestialBody } from './schemas.js';

const parsedBodies = CelestialBodySchema.array().parse(rawBodies);

const bodyMap = new Map<string, CelestialBody>(parsedBodies.map((body) => [body.id, body]));

export const ALL_CELESTIAL_BODIES: readonly CelestialBody[] = parsedBodies;

export const EIGHT_PLANET_IDS = [
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
] as const;

export const PRIMARY_SOLAR_SYSTEM_IDS = [
  'sun',
  'mercury',
  'venus',
  'earth',
  'moon',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
] as const;

export type CelestialBodyId = (typeof PRIMARY_SOLAR_SYSTEM_IDS)[number] | (string & {});

export function getCelestialBody(id: string): CelestialBody | undefined {
  return bodyMap.get(id.toLowerCase());
}

export function requireCelestialBody(id: string): CelestialBody {
  const found = getCelestialBody(id);
  if (!found) {
    throw new Error(`Unknown celestial body identifier: "${id}"`);
  }
  return found;
}

export function listCelestialBodies(filter?: {
  classification?: CelestialBody['classification'];
  supportsLanding?: boolean;
}): CelestialBody[] {
  return parsedBodies.filter((body) => {
    if (filter?.classification && body.classification !== filter.classification) {
      return false;
    }
    if (
      filter?.supportsLanding !== undefined &&
      body.capabilities.supportsLandingAnalysis !== filter.supportsLanding
    ) {
      return false;
    }
    return true;
  });
}

export function searchCelestialBodies(query: string): CelestialBody[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...parsedBodies];
  return parsedBodies.filter(
    (b) =>
      b.id.includes(q) ||
      b.name.toLowerCase().includes(q) ||
      b.summary.toLowerCase().includes(q) ||
      b.supportedDisciplines.some((d) => d.toLowerCase().includes(q)),
  );
}
