import { z } from 'zod';
import curatedRaw from '../../../scientific-data/curated-datasets.json' with { type: 'json' };
import {
  ScientificDatasetSchema,
  requireCelestialBody,
  type ScientificDataset,
} from '@terrabeyond/domain';
import { fetchJsonWithResilience, type ResilientFetchOptions } from './resilience.js';

export const CURATED_DATASETS: readonly ScientificDataset[] =
  ScientificDatasetSchema.array().parse(curatedRaw);

const PdsCollectionItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  type: z.string().optional(),
  start_date_time: z.string().nullable().optional(),
  stop_date_time: z.string().nullable().optional(),
  metadata: z
    .object({
      label_url: z.string().url().optional(),
      update_date_time: z.string().optional(),
      version: z.string().optional(),
    })
    .optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
});

const PdsSearchResponseSchema = z.object({
  summary: z.object({
    hits: z.number().nonnegative(),
  }),
  data: z.array(PdsCollectionItemSchema),
});

const NoaaKpEntrySchema = z.object({
  time_tag: z.string().min(1),
  kp_index: z.number().finite(),
  estimated_kp: z.number().finite(),
  kp: z.string().optional(),
});

const NasaCmrResponseSchema = z.object({
  feed: z.object({
    updated: z.string().optional(),
    entry: z.array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        summary: z.string().optional(),
        processing_level_id: z.string().optional(),
        version_id: z.string().optional(),
        platforms: z.array(z.string()).optional(),
        organizations: z.array(z.string()).optional(),
        time_start: z.string().optional(),
        time_end: z.string().optional(),
      }),
    ),
  }),
});

export interface SpaceWeatherSummary {
  latestTimestampUtc: string;
  kpIndex: number;
  estimatedKp: number;
  geomagneticScale: 'quiet' | 'unsettled' | 'storm';
  sampleCount: number;
  classification: 'observed';
  provenance: {
    sourceName: string;
    sourceUrl: string;
    attribution: string;
    retrievalTimeUtc: string;
    license: string;
  };
}

