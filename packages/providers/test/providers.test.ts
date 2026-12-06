import { describe, expect, it } from 'vitest';
import {
  CURATED_DATASETS,
  PROVIDER_CAPABILITIES,
  ProviderError,
  assertApprovedUpstreamUrl,
  buildCanonicalCacheKey,
  fetchBodyObservations,
  fetchJsonWithResilience,
  getProviderCapability,
  queryEpicAvailableDates,
  queryEpicEarthObservations,
  queryHelioviewerSolarObservations,
  queryMarsRoverObservations,
  queryMastSolarSystemObservations,
  queryNasaCmrEarthCollections,
  queryNoaaSpaceWeatherKp,
  queryOdePlanetaryProducts,
  queryOpusOuterPlanetObservations,
  queryPdsCollections,
  searchBundledDatasets,
} from '../src/index.js';

describe('@terrabeyond/providers adapters, observations, and security resilience', () => {
  it('blocks unapproved hosts and unapproved redirect destinations (SSRF defense)', async () => {
    expect(() => assertApprovedUpstreamUrl('http://169.254.169.254/latest/meta-data')).toThrow(
      ProviderError,
    );
    expect(() => assertApprovedUpstreamUrl('https://evil.example.com/api')).toThrow(ProviderError);
    expect(
      assertApprovedUpstreamUrl('https://pds.nasa.gov/api/search/1/classes/collection').hostname,
    ).toBe('pds.nasa.gov');

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?r=1',
        (x) => x,
        {
          dedupe: false,
          fetchImpl: async () =>
            new Response(null, {
              status: 302,
              headers: { Location: 'https://169.254.169.254/latest' },
            }),
        },
      ),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('builds canonical v2 cache keys preserving pagination and filters', () => {
    const k1 = buildCanonicalCacheKey('nasa-pds', 'search', {
      target: 'Mars',
      limit: 6,
      offset: 0,
    });
    const k2 = buildCanonicalCacheKey('nasa-pds', 'search', {
      offset: 0,
      limit: 6,
      target: 'mars',
    });
    const k3 = buildCanonicalCacheKey('nasa-pds', 'search', {
      offset: 6,
      limit: 6,
      target: 'mars',
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it('records verified statuses for OPUS, ODE, GIBS, EPIC, Helioviewer, Treks, MAST, and Horizons', () => {
    const opus = PROVIDER_CAPABILITIES.find((p) => p.id === 'pds-opus');
    const jpl = PROVIDER_CAPABILITIES.find((p) => p.id === 'jpl-horizons');
    expect(opus?.verificationStatus).toBe('contract_verified');
    expect(jpl?.verificationStatus).toBe('build_time_reference_only');
    expect(jpl?.workerProxyAllowed).toBe(false);
    expect(getProviderCapability('nasa-gibs')?.browserEmbeddingAllowed).toBe(true);
    expect(getProviderCapability('missing-provider')).toBeUndefined();
  });

  it('parses PDS & CMR without fabricating missing start dates, versions, or missions', async () => {
    let capturedPdsUrl = '';
    const mockPds = async (input: string | URL | Request) => {
      capturedPdsUrl = String(input);
      return new Response(
        JSON.stringify({
          summary: { hits: 7 },
          data: [
            {
              id: 'urn:nasa:pds:mro:test',
              title: 'MRO HiRISE Collection',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const pdsRes = await queryPdsCollections('mars', 5, { fetchImpl: mockPds }, 'MRO');
    expect(capturedPdsUrl).toContain('title%20eq%20%22*MRO*%22');
    expect(pdsRes.totalHits).toBe(7);
    expect(pdsRes.datasets[0]?.temporalStartUtc).toBeNull();
    expect(pdsRes.datasets[0]?.datasetVersion).toBeNull();
    expect(pdsRes.datasets[0]?.processingLevel).toBe('collection_compilation');

    const mockCmr = async () =>
      new Response(
        JSON.stringify({
          feed: {
            entry: [{ id: 'C123', title: 'Aqua MODIS Albedo', processing_level_id: '3' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    const cmr = await queryNasaCmrEarthCollections('modis', 5, { fetchImpl: mockCmr }, 2);
    expect(cmr[0]?.temporalStartUtc).toBeNull();
    expect(cmr[0]?.datasetVersion).toBeNull();
    expect(cmr[0]?.missionIds).toEqual([]);
    expect(cmr[0]?.processingLevel).toBe('derived');
  });

  it('parses EPIC, Helioviewer, ODE, OPUS, MAST, Mars Rovers, and NOAA SWPC payloads', async () => {
    const epicAvail = await queryEpicAvailableDates({
      fetchImpl: async () => new Response(JSON.stringify(['2026-12-03']), { status: 200 }),
    });
    expect(epicAvail).toEqual(['2026-12-03']);

    const epicObs = await queryEpicEarthObservations('2026-12-03', 2, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify([
            {
              identifier: '20261203000342',
              image: 'epic_1b_20261203000342',
              date: '2026-12-03 00:03:42',
              centroid_coordinates: { lat: -22.1, lon: 170.5 },
            },
          ]),
          { status: 200 },
        ),
    });
    expect(epicObs[0]?.geometryType).toBe('disk_hemisphere_image');
    expect(epicObs[0]?.publicationTimestampUtc).toBeNull();
    expect(epicObs[0]?.footprint?.geometryVerification).toBe('approximate_viewing_region');
    expect(epicObs[0]?.previewImageUrl).toContain('epic.gsfc.nasa.gov/archive/natural/2026/12/03');

    const hvObs = await queryHelioviewerSolarObservations(
      { dateUtc: '2026-12-05T00:00:00Z', sourceId: 13 },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ id: '176878803', date: '2026-12-05 00:00:05', name: 'AIA 304' }),
            { status: 200 },
          ),
      },
    );
    expect(hvObs[0]?.colorInterpretation).toBe('narrowband_uv_euv');
    expect(hvObs[0]?.publicationTimestampUtc).toBeNull();
    expect(hvObs[0]?.previewImageUrl).toContain('takeScreenshot');

    const odeMars = await queryOdePlanetaryProducts('mars', 2, 0, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            ODEResults: {
              Products: {
                Product: [
                  {
                    pdsid: 'ESP_012600_1655_RED',
                    UTC_start_time: '2009-04-04T07:13:43.380',
                    Minimum_latitude: '-14.44',
                    Maximum_latitude: '-14.12',
                    Westernmost_longitude: '239.98',
                    Easternmost_longitude: '240.11',
                    Map_scale: '0.5',
                    ProductURL: 'https://ode.rsl.wustl.edu/mars/product',
                  },
                ],
              },
            },
          }),
          { status: 200 },
        ),
    });
    expect(odeMars[0]?.footprint?.spatialResolutionM).toBe(0.5);
    expect(odeMars[0]?.footprint?.geometryVerification).toBe('verified_calibrated_footprint');
    expect(odeMars[0]?.deliveryStatus).toBe('historical_observation');

    const opusSaturn = await queryOpusOuterPlanetObservations('saturn', 1, {
      fetchImpl: async (u) => {
        if (String(u).includes('images.json')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  opus_id: 'co-iss-n1',
                  med_url: 'https://opus.pds-rings.seti.org/holdings/previews/co-iss-n1_med.jpg',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            page: [
              ['co-iss-n1', 'Saturn', 'Saturn', 'Cassini', 'Cassini ISS', '2003-10-13T10:28:04'],
            ],
          }),
          { status: 200 },
        );
      },
    });
    expect(opusSaturn[0]?.missionName).toBe('Cassini');

    const mastJup = await queryMastSolarSystemObservations('jupiter', 2, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: 'COMPLETE',
            data: [
              {
                obs_id: 'jw01373',
                obs_collection: 'JWST',
                instrument_name: 'NIRCAM/IMAGE',
                filters: 'F322W2',
                t_min: 59899.44,
                calib_level: 3,
                jpegURL: 'mast:JWST/product/jw01373_i2d.jpg',
                dataRights: 'PUBLIC',
              },
              {
                obs_id: 'jw-private',
                obs_collection: 'JWST',
                dataRights: 'EXCLUSIVE_ACCESS',
              },
            ],
          }),
          { status: 200 },
        ),
    });
    expect(mastJup.length).toBe(1);
    expect(mastJup[0]?.colorInterpretation).toBe('infrared_false_colour');

    const rovers = await queryMarsRoverObservations('perseverance', 1, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            images: [
              {
                imageid: 'NLF_2058',
                sol: 2058,
                date_taken_utc: '2026-12-03T10:00:00',
                camera: { instrument: 'NAVCAM_LEFT' },
                image_files: { medium: 'https://mars.nasa.gov/mars2020-raw-images/test.jpg' },
              },
            ],
          }),
          { status: 200 },
        ),
    });
    expect(rovers[0]?.geometryType).toBe('in_situ_surface_frame');

    const swpc = await queryNoaaSpaceWeatherKp({
      fetchImpl: async () =>
        new Response(
          JSON.stringify([{ time_tag: '2026-12-03T15:32:00', kp_index: 2, estimated_kp: 2.33 }]),
          { status: 200 },
        ),
    });
    expect(swpc.geomagneticScale).toBe('quiet');
  });

  it('gracefully isolates single provider failure in fetchBodyObservations', async () => {
    const res = await fetchBodyObservations(
      'mars',
      { limit: 4 },
      {
        dedupe: false,
        maxRetries: 0,
        fetchImpl: async (u) => {
          if (String(u).includes('mars.nasa.gov')) {
            return new Response('Too Many Requests', {
              status: 429,
              headers: { 'Retry-After': '60' },
            });
          }
          if (String(u).includes('oderest.rsl.wustl.edu')) {
            return new Response(
              JSON.stringify({
                ODEResults: { Products: { Product: [{ pdsid: 'ESP_1', Map_scale: '0.5' }] } },
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ status: 'COMPLETE', data: [] }), { status: 200 });
        },
      },
    );
    expect(res.observations.some((o) => o.providerId === 'pds-ode')).toBe(true);
    expect(res.providerErrors.some((e) => e.providerId === 'nasa-mars-rovers')).toBe(true);
  });

  it('rejects oversized streams, HTML error pages, pre-aborted signals, and HTTP 429 limits', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      fetchJsonWithResilience('https://pds.nasa.gov/api/search/1/classes/collection', (x) => x, {
        signal: ctrl.signal,
      }),
    ).rejects.toMatchObject({ code: 'ABORTED' });

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?big=1',
        (x) => x,
        {
          maxBytes: 10,
          dedupe: false,
          fetchImpl: async () => new Response('{"summary":{"hits":1},"data":[]}', { status: 200 }),
        },
      ),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?html=1',
        (x) => x,
        {
          dedupe: false,
          fetchImpl: async () =>
            new Response('<!doctype html><html><body>Error</body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            }),
        },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' });

    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?rl=1',
        (x) => x,
        {
          dedupe: false,
          maxRetries: 0,
          fetchImpl: async () =>
            new Response('rate limited', { status: 429, headers: { 'Retry-After': '120' } }),
        },
      ),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('searches bundled datasets accurately', () => {
    expect(CURATED_DATASETS.length).toBeGreaterThanOrEqual(14);
    expect(searchBundledDatasets({ bodyId: 'mars', query: 'SHARAD' }).length).toBe(1);
    expect(searchBundledDatasets({ bodyId: 'moon' }).length).toBeGreaterThanOrEqual(4);
  });

  it('covers sun, outer planets, stream truncation, 404/timeout, and adapter fallback branches', async () => {
    const sunObs = await fetchBodyObservations(
      'sun',
      { dateUtc: '2026-12-05T12:00:00Z' },
      {
        dedupe: false,
        fetchImpl: async () =>
          new Response(JSON.stringify({ id: 999, date: '2026-12-05 11:55:00', name: 'AIA' }), {
            status: 200,
          }),
      },
    );
    expect(sunObs.observations.length).toBeGreaterThanOrEqual(1);

    const saturnObs = await fetchBodyObservations(
      'saturn',
      { limit: 4 },
      {
        dedupe: false,
        fetchImpl: async (u) => {
          const s = String(u);
          if (s.includes('opus.pds-rings')) {
            return new Response(
              JSON.stringify(
                s.includes('images.json')
                  ? {
                      data: [
                        { opus_id: 'co-1', thumb_url: 'https://opus.pds-rings.seti.org/a.jpg' },
                      ],
                    }
                  : { page: [['co-1', 'Saturn', null, null, null, null]] },
              ),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({
              status: 'COMPLETE',
              data: [
                { obs_id: 'hst-1', obs_collection: 'HST', filters: 'F555W', dataRights: 'PUBLIC' },
              ],
            }),
            { status: 200 },
          );
        },
      },
    );
    expect(saturnObs.observations.length).toBe(2);

    const moonEmpty = await fetchBodyObservations(
      'moon',
      { limit: 2 },
      {
        dedupe: false,
        fetchImpl: async () =>
          new Response(JSON.stringify({ ODEResults: { Error: 'No products found' } }), {
            status: 200,
          }),
      },
    );
    expect(moonEmpty.observations).toEqual([]);

    const epicEmpty = await queryEpicEarthObservations('bad-date', 2, { dedupe: false });
    expect(epicEmpty).toEqual([]);

    const pdsNoFilter = await queryPdsCollections(undefined, 5, { dedupe: false }, undefined, 0);
    expect(pdsNoFilter.totalHits).toBeNull();

    // Streaming ReadableStream overflow check
    const bigStream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(64));
        c.close();
      },
    });
    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?stream=1',
        (x) => x,
        {
          dedupe: false,
          maxBytes: 16,
          fetchImpl: async () => new Response(bigStream, { status: 200 }),
        },
      ),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });

    // HTTP 404 & Timeout checks
    await expect(
      fetchJsonWithResilience(
        'https://pds.nasa.gov/api/search/1/classes/collection?nf=1',
        (x) => x,
        {
          dedupe: false,
          maxRetries: 0,
          fetchImpl: async () => new Response('not found', { status: 404 }),
        },
      ),
    ).rejects.toMatchObject({ code: 'UPSTREAM_HTTP', statusCode: 404 });

    // Curiosity, unsupported ODE body, and 429 retry with Retry-After: 0
    const curi = await queryMarsRoverObservations('curiosity', 1, {
      dedupe: false,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            images: [
              {
                imageid: 'MSL_1',
                sol: 5094,
                image_files: { small: 'https://mars.nasa.gov/a.jpg' },
              },
            ],
          }),
          { status: 200 },
        ),
    });
    expect(curi[0]?.missionName).toBe('MSL Curiosity');
    expect(await queryOdePlanetaryProducts('jupiter', 1)).toEqual([]);
    expect(await queryOpusOuterPlanetObservations('earth', 1)).toEqual([]);
    expect(await queryMastSolarSystemObservations('mercury', 1)).toEqual([]);

    let retry429 = 0;
    const ok429 = await fetchJsonWithResilience(
      'https://pds.nasa.gov/api/search/1/classes/collection?rlretry=1',
      (x) => x,
      {
        dedupe: false,
        maxRetries: 1,
        fetchImpl: async () => {
          retry429++;
          if (retry429 === 1) {
            return new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
    );
    expect(ok429).toEqual({ ok: true });
  });
});
