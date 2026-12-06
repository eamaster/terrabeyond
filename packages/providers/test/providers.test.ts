import { describe, expect, it } from 'vitest';
import {
  CURATED_DATASETS,
  PROVIDER_CAPABILITIES,
  ProviderError,
  assertApprovedUpstreamUrl,
  buildCanonicalCacheKey,
  fetchJsonWithResilience,
  queryNasaCmrEarthCollections,
  queryNoaaSpaceWeatherKp,
  queryPdsCollections,
  searchBundledDatasets,
} from '../src/index.js';

describe('@terrabeyond/providers adapters and resilience', () => {
  it('blocks unapproved hosts to prevent SSRF', () => {
    expect(() => assertApprovedUpstreamUrl('http://169.254.169.254/latest/meta-data')).toThrow(
      ProviderError,
    );
    expect(() => assertApprovedUpstreamUrl('https://evil.example.com/api')).toThrow(ProviderError);
    expect(
      assertApprovedUpstreamUrl('https://pds.nasa.gov/api/search/1/classes/collection').hostname,
    ).toBe('pds.nasa.gov');
  });

  it('builds canonical lowercase sorted cache keys', () => {
    const k1 = buildCanonicalCacheKey('nasa-pds', 'search', { target: 'Mars', limit: 6 });
    const k2 = buildCanonicalCacheKey('nasa-pds', 'search', { limit: 6, target: 'mars' });
    expect(k1).toBe(k2);
  });

  it('marks OPUS as probed_unreachable and JPL Horizons as build_time_reference_only', () => {
    const opus = PROVIDER_CAPABILITIES.find((p) => p.id === 'pds-opus');
    const jpl = PROVIDER_CAPABILITIES.find((p) => p.id === 'jpl-horizons');
    expect(opus?.verificationStatus).toBe('probed_unreachable');
    expect(jpl?.verificationStatus).toBe('build_time_reference_only');
    expect(jpl?.workerProxyAllowed).toBe(false);
  });

  it('parses PDS, NOAA SWPC, and NASA CMR contract payloads cleanly', async () => {
    const mockPds = async () =>
      new Response(
        JSON.stringify({
          summary: { hits: 1014 },
          data: [
            {
              id: 'urn:nasa:pds:test:1.0',
              title: 'Test Mars MRO Collection',
              start_date_time: '2006-12-01T00:00:00Z',
              metadata: { version: '1.0' },
            },
          ],
        }),
        { status: 200 },
      );

    const pdsRes = await queryPdsCollections('mars', 5, { fetchImpl: mockPds });
    expect(pdsRes.totalHits).toBe(1014);
    expect(pdsRes.datasets[0]?.provenance.sourceName).toContain('PDS');

    const mockSwpc = async () =>
      new Response(
        JSON.stringify([{ time_tag: '2026-12-03T15:32:00', kp_index: 2, estimated_kp: 2.33 }]),
        { status: 200 },
      );
    const kp = await queryNoaaSpaceWeatherKp({ fetchImpl: mockSwpc });
    expect(kp.geomagneticScale).toBe('quiet');

    const mockCmr = async () =>
      new Response(
        JSON.stringify({
          feed: { entry: [{ id: 'C123', title: 'Terra MODIS Albedo', processing_level_id: '3' }] },
        }),
        { status: 200 },
      );
    const cmr = await queryNasaCmrEarthCollections('terra', 5, { fetchImpl: mockCmr });
    expect(cmr[0]?.targetBodyIds).toEqual(['earth']);
  });

  it('rejects oversized and malformed upstream payloads', async () => {
    await expect(
      fetchJsonWithResilience('https://pds.nasa.gov/api/search/1/classes/collection', (x) => x, {
        maxBytes: 10,
        fetchImpl: async () => new Response('{"summary":{"hits":1},"data":[]}', { status: 200 }),
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?bad=1',
        (x) => x,
        {
          fetchImpl: async () => new Response('{not-json', { status: 200 }),
        },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' });
  });

  it('searches bundled datasets accurately', () => {
    expect(CURATED_DATASETS.length).toBeGreaterThanOrEqual(14);
    expect(searchBundledDatasets({ bodyId: 'mars', query: 'SHARAD' }).length).toBe(1);
    expect(searchBundledDatasets({ bodyId: 'moon' }).length).toBeGreaterThanOrEqual(4);
  });
});
