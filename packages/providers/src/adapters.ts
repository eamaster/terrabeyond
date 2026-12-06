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
  properties: z.record(z.unknown()).optional(),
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

function sanitizePdsTargetName(bodyId: string): string {
  const body = requireCelestialBody(bodyId);
  return body.name.replace(/[^a-zA-Z0-9 _-]/g, '');
}

export async function queryPdsCollections(
  bodyId: string,
  limit = 6,
  options?: ResilientFetchOptions,
): Promise<{ totalHits: number; datasets: ScientificDataset[] }> {
  const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
  const targetName = sanitizePdsTargetName(bodyId);
  const q = `(pds:Target_Identification.pds:name eq "${targetName}")`;
  const url = `https://pds.nasa.gov/api/search/1/classes/collection?q=${encodeURIComponent(q)}&limit=${safeLimit}`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => PdsSearchResponseSchema.parse(json),
    options,
  );
  const retrievalTimeUtc = new Date().toISOString();

  const datasets: ScientificDataset[] = parsed.data.map((item) => ({
    id: item.id,
    title: item.title,
    providerId: 'nasa-pds',
    targetBodyIds: [bodyId.toLowerCase()],
    missionIds: [],
    instrumentIds: [],
    observableQuantities: ['pds4_collection_product'],
    modality: 'pds4_archive_collection',
    processingLevel: 'derived',
    spatialResolutionM: {
      status: 'unknown',
      reason:
        'Collection-level PDS4 metadata does not expose uniform pixel resolution across products.',
      classification: 'unknown',
    },
    temporalStartUtc: item.start_date_time ?? '1977-01-01T00:00:00Z',
    temporalStopUtc: item.stop_date_time ?? null,
    spatialCoverageDescription: `PDS4 collection for ${targetName} (${item.type ?? 'Product_Collection'}).`,
    footprints: [],
    datasetVersion: item.metadata?.version ?? '1.0',
    classification: 'observed',
    quality: {
      processingLevel: 'derived',
      completenessNotes: 'Live PDS Search API v1 collection metadata.',
      validityDomain:
        'Collection-level archive entry; inspect PDS4 XML label for product-level calibration.',
      knownBiasesOrCaveats: [],
    },
    provenance: {
      sourceName: 'NASA Planetary Data System (PDS) Search API v1',
      sourceUrl:
        item.metadata?.label_url ??
        `https://pds.nasa.gov/api/search/1/products/${encodeURIComponent(item.id)}`,
      attribution: 'NASA Planetary Data System',
      datasetIdentifier: item.id,
      datasetVersion: item.metadata?.version ?? '1.0',
      publicationDate: item.metadata?.update_date_time,
      retrievalTimeUtc,
      license: 'Public Domain',
    },
  }));

  return { totalHits: parsed.summary.hits, datasets };
}

export async function queryNasaCmrEarthCollections(
  keyword: string,
  limit = 6,
  options?: ResilientFetchOptions,
): Promise<ScientificDataset[]> {
  const safeLimit = Math.max(1, Math.min(15, Math.floor(limit)));
  const cleanKeyword = keyword.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'terra';
  const url = `https://cmr.earthdata.nasa.gov/search/collections.json?keyword=${encodeURIComponent(cleanKeyword)}&page_size=${safeLimit}`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => NasaCmrResponseSchema.parse(json),
    options,
  );
  const retrievalTimeUtc = new Date().toISOString();

  return parsed.feed.entry.map((entry) => ({
    id: `nasa:cmr:${entry.id}`,
    title: entry.title,
    providerId: 'nasa-cmr',
    targetBodyIds: ['earth'],
    missionIds: ['terra'],
    instrumentIds: [],
    observableQuantities: ['earth_observation_collection'],
    modality: 'earth_remote_sensing',
    processingLevel: 'derived',
    spatialResolutionM: {
      status: 'unknown',
      reason: 'Collection-level CMR record summarizes multi-granule datasets.',
      classification: 'unknown',
    },
    temporalStartUtc: entry.time_start ?? '2000-01-01T00:00:00Z',
    temporalStopUtc: entry.time_end ?? null,
    spatialCoverageDescription:
      entry.summary?.slice(0, 260) ?? 'Earth observation collection from NASA CMR.',
    footprints: [],
    datasetVersion: entry.processing_level_id ?? '1.0',
    classification: 'observed',
    quality: {
      processingLevel: 'derived',
      completenessNotes: 'Retrieved from NASA Earthdata CMR.',
      validityDomain: 'Collection metadata only.',
      knownBiasesOrCaveats: [],
    },
    provenance: {
      sourceName: 'NASA Earthdata CMR',
      sourceUrl: `https://cmr.earthdata.nasa.gov/search/concepts/${encodeURIComponent(entry.id)}`,
      attribution: 'NASA EOSDIS CMR',
      datasetIdentifier: entry.id,
      datasetVersion: entry.processing_level_id ?? '1.0',
      retrievalTimeUtc,
      license: 'Public Domain',
    },
  }));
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
