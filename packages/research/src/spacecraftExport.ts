import rawComponents from '../../../scientific-data/spacecraft-components.json' with { type: 'json' };
import {
  CATALOG_VERSION,
  ComponentDefinitionSchema,
  ENGINE_VERSION,
  type MissionScenario,
  ReproducibleSimulationManifestSchema,
  type ReproducibleSimulationManifest,
  SPACECRAFT_SOLVER_CONFIG,
  type SimulationRunEnvelope,
  type SimulationState,
  sha256Canonical,
} from '@terrabeyond/domain';
import { escapeCsvCell } from './export.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PARSED_COMPONENTS = ComponentDefinitionSchema.array().parse(rawComponents);
const COMPONENT_MAP = new Map(PARSED_COMPONENTS.map((c) => [c.id, c]));

const INTEGRITY_NOTICE =
  'SHA-256 content digest verifies manifest JSON integrity against accidental corruption or post-export editing; it does NOT establish signer identity, peer review, or scientific flight certification.';

function computeManifestContentDigest(
  scenario: MissionScenario,
  simulation: SimulationState,
  datasetIds: string[],
): string {
  return sha256Canonical({
    manifestType: 'terrabeyond-mission-simulation-v3',
    engineVersion: simulation.engineVersion,
    catalogVersion: simulation.catalogVersion,
    scenario,
    simulation,
    datasetIds: [...datasetIds].sort(),
  });
}

/**
 * Create an immutable `SimulationRunEnvelope` binding a completed simulation strictly to its
 * exact validated scenario snapshot and SHA-256 scenario digest.
 */
export function buildSimulationRunEnvelope(
  scenario: MissionScenario,
  simulation: SimulationState,
  datasetIds: string[],
  impactAssessment: SimulationRunEnvelope['impactAssessment'] = null,
): SimulationRunEnvelope {
  const immutableScenarioSnapshot = structuredClone(scenario);
  const scenarioDigest = sha256Canonical(immutableScenarioSnapshot);
  return {
    runId: simulation.runId,
    scenarioId: immutableScenarioSnapshot.id,
    scenarioRevision: immutableScenarioSnapshot.scenarioRevision,
    scenarioDigest,
    immutableScenarioSnapshot,
    engineVersion: simulation.engineVersion,
    catalogVersion: simulation.catalogVersion,
    modelCredibilityIds: simulation.modelCredibilityIds,
    datasetIds: Array.from(new Set(datasetIds)),
    solverSettings: simulation.solverSettings,
    simulation,
    impactAssessment,
    createdAtUtc: simulation.completedAtUtc ?? new Date().toISOString(),
  };
}

/**
 * Build a reproducible V3 mission simulation manifest using canonical SHA-256 content hashing.
 * Rejects incomplete, cancelled, or failed simulations from being exported as completed results.
 */
export function buildSimulationManifest(
  scenario: MissionScenario,
  simulation: SimulationState,
  datasetIds: string[],
  generatedAtUtc = simulation.completedAtUtc ?? new Date().toISOString(),
): ReproducibleSimulationManifest {
  if (simulation.lifecycle !== 'completed') {
    throw new Error(
      `Cannot build reproducible manifest for non-completed simulation (lifecycle="${simulation.lifecycle}").`,
    );
  }

  const uniqueDatasetIds = Array.from(new Set(datasetIds));
  const deterministicContentHash = computeManifestContentDigest(
    scenario,
    simulation,
    uniqueDatasetIds,
  );

  return ReproducibleSimulationManifestSchema.parse({
    manifestType: 'terrabeyond-mission-simulation-v3',
    schemaVersion: SPACECRAFT_SOLVER_CONFIG.schemaVersion,
    engineVersion: simulation.engineVersion,
    catalogVersion: simulation.catalogVersion,
    generatedAtUtc,
    digestAlgorithm: 'SHA-256',
    deterministicContentHash,
    integrityNotice: INTEGRITY_NOTICE,
    referenceFrames: ['ICRF / J2000 Ecliptic (ECLIPJ2000)', 'Body-Fixed Surface Reference'],
    timeSystem: 'UTC',
    units: 'SI (kg, m, km, s, W, Wh, K, Sv)',
    solverSettings: simulation.solverSettings,
    scenarioSnapshot: scenario,
    simulationResultSnapshot: simulation,
    modelCredibilityIds: simulation.modelCredibilityIds,
    datasetIds: uniqueDatasetIds,
    assumptions: [
      `Outbound trajectory model: ${simulation.solverSettings.outboundModel}.`,
      simulation.solverSettings.returnModel
        ? `Return trajectory model: ${simulation.solverSettings.returnModel}.`
        : 'One-way mission (no return leg configured).',
      'Inverse-square solar irradiance (1361 / r_AU^2) with coupled sunlit/eclipse battery integration.',
      'Grey-body Stefan-Boltzmann radiative rejection and backward-staged Tsiolkovsky manoeuvre ledger.',
    ],
    limitations: [
      'TerraBeyond is unaccredited open-source conceptual research software — NOT flight design certification.',
      'Excludes third-body gravitational perturbations, aero-entry TPS heating, finite-burn gravity losses, operational DSN receiver link budgets, and acute SPE radiation dosimetry.',
    ],
  });
}

