import { ENGINE_VERSION, ResearchResultSchema, type ResearchResult } from '@terrabeyond/domain';

export type ExportFormat = 'json' | 'csv' | 'markdown' | 'manifest';

export interface ResearchExportInput {
  generatedAtUtc: string;
  calculationEpochUtc: string;
  selectedBodyIds: string[];
  researchQuestion: string;
  referenceFrames: string[];
  datasets: Array<{ id: string; version: string | null; sourceUrl: string }>;
  parameters: Record<string, unknown>;
  assumptions: string[];
  limitations: string[];
  results: Record<string, unknown>;
}

/**
 * Deterministic 64-bit FNV-1a hex digest over canonical JSON key ordering
 * so reproducible exports yield identical hashes for identical inputs.
 */
export function deterministicHashString(value: unknown): string {
  const canonical = canonicalStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const code = canonical.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(',')}}`;
}

export function buildResearchManifest(input: ResearchExportInput): ResearchResult {
  const deterministicInputHash = deterministicHashString({
    engineVersion: ENGINE_VERSION,
    calculationEpochUtc: input.calculationEpochUtc,
    selectedBodyIds: input.selectedBodyIds,
    researchQuestion: input.researchQuestion,
    parameters: input.parameters,
    datasets: input.datasets,
  });

  return ResearchResultSchema.parse({
    schemaVersion: '1.0.0',
    engineVersion: ENGINE_VERSION,
    generatedAtUtc: input.generatedAtUtc,
    calculationEpochUtc: input.calculationEpochUtc,
    selectedBodyIds: input.selectedBodyIds,
    researchQuestion: input.researchQuestion,
    referenceFrames: input.referenceFrames,
    datasets: input.datasets,
    parameters: input.parameters,
    assumptions: input.assumptions,
    limitations: input.limitations,
    results: input.results,
    deterministicInputHash,
  });
}

export function escapeCsvCell(raw: unknown): string {
  const rawStr = raw === undefined ? '' : typeof raw === 'string' ? raw : JSON.stringify(raw);
  // Prevent CSV/spreadsheet formula injection (=, +, -, @, tab, CR) on untrusted strings
  const neutralized = /^[=+\-@\t\r]/.test(rawStr.trimStart()) ? `'${rawStr}` : rawStr;
  if (/[",\n\r]/.test(neutralized) || neutralized !== rawStr) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function exportResearchPackage(
  input: ResearchExportInput,
  format: ExportFormat,
): { filename: string; mimeType: string; content: string } {
  const manifest = buildResearchManifest(input);
  const stamp = input.calculationEpochUtc.slice(0, 10);

  if (format === 'manifest' || format === 'json') {
    return {
      filename: `terrabeyond-${format}-${stamp}-${manifest.deterministicInputHash.slice(0, 8)}.json`,
      mimeType: 'application/json;charset=utf-8',
      content: JSON.stringify(manifest, null, 2) + '\n',
    };
  }

  if (format === 'csv') {
    const rows: string[] = [
      ['section', 'key', 'value'].map(escapeCsvCell).join(','),
      ['meta', 'engineVersion', manifest.engineVersion].map(escapeCsvCell).join(','),
      ['meta', 'calculationEpochUtc', manifest.calculationEpochUtc].map(escapeCsvCell).join(','),
      ['meta', 'selectedBodyIds', manifest.selectedBodyIds.join(';')].map(escapeCsvCell).join(','),
      ['meta', 'researchQuestion', manifest.researchQuestion].map(escapeCsvCell).join(','),
      ['meta', 'deterministicInputHash', manifest.deterministicInputHash]
        .map(escapeCsvCell)
        .join(','),
    ];
    for (const [k, v] of Object.entries(manifest.parameters)) {
      rows.push(['parameter', k, v].map(escapeCsvCell).join(','));
    }
    for (const [k, v] of Object.entries(manifest.results)) {
      rows.push(['result', k, v].map(escapeCsvCell).join(','));
    }
    for (const ds of manifest.datasets) {
      rows.push(
        ['dataset', `${ds.id}@${ds.version ?? 'unversioned'}`, ds.sourceUrl]
          .map(escapeCsvCell)
          .join(','),
      );
    }
    return {
      filename: `terrabeyond-results-${stamp}-${manifest.deterministicInputHash.slice(0, 8)}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      content: rows.join('\n') + '\n',
    };
  }

  // Markdown scientific report
  const md = [
    `# TerraBeyond Reproducible Research Report`,
    '',
    `- **Engine Version:** \`${manifest.engineVersion}\``,
    `- **Deterministic Input Hash:** \`${manifest.deterministicInputHash}\``,
    `- **Calculation Epoch (UTC):** \`${manifest.calculationEpochUtc}\``,
    `- **Generated At (UTC):** \`${manifest.generatedAtUtc}\``,
    `- **Selected Celestial Bodies:** ${manifest.selectedBodyIds.join(', ')}`,
    `- **Reference Frames:** ${manifest.referenceFrames.join('; ')}`,
    '',
    `## Research Question`,
    manifest.researchQuestion,
    '',
    `## Parameters`,
    '```json',
    JSON.stringify(manifest.parameters, null, 2),
    '```',
    '',
    `## Deterministic Results`,
    '```json',
    JSON.stringify(manifest.results, null, 2),
    '```',
    '',
    `## Datasets & Provenance`,
    ...manifest.datasets.map(
      (d) => `- \`${d.id}\` (${d.version ? `v${d.version}` : 'unversioned'}) — ${d.sourceUrl}`,
    ),
    '',
    `## Assumptions`,
    ...manifest.assumptions.map((a) => `- ${a}`),
    '',
    `## Known Limitations`,
    ...manifest.limitations.map((l) => `- ${l}`),
    '',
  ].join('\n');

  return {
    filename: `terrabeyond-report-${stamp}-${manifest.deterministicInputHash.slice(0, 8)}.md`,
    mimeType: 'text/markdown;charset=utf-8',
    content: md,
  };
}
