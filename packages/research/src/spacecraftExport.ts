import rawComponents from '../../../scientific-data/spacecraft-components.json' with { type: 'json' };
import {
  CATALOG_VERSION,
  ENGINE_VERSION,
  type MissionScenario,
  ReproducibleSimulationManifestSchema,
  type ReproducibleSimulationManifest,
  type SimulationState,
} from '@terrabeyond/domain';
import { deterministicHashString, escapeCsvCell } from './export.js';

const MAX_IMPORT_BYTES = 512 * 1024;
const MAX_JSON_DEPTH = 12;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const DEFAULT_ALLOWED_COMPONENT_IDS = new Set(
  (rawComponents as ReadonlyArray<{ id: string }>).map((c) => c.id),
);

function computeManifestContentDigest(
  scenario: MissionScenario,
  simulation: SimulationState,
  datasetIds: string[],
): string {
  return deterministicHashString({
    engineVersion: ENGINE_VERSION,
    catalogVersion: CATALOG_VERSION,
    scenario,
    lifecycle: simulation.lifecycle,
    phases: simulation.phases,
    constraints: simulation.constraints,
    events: simulation.events,
    massBudget: simulation.massBudget,
    minPowerBudget: simulation.minPowerBudget,
    thermalBudget: simulation.thermalBudget,
    consumablesBudget: simulation.consumablesBudget,
    samples: simulation.samples,
    datasetIds: [...datasetIds].sort(),
  });
}

/** Build a reproducible V3 mission simulation manifest with deterministic content hashing. */
export function buildSimulationManifest(
  scenario: MissionScenario,
  simulation: SimulationState,
  datasetIds: string[],
  generatedAtUtc = simulation.completedAtUtc ?? new Date().toISOString(),
): ReproducibleSimulationManifest {
  const uniqueDatasetIds = Array.from(new Set(datasetIds));
  const deterministicContentHash = computeManifestContentDigest(
    scenario,
    simulation,
    uniqueDatasetIds,
  );

  return ReproducibleSimulationManifestSchema.parse({
    manifestType: 'terrabeyond-mission-simulation-v3',
    schemaVersion: '3.0.0',
    engineVersion: simulation.engineVersion,
    catalogVersion: simulation.catalogVersion,
    generatedAtUtc,
    deterministicContentHash,
    referenceFrames: ['ICRF / J2000 Ecliptic (ECLIPJ2000)', 'Body-Fixed Surface Reference'],
    timeSystem: 'UTC',
    units: 'SI (kg, m, km, s, W, Wh, K, Sv)',
    solverSettings: {
      lambertToleranceAu: 1e-4,
      maxSteps: Math.max(1, simulation.samples.length - 1),
      deterministicSeed: simulation.deterministicSeed,
    },
    scenarioSnapshot: scenario,
    simulationResultSnapshot: simulation,
    modelCredibilityIds: simulation.modelCredibilityIds,
    datasetIds: uniqueDatasetIds,
    assumptions: [
      'Patched-conic universal-variable Lambert and circular coplanar Hohmann orbit mechanics.',
      'Inverse-square solar irradiance scaling (1361 / r_AU^2) with exponential annual cell degradation.',
      'Grey-body Stefan-Boltzmann radiative rejection with unaccredited conceptual component parameters.',
    ],
    limitations: [
      'TerraBeyond is unaccredited open-source conceptual research software — NOT flight design certification.',
      'Excludes gravitational third-body perturbations, aero-entry heating, finite-burn losses, and acute SPE radiation spectra.',
    ],
  });
}