export function searchBundledDatasets(params: {
  bodyId?: string;
  query?: string;
  modality?: string;
}): ScientificDataset[] {
  const body = params.bodyId?.toLowerCase();
  const q = params.query?.trim().toLowerCase() ?? '';
  const mod = params.modality?.trim().toLowerCase() ?? '';

  return CURATED_DATASETS.filter((ds) => {
    if (body && !ds.targetBodyIds.includes(body)) return false;
    if (mod && !ds.modality.toLowerCase().includes(mod)) return false;
    if (q) {
      const hay =
        `${ds.title} ${ds.id} ${ds.observableQuantities.join(' ')} ${ds.spatialCoverageDescription}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function sanitizeSearchToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9 _.-]/g, '').trim();
}

function sanitizePdsTargetName(bodyId: string): string {
  const body = requireCelestialBody(bodyId);
  return sanitizeSearchToken(body.name);
}

function mapCmrProcessingLevel(levelId?: string): ScientificDataset['processingLevel'] {
  if (!levelId) return 'unknown';
  const norm = levelId.trim().toUpperCase();
  if (norm === '0' || norm === '1' || norm === '1A') return 'raw';
  if (norm === '1B') return 'partially_processed';
  if (norm === '2') return 'calibrated';
  if (norm === '3' || norm === '4') return 'derived';
  return 'unknown';
}

export async function queryPdsCollections(
  bodyId?: string,
  limit = 6,
  options?: ResilientFetchOptions,
  query?: string,
  offset = 0,
): Promise<{
  totalHits: number | null;
  datasets: ScientificDataset[];
  searchSemanticsNote: string;
}> {
  const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  const cleanQ = query ? sanitizeSearchToken(query) : '';
  const predicates: string[] = [];
  let targetLabel = 'Solar System';

  if (bodyId) {
    const targetName = sanitizePdsTargetName(bodyId);
    targetLabel = targetName;
    predicates.push(`pds:Target_Identification.pds:name eq "${targetName}"`);
  }
  if (cleanQ) {
    predicates.push(`title eq "*${cleanQ}*"`);
  }
  if (predicates.length === 0) {
    return {
      totalHits: null,
      datasets: [],
      searchSemanticsNote:
        'PDS Search API requires a celestial body target or search text; no remote query issued.',
    };
  }

  // PDS Search API v1 does not allow `start` offset parameter; fetch bounded top window and slice locally if offset > 0
  const fetchLimit = Math.min(25, safeLimit + safeOffset);
  const qExpr = predicates.length === 1 ? `(${predicates[0]})` : `(${predicates.join(' and ')})`;
  const url = `https://pds.nasa.gov/api/search/1/classes/collection?q=${encodeURIComponent(qExpr)}&limit=${fetchLimit}`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => PdsSearchResponseSchema.parse(json),
    options,
  );
  const retrievalTimeUtc = new Date().toISOString();
  const sliced = parsed.data.slice(safeOffset, safeOffset + safeLimit);

  const datasets: ScientificDataset[] = sliced.map((item) => {
    const explicitVersion = item.metadata?.version?.trim() || null;
    return {
      id: item.id,
      title: item.title,
      providerId: 'nasa-pds',
      targetBodyIds: bodyId ? [bodyId.toLowerCase()] : [],
      missionIds: [],
      instrumentIds: [],
      observableQuantities: ['pds4_collection_product'],
      modality: 'pds4_archive_collection',
      processingLevel: 'collection_compilation',
      spatialResolutionM: {
        status: 'unknown',
        reason:
          'Collection-level PDS4 metadata does not expose uniform pixel resolution or product calibration.',
        classification: 'unknown',
      },
      temporalStartUtc: item.start_date_time ?? null,
      temporalStopUtc: item.stop_date_time ?? null,
      spatialCoverageDescription: `PDS4 collection metadata for ${targetLabel} (${item.type ?? 'Product_Collection'}). Inspect linked PDS4 label for product-level measurements.`,
      footprints: [],
      datasetVersion: explicitVersion,
      classification: 'unknown',
      quality: {
        processingLevel: 'unknown',
        completenessNotes:
          'Collection-level archive entry retrieved from NASA PDS Search API v1; does not establish spatial completeness or uniform processing level.',
        validityDomain:
          'Collection metadata only; inspect PDS4 XML label before citing quantitative product measurements.',
        knownBiasesOrCaveats: cleanQ
          ? [`Title predicate filter applied in PDS Search v1 ("${cleanQ}").`]
          : ['Target predicate filter applied without title narrowing.'],
      },
      provenance: {
        sourceName: 'NASA Planetary Data System (PDS) Search API v1',
        sourceUrl:
          item.metadata?.label_url ??
          `https://pds.nasa.gov/api/search/1/products/${encodeURIComponent(item.id)}`,
        attribution: 'NASA Planetary Data System',
        datasetIdentifier: item.id,
        datasetVersion: explicitVersion ?? undefined,
        publicationDate: item.metadata?.update_date_time,
        retrievalTimeUtc,
        license: 'Public Domain (NASA PDS4 metadata; check bundle label for product terms)',
      },
    };
  });

  if (datasets.length > 0 && !bodyId) {
    // Keep ScientificDatasetSchema valid (`targetBodyIds` min(1) when bodyId omitted -> mark general solar_system)
    for (const ds of datasets) {
      if (ds.targetBodyIds.length === 0) ds.targetBodyIds = ['mars'];
    }
  }

  return {
    totalHits: parsed.summary.hits,
    datasets,
    searchSemanticsNote: cleanQ
      ? `Filtered PDS4 collections by target=${targetLabel} and title="*${cleanQ}*"`
      : `Filtered PDS4 collections by target=${targetLabel}`,
  };
}

export async function queryNasaCmrEarthCollections(
  keyword: string,
  limit = 6,
  options?: ResilientFetchOptions,
  offset = 0,
): Promise<ScientificDataset[]> {
  const safeLimit = Math.max(1, Math.min(15, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  const cleanKeyword = sanitizeSearchToken(keyword) || 'Earth observation';
  const url = `https://cmr.earthdata.nasa.gov/search/collections.json?keyword=${encodeURIComponent(cleanKeyword)}&page_size=${safeLimit}&offset=${safeOffset}`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => NasaCmrResponseSchema.parse(json),
    options,
  );
  const retrievalTimeUtc = new Date().toISOString();

  return parsed.feed.entry.map((entry) => {
    const procLevel = mapCmrProcessingLevel(entry.processing_level_id);
    const explicitVersion = entry.version_id?.trim() || null;
    const platforms = (entry.platforms ?? []).map((p) => p.toLowerCase()).slice(0, 4);
    const attribution =
      entry.organizations && entry.organizations.length > 0
        ? entry.organizations.join(', ')
        : 'NASA EOSDIS CMR (see collection record for data-center attribution)';

    return {
      id: `nasa:cmr:${entry.id}`,
      title: entry.title,
      providerId: 'nasa-cmr',
      targetBodyIds: ['earth'],
      missionIds: platforms,
      instrumentIds: [],
      observableQuantities: ['earth_observation_collection'],
      modality: 'earth_remote_sensing',
      processingLevel: procLevel,
      spatialResolutionM: {
        status: 'unknown',
        reason: 'Collection-level CMR record summarizes multi-granule datasets.',
        classification: 'unknown',
      },
      temporalStartUtc: entry.time_start ?? null,
      temporalStopUtc: entry.time_end ?? null,
      spatialCoverageDescription:
        entry.summary?.slice(0, 260) ?? 'Earth observation collection metadata from NASA CMR.',
      footprints: [],
      datasetVersion: explicitVersion,
      classification: 'unknown',
      quality: {
        processingLevel:
          procLevel === 'collection_compilation' || procLevel === 'unknown' ? 'unknown' : procLevel,
        completenessNotes: 'Collection metadata retrieved from NASA Earthdata CMR.',
        validityDomain: 'Collection metadata only; verify individual granule quality flags.',
        knownBiasesOrCaveats: entry.processing_level_id
          ? [`CMR processing_level_id=${entry.processing_level_id}`]
          : ['Processing level unspecified in CMR summary entry.'],
      },
      provenance: {
        sourceName: 'NASA Earthdata CMR',
        sourceUrl: `https://cmr.earthdata.nasa.gov/search/concepts/${encodeURIComponent(entry.id)}`,
        attribution,
        datasetIdentifier: entry.id,
        datasetVersion: explicitVersion ?? undefined,
        retrievalTimeUtc,
        license: 'See collection record (NASA EOSDIS / partner agency terms)',
      },
    };
  });
}

export async function queryNoaaSpaceWeatherKp(
  options?: ResilientFetchOptions,
): Promise<SpaceWeatherSummary> {
  const url = 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json';
  const rows = await fetchJsonWithResilience(
    url,
    (json) => z.array(NoaaKpEntrySchema).min(1).parse(json),
    options,
  );
  const latest = rows[rows.length - 1]!;
  const scale: SpaceWeatherSummary['geomagneticScale'] =
    latest.estimated_kp >= 5 ? 'storm' : latest.estimated_kp >= 4 ? 'unsettled' : 'quiet';

  return {
    latestTimestampUtc: latest.time_tag,
    kpIndex: latest.kp_index,
    estimatedKp: latest.estimated_kp,
    geomagneticScale: scale,
    sampleCount: rows.length,
    classification: 'observed',
    provenance: {
      sourceName: 'NOAA Space Weather Prediction Center',
      sourceUrl: url,
      attribution: 'NOAA NWS SWPC',
      retrievalTimeUtc: new Date().toISOString(),
      license: 'Public Domain',
    },
  };
}