/** Serialize a reproducible mission simulation manifest to compact or formatted JSON. */
export function exportSimulationManifestJson(
  manifest: ReproducibleSimulationManifest,
  pretty = false,
): string {
  return pretty ? `${JSON.stringify(manifest, null, 2)}\n` : `${JSON.stringify(manifest)}\n`;
}

/** Export deterministic simulation telemetry samples to formula-injection-safe CSV. */
export function exportSimulationSamplesCsv(simulation: SimulationState): string {
  const header = [
    'stepIndex',
    'elapsedDays',
    'epochUtc',
    'phaseId',
    'propagationStatus',
    'posX_AU',
    'posY_AU',
    'posZ_AU',
    'velX_km_s',
    'velY_km_s',
    'velZ_km_s',
    'velocity_km_s',
    'heliocentricDistance_AU',
    'earthDistance_km',
    'oneWayLightTime_s',
    'powerGenerated_W',
    'powerDemand_W',
    'batterySoc_Wh',
    'unmetEnergy_Wh',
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
      s.propagationStatus,
      s.positionEclipticAu.x.toFixed(6),
      s.positionEclipticAu.y.toFixed(6),
      s.positionEclipticAu.z.toFixed(6),
      s.velocityEclipticKmS.x.toFixed(4),
      s.velocityEclipticKmS.y.toFixed(4),
      s.velocityEclipticKmS.z.toFixed(4),
      s.velocityKmS.toFixed(4),
      s.heliocentricDistanceAu.toFixed(6),
      s.earthDistanceKm.toFixed(2),
      s.oneWayLightTimeSec.toFixed(3),
      s.powerGeneratedW.toFixed(2),
      s.powerDemandW.toFixed(2),
      s.batterySocWh.toFixed(2),
      s.unmetEnergyWh.toFixed(2),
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
  const manoeuvreLines = sim.manoeuvres
    .map(
      (m) =>
        `- **${m.id}** (${m.phaseId}, T+${m.day.toFixed(1)}d): Δv ${m.deltaVKmS.toFixed(3)} km/s, prop ${m.propellantUsedKg.toFixed(0)} kg (${m.massBeforeKg.toFixed(0)} -> ${m.massAfterKg.toFixed(0)} kg)`,
    )
    .join('\n');

  return [
    `# TerraBeyond Mission Engineering Report — ${s.name}`,
    '',
    `- **Run ID:** \`${sim.runId}\``,
    `- **Engine / Catalog Version:** \`${manifest.engineVersion}\` / \`${manifest.catalogVersion}\``,
    `- **SHA-256 Content Digest:** \`${manifest.deterministicContentHash}\``,
    `- **Integrity Notice:** ${manifest.integrityNotice}`,
    `- **Mission Route:** ${s.departureBodyId} -> ${s.destinationBodyId} (${s.missionClass}, crew ${s.crewSize})`,
    `- **Total Duration:** ${sim.consumablesBudget.totalMissionDays.toFixed(1)} days`,
    `- **Dry / Wet Mass:** ${sim.massBudget.dryMassTotalKg.toFixed(0)} kg / ${sim.massBudget.wetMassTotalKg !== null ? `${sim.massBudget.wetMassTotalKg.toFixed(0)} kg` : 'incomplete/unsupported'}`,
    '',
    '## Manoeuvre Ledger',
    manoeuvreLines || '- No converged impulsive manoeuvres.',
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
  if (depth > SPACECRAFT_SOLVER_CONFIG.maxJsonNestingDepth) {
    return `Manifest JSON nesting depth exceeds maximum allowed limit (${SPACECRAFT_SOLVER_CONFIG.maxJsonNestingDepth}).`;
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

function isValidIsoTimestamp(ts: string): boolean {
  return Number.isFinite(Date.parse(ts));
}

export type ImportedManifestResult =
  | { ok: true; manifest: ReproducibleSimulationManifest; hashVerified: boolean }
  | { ok: false; errors: string[] };

/**
 * Strictly validate an untrusted imported simulation manifest JSON string:
 * enforces size cap, JSON depth <= 12, prototype-pollution key rejection, Zod schema,
 * lifecycle === 'completed', scenario/simulation identity consistency, catalog component &
 * derived-property verification, array bounds, valid timestamps, and SHA-256 digest match.
 */
export function validateImportedSimulationManifest(
  rawJson: string,
  options: { allowedComponentIds?: ReadonlySet<string> } = {},
): ImportedManifestResult {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength > SPACECRAFT_SOLVER_CONFIG.maxManifestImportBytes) {
    return {
      ok: false,
      errors: [
        `Imported JSON (${byteLength} bytes) exceeds ${SPACECRAFT_SOLVER_CONFIG.maxManifestImportBytes} byte limit.`,
      ],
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
  const errors: string[] = [];

  if (!SPACECRAFT_SOLVER_CONFIG.supportedEngineVersions.includes(manifest.engineVersion)) {
    errors.push(
      `Unsupported engineVersion "${manifest.engineVersion}" (expected ${ENGINE_VERSION}).`,
    );
  }
  if (!SPACECRAFT_SOLVER_CONFIG.supportedCatalogVersions.includes(manifest.catalogVersion)) {
    errors.push(
      `Unsupported catalogVersion "${manifest.catalogVersion}" (expected ${CATALOG_VERSION}).`,
    );
  }
  if (manifest.simulationResultSnapshot.lifecycle !== 'completed') {
    errors.push(
      `Cannot import non-completed simulation manifest (lifecycle="${manifest.simulationResultSnapshot.lifecycle}").`,
    );
  }
  if (manifest.scenarioSnapshot.id !== manifest.simulationResultSnapshot.scenarioId) {
    errors.push('Scenario ID mismatch between scenarioSnapshot and simulationResultSnapshot.');
  }
  if (
    manifest.scenarioSnapshot.scenarioRevision !==
    manifest.simulationResultSnapshot.scenarioRevision
  ) {
    errors.push(
      'Scenario revision mismatch between scenarioSnapshot and simulationResultSnapshot.',
    );
  }
  if (!isValidIsoTimestamp(manifest.generatedAtUtc)) {
    errors.push('Invalid generatedAtUtc timestamp.');
  }
  if (!isValidIsoTimestamp(manifest.scenarioSnapshot.departureDateUtc)) {
    errors.push('Invalid scenarioSnapshot.departureDateUtc timestamp.');
  }
  if (
    manifest.simulationResultSnapshot.samples.length >
    SPACECRAFT_SOLVER_CONFIG.maxSamplesPerManifest
  ) {
    errors.push('Sample array exceeds maxSamplesPerManifest limit.');
  }
  if (
    manifest.scenarioSnapshot.spacecraft.modules.length >
    SPACECRAFT_SOLVER_CONFIG.maxModulesPerSpacecraft
  ) {
    errors.push('Spacecraft modules array exceeds maxModulesPerSpacecraft limit.');
  }
  if (
    manifest.simulationResultSnapshot.phases.length > SPACECRAFT_SOLVER_CONFIG.maxPhasesPerMission
  ) {
    errors.push('Phases array exceeds maxPhasesPerManifest limit.');
  }

  // Verify sample monotonic elapsed-day order & valid ISO epoch timestamps across samples and events
  let prevSampleDay = Number.NEGATIVE_INFINITY;
  for (const s of manifest.simulationResultSnapshot.samples) {
    if (!isValidIsoTimestamp(s.epochUtc)) {
      errors.push(`Invalid sample epochUtc at step ${s.stepIndex}.`);
      break;
    }
    if (s.elapsedDays < prevSampleDay) {
      errors.push(`Non-monotonic sample elapsedDays at step ${s.stepIndex}.`);
      break;
    }
    prevSampleDay = s.elapsedDays;
  }
  for (const ev of manifest.simulationResultSnapshot.events) {
    if (!isValidIsoTimestamp(ev.epochUtc)) {
      errors.push(`Invalid event epochUtc "${ev.phaseId}".`);
      break;
    }
  }

  let expectedSolarArea = 0;
  let expectedNuclearW = 0;
  let expectedStorageWh = 0;
  let expectedRadiatorArea = 0;
  const allowedIds = options.allowedComponentIds;

  for (const mod of manifest.scenarioSnapshot.spacecraft.modules) {
    if (allowedIds && !allowedIds.has(mod.componentId)) {
      errors.push(`Unknown catalog component ID: ${mod.componentId}`);
      continue;
    }
    const def = COMPONENT_MAP.get(mod.componentId);
    if (!def) {
      errors.push(`Unknown catalog component ID: ${mod.componentId}`);
      continue;
    }
    if (mod.enabled && (mod.quantity < def.minCount || mod.quantity > def.maxCount)) {
      errors.push(
        `Component "${mod.componentId}" quantity ${mod.quantity} outside bounds [${def.minCount}, ${def.maxCount}].`,
      );
    }
    if (mod.enabled && mod.quantity > 0) {
      if (def.category === 'power_generation') {
        if (def.solarArrayAreaM2 && def.solarArrayAreaM2 > 0) {
          expectedSolarArea += def.solarArrayAreaM2 * mod.quantity;
        } else {
          expectedNuclearW += def.powerGeneration1AuW * mod.quantity;
        }
      }
      if (def.category === 'energy_storage') {
        expectedStorageWh += def.energyCapacityWh * mod.quantity;
      }
      if (def.category === 'thermal_management') {
        expectedRadiatorArea += (def.radiatorAreaM2 ?? 0) * mod.quantity;
      }
    }
  }

  const sc = manifest.scenarioSnapshot.spacecraft;
  if (Math.abs(sc.power.solarArrayAreaM2 - expectedSolarArea) > 1e-3) {
    errors.push('Derived solarArrayAreaM2 inconsistent with enabled catalog modules.');
  }
  if (Math.abs(sc.power.auxiliaryNuclearPowerW - expectedNuclearW) > 1e-3) {
    errors.push('Derived auxiliaryNuclearPowerW inconsistent with enabled catalog modules.');
  }
  if (Math.abs(sc.energyStorage.totalCapacityWh - expectedStorageWh) > 1e-3) {
    errors.push('Derived energyStorage.totalCapacityWh inconsistent with enabled catalog modules.');
  }
  if (Math.abs(sc.thermal.radiatorAreaM2 - expectedRadiatorArea) > 1e-3) {
    errors.push('Derived thermal.radiatorAreaM2 inconsistent with enabled catalog modules.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const expectedHash = computeManifestContentDigest(
    manifest.scenarioSnapshot,
    manifest.simulationResultSnapshot,
    manifest.datasetIds,
  );
  const hashVerified = expectedHash === manifest.deterministicContentHash;

  if (!hashVerified) {
    return {
      ok: false,
      errors: [
        'SHA-256 content digest mismatch detected (deterministicContentHash does not match manifest contents).',
      ],
    };
  }

  return {
    ok: true,
    manifest,
    hashVerified: true,
  };
}