/** Serialize a reproducible mission simulation manifest to formatted JSON. */
export function exportSimulationManifestJson(manifest: ReproducibleSimulationManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Export deterministic simulation telemetry samples to formula-injection-safe CSV. */
export function exportSimulationSamplesCsv(simulation: SimulationState): string {
  const header = [
    'stepIndex',
    'elapsedDays',
    'epochUtc',
    'phaseId',
    'posX_AU',
    'posY_AU',
    'posZ_AU',
    'velocity_km_s',
    'heliocentricDistance_AU',
    'earthDistance_km',
    'oneWayLightTime_s',
    'powerGenerated_W',
    'powerDemand_W',
    'batterySoc_Wh',
    'remainingConsumables_kg',
    'remainingSpacecraftMass_kg',
    'cumulativeGcr_Sv',
  ];

  const rows = simulation.samples.map((s) =>
    [
      s.stepIndex,
      s.elapsedDays.toFixed(4),
      s.epochUtc,
      s.phaseId,
      s.positionEclipticAu.x.toFixed(6),
      s.positionEclipticAu.y.toFixed(6),
      s.positionEclipticAu.z.toFixed(6),
      s.velocityKmS.toFixed(4),
      s.heliocentricDistanceAu.toFixed(6),
      s.earthDistanceKm.toFixed(2),
      s.oneWayLightTimeSec.toFixed(3),
      s.powerGeneratedW.toFixed(2),
      s.powerDemandW.toFixed(2),
      s.batterySocWh.toFixed(2),
      s.remainingConsumablesKg.toFixed(3),
      s.remainingSpacecraftMassKg.toFixed(3),
      s.cumulativeGcrSv !== null ? s.cumulativeGcrSv.toFixed(4) : 'null',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return `${header.join(',')}\n${rows.join('\n')}\n`;
}

/** Generate a human-readable Markdown engineering report from a manifest. */
export function exportSimulationReportMarkdown(manifest: ReproducibleSimulationManifest): string {
  const { scenarioSnapshot: s, simulationResultSnapshot: sim } = manifest;
  const constraintLines = sim.constraints
    .map((c) => `- **${c.label}** [\`${c.state}\`]: ${c.marginDescription}`)
    .join('\n');

  return [
    `# TerraBeyond Mission Engineering Report — ${s.name}`,
    '',
    `- **Engine / Catalog Version:** \`${manifest.engineVersion}\` / \`${manifest.catalogVersion}\``,
    `- **Deterministic Content Hash:** \`${manifest.deterministicContentHash}\``,
    `- **Mission Route:** ${s.departureBodyId} -> ${s.destinationBodyId} (${s.missionClass}, crew ${s.crewSize})`,
    `- **Total Duration:** ${sim.consumablesBudget.totalMissionDays.toFixed(1)} days`,
    `- **Dry / Wet Mass:** ${sim.massBudget.dryMassTotalKg.toFixed(0)} kg / ${sim.massBudget.wetMassTotalKg !== null ? `${sim.massBudget.wetMassTotalKg.toFixed(0)} kg` : 'incomplete/unsupported'}`,
    '',
    '## Engineering Constraints',
    constraintLines,
    '',
    '## Disclosures & Limitations',
    ...manifest.limitations.map((l) => `- ${l}`),
    '',
  ].join('\n');
}

function inspectJsonDepthAndKeys(node: unknown, depth: number): string | null {
  if (depth > MAX_JSON_DEPTH) {
    return `Manifest JSON nesting depth exceeds maximum allowed limit (${MAX_JSON_DEPTH}).`;
  }
  if (node === null || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const err = inspectJsonDepthAndKeys(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  for (const key of Object.keys(node as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return `Forbidden prototype pollution key "${key}" rejected.`;
    }
    const err = inspectJsonDepthAndKeys((node as Record<string, unknown>)[key], depth + 1);
    if (err) return err;
  }
  return null;
}

export type ImportedManifestResult =
  | { ok: true; manifest: ReproducibleSimulationManifest; hashVerified: boolean }
  | { ok: false; errors: string[] };

/**
 * Strictly validate an untrusted imported simulation manifest JSON string:
 * enforces `<= 512 KB`, JSON depth `<= 12`, prototype-pollution key rejection,
 * full Zod schema parsing, component catalog membership, and content hash check.
 */
export function validateImportedSimulationManifest(
  rawJson: string,
  options: { allowedComponentIds?: ReadonlySet<string> } = {},
): ImportedManifestResult {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      errors: [`Imported JSON (${byteLength} bytes) exceeds 512 KB limit.`],
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`],
    };
  }

  const safetyError = inspectJsonDepthAndKeys(parsedRaw, 1);
  if (safetyError) {
    return { ok: false, errors: [safetyError] };
  }

  const schemaResult = ReproducibleSimulationManifestSchema.safeParse(parsedRaw);
  if (!schemaResult.success) {
    return {
      ok: false,
      errors: schemaResult.error.issues.map(
        (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
      ),
    };
  }

  const manifest = schemaResult.data;
  const allowedIds = options.allowedComponentIds ?? DEFAULT_ALLOWED_COMPONENT_IDS;
  const unknownComponents = manifest.scenarioSnapshot.spacecraft.modules
    .filter((m) => !allowedIds.has(m.componentId))
    .map((m) => m.componentId);

  if (unknownComponents.length > 0) {
    return {
      ok: false,
      errors: [
        `Imported manifest references unknown catalog component ID(s): ${unknownComponents.join(', ')}.`,
      ],
    };
  }

  const expectedHash = computeManifestContentDigest(
    manifest.scenarioSnapshot,
    manifest.simulationResultSnapshot,
    manifest.datasetIds,
  );

  return {
    ok: true,
    manifest,
    hashVerified: expectedHash === manifest.deterministicContentHash,
  };
}
