import { z } from 'zod';
import {
  ObservationProductSchema,
  type ObservationFootprint,
  type ObservationProduct,
} from '@terrabeyond/domain';
import { fetchJsonWithResilience, type ResilientFetchOptions } from './resilience.js';

// ---------- 1. NASA DSCOVR EPIC ----------

const EpicItemSchema = z.object({
  identifier: z.string().min(1),
  caption: z.string().optional(),
  image: z.string().min(1),
  version: z.string().optional(),
  date: z.string().min(1),
  centroid_coordinates: z
    .object({
      lat: z.number().finite(),
      lon: z.number().finite(),
    })
    .optional(),
});

export async function queryEpicAvailableDates(options?: ResilientFetchOptions): Promise<string[]> {
  const dates = await fetchJsonWithResilience(
    'https://epic.gsfc.nasa.gov/api/natural/available',
    (json) => z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).parse(json),
    options,
  );
  return dates;
}

export async function queryEpicEarthObservations(
  dateStr?: string,
  limit = 6,
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const safeLimit = Math.max(1, Math.min(14, Math.floor(limit)));
  let targetDate = dateStr?.trim();
  if (!targetDate) {
    const available = await queryEpicAvailableDates(options);
    targetDate = available[available.length - 1];
  }
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return [];
  }

  const endpoint = `https://epic.gsfc.nasa.gov/api/natural/date/${targetDate}`;
  const items = await fetchJsonWithResilience(
    endpoint,
    (json) => z.array(EpicItemSchema).parse(json),
    options,
  );

  const retrievalTimestampUtc = new Date().toISOString();
  const datePath = targetDate.replace(/-/g, '/');

  return items.slice(0, safeLimit).map((item) => {
    const obsIso = item.date.includes('T')
      ? item.date.endsWith('Z')
        ? item.date
        : `${item.date}Z`
      : `${item.date.replace(' ', 'T')}Z`;
    const previewUrl = `https://epic.gsfc.nasa.gov/archive/natural/${datePath}/jpg/${item.image}.jpg`;
    const thumbUrl = `https://epic.gsfc.nasa.gov/archive/natural/${datePath}/thumbs/${item.image}.jpg`;
    const subLat = item.centroid_coordinates?.lat ?? null;
    const subLon = item.centroid_coordinates?.lon ?? null;

    return ObservationProductSchema.parse({
      id: `epic:${item.identifier}`,
      providerId: 'nasa-epic',
      targetBodyId: 'earth',
      title: `DSCOVR EPIC Sunlit Earth Disk (${obsIso.slice(0, 16)}Z)`,
      missionName: 'DSCOVR',
      instrumentName: 'EPIC Polychromatic Camera',
      spectralBandOrFilter: 'RGB Natural Colour Composite (443/551/680 nm)',
      wavelengthNmOrRange: '443–680 nm',
      observationTimestampUtc: obsIso,
      publicationTimestampUtc: null,
      retrievalTimestampUtc,
      freshnessExpiresAtUtc: new Date(Date.now() + 3_600_000).toISOString(),
      processingLevel: 'calibrated',
      classification: 'observed',
      deliveryStatus: 'recently_published',
      colorInterpretation: 'natural_human_visible',
      colorDisclosure:
        'Calibrated natural-colour full-sunlit disk photograph from L1 (~1.5M km); shows only the illuminated Earth hemisphere facing DSCOVR.',
      geometryType: 'disk_hemisphere_image',
      spatialResolutionM: 10000,
      footprint:
        subLat !== null && subLon !== null
          ? {
              id: `epic-subsolar-${item.identifier}`,
              targetBodyId: 'earth',
              regionName: `Sub-spacecraft centroid (${subLat.toFixed(1)} deg, ${subLon.toFixed(1)} deg)`,
              latMinDeg: Math.max(-90, subLat - 65),
              latMaxDeg: Math.min(90, subLat + 65),
              lonMinDeg: Math.max(-180, subLon - 65),
              lonMaxDeg: Math.min(180, subLon + 65),
              geometryVerification: 'approximate_viewing_region' as const,
            }
          : null,
      previewImageUrl: previewUrl,
      thumbnailImageUrl: thumbUrl,
      fullSourceUrl: 'https://epic.gsfc.nasa.gov/',
      corsSupportedOnImage: false,
      isCalibratedQuantitative: false,
      limitations: [
        'Represents one sunlit hemisphere from L1 Lagrange point, NOT complete global simultaneous coverage.',
        'Archive JPEG preview is non-georeferenced disk imagery and is not wrapped onto the 3D globe sphere.',
      ],
      provenance: {
        sourceName: 'NASA DSCOVR EPIC',
        sourceUrl: endpoint,
        attribution: 'NASA / NOAA DSCOVR EPIC Team',
        datasetIdentifier: item.identifier,
        datasetVersion: item.version,
        retrievalTimeUtc: retrievalTimestampUtc,
        license: 'Public Domain',
      },
    });
  });
}

// ---------- 2. HELIOVIEWER PROJECT API v2 ----------

export interface HelioviewerChannelDef {
  sourceId: number;
  label: string;
  missionName: string;
  instrumentName: string;
  wavelength: string;
  layerSpec: string;
  imageScale: number;
  colorInterpretation: ObservationProduct['colorInterpretation'];
  colorDisclosure: string;
}

export const HELIOVIEWER_CHANNELS: readonly HelioviewerChannelDef[] = [
  {
    sourceId: 13,
    label: 'SDO AIA 304 A (Chromosphere He II)',
    missionName: 'Solar Dynamics Observatory (SDO)',
    instrumentName: 'AIA 304',
    wavelength: '30.4 nm (304 A EUV)',
    layerSpec: '[SDO,AIA,AIA,304,1,100]',
    imageScale: 2.42,
    colorInterpretation: 'narrowband_uv_euv',
    colorDisclosure:
      'Extreme ultraviolet 304 A (~50,000 K transition region) false-colour palette.',
  },
  {
    sourceId: 11,
    label: 'SDO AIA 193 A (Corona Fe XII/XXIV)',
    missionName: 'Solar Dynamics Observatory (SDO)',
    instrumentName: 'AIA 193',
    wavelength: '19.3 nm (193 A EUV)',
    layerSpec: '[SDO,AIA,AIA,193,1,100]',
    imageScale: 2.42,
    colorInterpretation: 'narrowband_uv_euv',
    colorDisclosure:
      'Extreme ultraviolet 193 A (~1.2 MK corona & coronal holes) false-colour palette.',
  },
  {
    sourceId: 10,
    label: 'SDO AIA 171 A (Quiet Corona & Loops)',
    missionName: 'Solar Dynamics Observatory (SDO)',
    instrumentName: 'AIA 171',
    wavelength: '17.1 nm (171 A EUV)',
    layerSpec: '[SDO,AIA,AIA,171,1,100]',
    imageScale: 2.42,
    colorInterpretation: 'narrowband_uv_euv',
    colorDisclosure: 'Extreme ultraviolet 171 A (~630,000 K magnetic loops) false-colour palette.',
  },
  {
    sourceId: 19,
    label: 'SDO HMI Magnetogram (Line-of-Sight B)',
    missionName: 'Solar Dynamics Observatory (SDO)',
    instrumentName: 'HMI Magnetogram',
    wavelength: '617.3 nm Fe I Polarimetry',
    layerSpec: '[SDO,HMI,HMI,magnetogram,1,100]',
    imageScale: 2.42,
    colorInterpretation: 'magnetogram_scalar',
    colorDisclosure:
      'Photospheric magnetic polarity map (white = positive/north flux, black = negative/south flux).',
  },
  {
    sourceId: 18,
    label: 'SDO HMI Continuum (Photosphere Sunspots)',
    missionName: 'Solar Dynamics Observatory (SDO)',
    instrumentName: 'HMI Continuum',
    wavelength: '617.3 nm Continuum',
    layerSpec: '[SDO,HMI,HMI,continuum,1,100]',
    imageScale: 2.42,
    colorInterpretation: 'monochrome_greyscale',
    colorDisclosure:
      'Visible-red 617.3 nm continuum intensity showing sunspot umbrae and penumbrae.',
  },
  {
    sourceId: 4,
    label: 'SOHO LASCO C2 (Inner Corona CMEs)',
    missionName: 'SOHO',
    instrumentName: 'LASCO C2 Coronagraph',
    wavelength: 'White-Light Coronagraph (2-6 R_sun)',
    layerSpec: '[SOHO,LASCO,C2,white-light,1,100]',
    imageScale: 11.9,
    colorInterpretation: 'monochrome_greyscale',
    colorDisclosure:
      'Occulted white-light coronagraph showing coronal mass ejections; central disk masked by occulter.',
  },
];

const HelioviewerClosestSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  date: z.string().min(1),
  name: z.string().min(1),
  width: z.number().optional(),
  height: z.number().optional(),
  scale: z.number().optional(),
});

export async function queryHelioviewerSolarObservations(
  params: { dateUtc?: string; sourceId?: number } = {},
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const targetIso = params.dateUtc ?? new Date().toISOString();
  const channels = params.sourceId
    ? HELIOVIEWER_CHANNELS.filter((c) => c.sourceId === params.sourceId)
    : HELIOVIEWER_CHANNELS.slice(0, 4);

  const retrievalTimestampUtc = new Date().toISOString();

  const results = await Promise.allSettled(
    channels.map(async (ch) => {
      const closestUrl = `https://api.helioviewer.org/v2/getClosestImage/?date=${encodeURIComponent(targetIso)}&sourceId=${ch.sourceId}`;
      const meta = await fetchJsonWithResilience(
        closestUrl,
        (json) => HelioviewerClosestSchema.parse(json),
        options,
      );
      const obsIso = meta.date.includes('T')
        ? meta.date.endsWith('Z')
          ? meta.date
          : `${meta.date}Z`
        : `${meta.date.replace(' ', 'T')}Z`;
      const ageMs = Date.now() - Date.parse(obsIso);
      const isNrt = Number.isFinite(ageMs) && ageMs <= 6 * 3_600_000;
      const previewUrl =
        `https://api.helioviewer.org/v2/takeScreenshot/?date=${encodeURIComponent(obsIso)}` +
        `&imageScale=${ch.imageScale}&layers=${encodeURIComponent(ch.layerSpec)}` +
        `&x0=0&y0=0&width=512&height=512&display=true&watermark=false`;

      return ObservationProductSchema.parse({
        id: `hv:${ch.sourceId}:${meta.id}`,
        providerId: 'helioviewer',
        targetBodyId: 'sun',
        title: `${ch.label} (${obsIso.slice(0, 16)}Z)`,
        missionName: ch.missionName,
        instrumentName: ch.instrumentName,
        spectralBandOrFilter: meta.name,
        wavelengthNmOrRange: ch.wavelength,
        observationTimestampUtc: obsIso,
        publicationTimestampUtc: null,
        retrievalTimestampUtc,
        freshnessExpiresAtUtc: new Date(Date.now() + 900_000).toISOString(),
        processingLevel: 'derived',
        classification: 'observed',
        deliveryStatus: isNrt ? 'near_real_time' : 'recently_published',
        colorInterpretation: ch.colorInterpretation,
        colorDisclosure: ch.colorDisclosure,
        geometryType: 'disk_hemisphere_image',
        spatialResolutionM: null,
        footprint: null,
        previewImageUrl: previewUrl,
        thumbnailImageUrl: previewUrl,
        fullSourceUrl: 'https://helioviewer.org/',
        corsSupportedOnImage: false,
        isCalibratedQuantitative: false,
        limitations: [
          'Earth-line solar disk observation only; solar far-side active regions are unobserved by SDO/SOHO.',
          'PNG quicklook screenshot is intended for visual monitoring; quantitative FITS flux analysis requires Helioviewer JP2/JSOC science data.',
        ],
        provenance: {
          sourceName: 'Helioviewer Project API v2 (NASA SDO / SOHO)',
          sourceUrl: closestUrl,
          attribution: 'NASA SDO / ESA & NASA SOHO / Helioviewer Project',
          datasetIdentifier: String(meta.id),
          retrievalTimeUtc: retrievalTimestampUtc,
          license: 'Public Domain',
        },
      });
    }),
  );

  return results
    .filter((r): r is PromiseFulfilledResult<ObservationProduct> => r.status === 'fulfilled')
    .map((r) => r.value);
}

// ---------- 3. PDS GEOSCIENCES ODE ----------

const OdeProductSchema = z.object({
  pdsid: z.string().optional(),
  Observation_id: z.string().optional(),
  ihid: z.string().optional(),
  iid: z.string().optional(),
  pt: z.string().optional(),
  UTC_start_time: z.string().optional(),
  UTC_stop_time: z.string().optional(),
  Minimum_latitude: z.union([z.string(), z.number()]).optional(),
  Maximum_latitude: z.union([z.string(), z.number()]).optional(),
  Westernmost_longitude: z.union([z.string(), z.number()]).optional(),
  Easternmost_longitude: z.union([z.string(), z.number()]).optional(),
  Map_scale: z.union([z.string(), z.number()]).optional(),
  LabelURL: z.string().optional(),
  ProductURL: z.string().optional(),
  External_url: z.string().optional(),
  Description: z.string().optional(),
});

const OdeResponseSchema = z.object({
  ODEResults: z.object({
    Products: z
      .object({
        Product: z.union([OdeProductSchema, z.array(OdeProductSchema)]).optional(),
      })
      .optional(),
    Error: z.string().optional(),
  }),
});

const ODE_QUERIES: Record<
  'mars' | 'moon' | 'mercury' | 'venus',
  Array<{
    ihid: string;
    iid: string;
    pt: string;
    missionName: string;
    instrumentName: string;
    band: string;
    modalityNote: string;
  }>
> = {
  mars: [
    {
      ihid: 'MRO',
      iid: 'HIRISE',
      pt: 'RDRV11',
      missionName: 'Mars Reconnaissance Orbiter',
      instrumentName: 'HiRISE Optical Camera',
      band: 'RED / IRB (400-1000 nm)',
      modalityNote: 'Sub-metre optical surface imaging with IAU Mars 2000 bounding footprint.',
    },
  ],
  moon: [
    {
      ihid: 'LRO',
      iid: 'DLRE',
      pt: 'GDR_L3',
      missionName: 'Lunar Reconnaissance Orbiter',
      instrumentName: 'Diviner Lunar Radiometer',
      band: 'Thermal IR (7.5-400 um)',
      modalityNote: 'Gridded thermal bolometric brightness & rock abundance map product.',
    },
  ],
  mercury: [
    {
      ihid: 'MESSENGER',
      iid: 'MDIS-NAC',
      pt: 'RTMNAC',
      missionName: 'MESSENGER',
      instrumentName: 'MDIS Narrow Angle Camera',
      band: '748 nm Monochrome / Mosaic Tile',
      modalityNote: 'Calibrated regional map tile in IAU Mercury 2000 coordinates.',
    },
  ],
  venus: [
    {
      ihid: 'MGN',
      iid: 'RDRS',
      pt: 'C1MIDR',
      missionName: 'Magellan',
      instrumentName: 'S-Band SAR Radar',
      band: '12.6 cm S-Band SAR (2.385 GHz)',
      modalityNote: 'Compressed Mosaicked Image Data Record (C1-MIDR) SAR tile.',
    },
  ],
};

function parseFiniteNum(v: string | number | undefined): number | null {
  if (v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function queryOdePlanetaryProducts(
  bodyId: string,
  limit = 4,
  offset = 0,
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const norm = bodyId.toLowerCase() as keyof typeof ODE_QUERIES;
  const specs = ODE_QUERIES[norm];
  if (!specs) return [];

  const safeLimit = Math.max(1, Math.min(10, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  const spec = specs[0]!;
  const url = `https://oderest.rsl.wustl.edu/live2/?target=${norm}&query=product&results=m&ihid=${encodeURIComponent(spec.ihid)}&iid=${encodeURIComponent(spec.iid)}&pt=${encodeURIComponent(spec.pt)}&limit=${safeLimit}&offset=${safeOffset}&output=JSON`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => OdeResponseSchema.parse(json),
    options,
  );
  if (parsed.ODEResults.Error) return [];

  const rawProd = parsed.ODEResults.Products?.Product;
  const arr = Array.isArray(rawProd) ? rawProd : rawProd ? [rawProd] : [];
  const retrievalTimestampUtc = new Date().toISOString();

  return arr.map((item, idx) => {
    const prodId = item.pdsid || item.Observation_id || `${spec.ihid}-${spec.iid}-${idx + 1}`;
    const minLat = parseFiniteNum(item.Minimum_latitude);
    const maxLat = parseFiniteNum(item.Maximum_latitude);
    const minLon = parseFiniteNum(item.Westernmost_longitude);
    const maxLon = parseFiniteNum(item.Easternmost_longitude);
    const mapScale = parseFiniteNum(item.Map_scale);

    const hasFootprint =
      minLat !== null &&
      maxLat !== null &&
      minLon !== null &&
      maxLon !== null &&
      minLat >= -90 &&
      maxLat <= 90;

    const footprint: ObservationFootprint | null = hasFootprint
      ? {
          id: `ode-fp-${norm}-${prodId}`,
          targetBodyId: norm,
          regionName: `${spec.missionName} ${spec.instrumentName} (${prodId})`,
          latMinDeg: Math.min(minLat!, maxLat!),
          latMaxDeg: Math.max(minLat!, maxLat!),
          lonMinDeg: Math.max(-180, Math.min(360, minLon!)),
          lonMaxDeg: Math.max(-180, Math.min(360, maxLon!)),
          spatialResolutionM: mapScale && mapScale > 0 ? mapScale : undefined,
          geometryVerification: 'verified_calibrated_footprint' as const,
        }
      : null;

    const obsUtc = item.UTC_start_time
      ? item.UTC_start_time.endsWith('Z')
        ? item.UTC_start_time
        : `${item.UTC_start_time}Z`
      : null;
    const prodUrl =
      item.ProductURL && item.ProductURL.startsWith('https://')
        ? item.ProductURL
        : `https://oderest.rsl.wustl.edu/live2/?target=${norm}&query=product&results=m&pdsid=${encodeURIComponent(prodId)}&output=JSON`;

    return ObservationProductSchema.parse({
      id: `ode:${norm}:${prodId}`,
      providerId: 'pds-ode',
      targetBodyId: norm,
      title: `${spec.missionName} ${spec.instrumentName} Product ${prodId}`,
      missionName: spec.missionName,
      instrumentName: spec.instrumentName,
      spectralBandOrFilter: spec.band,
      wavelengthNmOrRange: null,
      observationTimestampUtc: obsUtc,
      publicationTimestampUtc: null,
      retrievalTimestampUtc,
      freshnessExpiresAtUtc: null,
      processingLevel: 'calibrated',
      classification: 'observed',
      deliveryStatus: 'historical_observation',
      colorInterpretation:
        norm === 'venus'
          ? 'radar_backscatter'
          : norm === 'moon'
            ? 'infrared_false_colour'
            : 'monochrome_greyscale',
      colorDisclosure: spec.modalityNote,
      geometryType: footprint ? 'regional_footprint' : 'non_georeferenced_preview',
      spatialResolutionM: mapScale && mapScale > 0 ? mapScale : null,
      footprint,
      previewImageUrl: null,
      thumbnailImageUrl: null,
      fullSourceUrl: prodUrl,
      corsSupportedOnImage: true,
      isCalibratedQuantitative: Boolean(footprint && mapScale && mapScale > 0),
      limitations: [
        'Product-level historical PDS archive footprint; map overlay shows spatial coverage footprint and acquisition UTC rather than a global cloud/surface update.',
      ],
      provenance: {
        sourceName: 'Washington University PDS Geosciences ODE',
        sourceUrl: prodUrl,
        attribution: `NASA PDS Geosciences Node / ${spec.missionName}`,
        datasetIdentifier: prodId,
        retrievalTimeUtc: retrievalTimestampUtc,
        license: 'Public Domain',
      },
    });
  });
}

// ---------- 4. PDS RING-MOON SYSTEMS OPUS ----------

const OpusImagesSchema = z.object({
  data: z.array(
    z.object({
      opus_id: z.string().min(1),
      thumb_url: z.string().optional(),
      small_url: z.string().optional(),
      med_url: z.string().optional(),
    }),
  ),
});

const OpusDataSchema = z.object({
  page: z.array(z.array(z.union([z.string(), z.number(), z.null()]))).optional(),
});

const OPUS_PLANETS = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

export async function queryOpusOuterPlanetObservations(
  bodyId: string,
  limit = 4,
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const norm = bodyId.toLowerCase();
  if (!OPUS_PLANETS.has(norm)) return [];
  const planetTitle = norm.charAt(0).toUpperCase() + norm.slice(1);
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit)));

  const imgUrl = `https://opus.pds-rings.seti.org/opus/api/images.json?planet=${encodeURIComponent(planetTitle)}&limit=${safeLimit}`;
  const dataUrl = `https://opus.pds-rings.seti.org/opus/api/data.json?planet=${encodeURIComponent(planetTitle)}&limit=${safeLimit}&cols=opusid,planet,target,mission,instrument,time1,time2`;

  const [imgRes, dataRes] = await Promise.all([
    fetchJsonWithResilience(imgUrl, (json) => OpusImagesSchema.parse(json), options),
    fetchJsonWithResilience(dataUrl, (json) => OpusDataSchema.parse(json), options),
  ]);

  const metaById = new Map<string, (string | number | null)[]>();
  for (const row of dataRes.page ?? []) {
    const id = row[0];
    if (typeof id === 'string') metaById.set(id, row);
  }
  const retrievalTimestampUtc = new Date().toISOString();

  return imgRes.data.map((img) => {
    const row = metaById.get(img.opus_id);
    const targetName = typeof row?.[2] === 'string' && row[2] ? row[2] : planetTitle;
    const missionName =
      typeof row?.[3] === 'string' && row[3] ? row[3] : 'NASA Outer-Planet Archive';
    const instrumentName =
      typeof row?.[4] === 'string' && row[4] ? row[4] : 'Spacecraft/Telescope Imager';
    const rawTime = typeof row?.[5] === 'string' && row[5] ? row[5] : null;
    const obsUtc = rawTime ? (rawTime.endsWith('Z') ? rawTime : `${rawTime}Z`) : null;
    const previewUrl = img.med_url || img.small_url || img.thumb_url || null;

    return ObservationProductSchema.parse({
      id: `opus:${img.opus_id}`,
      providerId: 'pds-opus',
      targetBodyId: norm,
      title: `${missionName} ${targetName} (${img.opus_id})`,
      missionName,
      instrumentName,
      spectralBandOrFilter: 'PDS Ring-Moon Archive Preview',
      wavelengthNmOrRange: null,
      observationTimestampUtc: obsUtc,
      publicationTimestampUtc: null,
      retrievalTimestampUtc,
      freshnessExpiresAtUtc: null,
      processingLevel: 'calibrated',
      classification: 'observed',
      deliveryStatus: 'historical_observation',
      colorInterpretation: 'enhanced_colour',
      colorDisclosure:
        'Historical spacecraft/telescope preview product from PDS Ring-Moon Systems OPUS; browse image contrast/band may be enhanced.',
      geometryType: 'non_georeferenced_preview',
      spatialResolutionM: null,
      footprint: null,
      previewImageUrl: previewUrl,
      thumbnailImageUrl: img.thumb_url || img.small_url || previewUrl,
      fullSourceUrl: `https://opus.pds-rings.seti.org/opus/#/view=detail&detail=${encodeURIComponent(img.opus_id)}`,
      corsSupportedOnImage: true,
      isCalibratedQuantitative: false,
      limitations: [
        'Historical archive frame (Cassini/Voyager/New Horizons/HST); displayed in dedicated viewer rather than stretched globally onto 3D sphere.',
      ],
      provenance: {
        sourceName: 'NASA PDS Ring-Moon Systems Node OPUS',
        sourceUrl: dataUrl,
        attribution: `NASA PDS Ring-Moon Systems Node / ${missionName}`,
        datasetIdentifier: img.opus_id,
        retrievalTimeUtc: retrievalTimestampUtc,
        license: 'Public Domain',
      },
    });
  });
}

// ---------- 5. STScI MAST (HST & JWST MOVING TARGETS) ----------

const MastResponseSchema = z.object({
  status: z.string(),
  data: z
    .array(
      z.object({
        obs_id: z.string().optional(),
        obs_collection: z.string().optional(),
        instrument_name: z.string().optional(),
        filters: z.string().nullable().optional(),
        target_name: z.string().optional(),
        t_min: z.number().nullable().optional(),
        t_max: z.number().nullable().optional(),
        calib_level: z.number().nullable().optional(),
        jpegURL: z.string().nullable().optional(),
        dataRights: z.string().optional(),
      }),
    )
    .default([]),
});

const MAST_TARGETS = new Set(['mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

function mjdToIsoUtc(mjd: number | null | undefined): string | null {
  if (typeof mjd !== 'number' || !Number.isFinite(mjd)) return null;
  const ms = (mjd - 40587) * 86_400_000;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export async function queryMastSolarSystemObservations(
  bodyId: string,
  limit = 4,
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const norm = bodyId.toLowerCase();
  if (!MAST_TARGETS.has(norm)) return [];
  const targetName = norm.toUpperCase();
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit)));

  const mastReq = {
    service: 'Mast.Caom.Filtered',
    format: 'json',
    pagesize: safeLimit,
    page: 1,
    params: {
      columns:
        'obs_id,obs_collection,instrument_name,filters,target_name,t_min,t_max,calib_level,jpegURL,dataRights',
      filters: [
        { paramName: 'target_name', values: [targetName] },
        { paramName: 'obs_collection', values: ['HST', 'JWST'] },
        { paramName: 'dataproduct_type', values: ['image'] },
        { paramName: 'dataRights', values: ['PUBLIC'] },
      ],
    },
  };

  const body = `request=${encodeURIComponent(JSON.stringify(mastReq))}`;
  const parsed = await fetchJsonWithResilience(
    'https://mast.stsci.edu/api/v0/invoke',
    (json) => MastResponseSchema.parse(json),
    {
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(options?.headers ?? {}),
      },
      body,
    },
  );

  const retrievalTimestampUtc = new Date().toISOString();

  return parsed.data
    .filter((row) => (row.dataRights ?? 'PUBLIC').toUpperCase() === 'PUBLIC')
    .slice(0, safeLimit)
    .map((row, idx) => {
      const obsId = row.obs_id || `${targetName}-${idx}`;
      const mission = row.obs_collection || 'HST/JWST';
      const inst = row.instrument_name || 'Space Telescope Imager';
      const flt = row.filters || 'Unspecified filter';
      const obsUtc = mjdToIsoUtc(row.t_min);
      const isIr =
        mission === 'JWST' ||
        (/W|M|N|F\d{3,4}/i.test(flt) && Number(flt.match(/F(\d{3,4})/i)?.[1] ?? '500') >= 750);
      const previewUrl = row.jpegURL
        ? row.jpegURL.startsWith('https://')
          ? row.jpegURL
          : `https://mast.stsci.edu/api/v0.1/Download/file?uri=${encodeURIComponent(row.jpegURL)}`
        : null;

      return ObservationProductSchema.parse({
        id: `mast:${mission.toLowerCase()}:${obsId}`,
        providerId: 'mast-telescopes',
        targetBodyId: norm,
        title: `${mission} ${inst} (${flt}) — ${targetName}`,
        missionName: mission === 'JWST' ? 'James Webb Space Telescope' : 'Hubble Space Telescope',
        instrumentName: inst,
        spectralBandOrFilter: flt,
        wavelengthNmOrRange: null,
        observationTimestampUtc: obsUtc,
        publicationTimestampUtc: null,
        retrievalTimestampUtc,
        freshnessExpiresAtUtc: null,
        processingLevel: row.calib_level && row.calib_level >= 3 ? 'derived' : 'calibrated',
        classification: 'observed',
        deliveryStatus: 'historical_observation',
        colorInterpretation: isIr ? 'infrared_false_colour' : 'enhanced_colour',
        colorDisclosure: isIr
          ? `${mission} infrared/narrowband filter (${flt}): false-colour or intensity rendering, NOT natural human visible colour.`
          : `${mission} optical/UV filter (${flt}) browse product; verify calibration pipelines in MAST before photometry.`,
        geometryType: 'non_georeferenced_preview',
        spatialResolutionM: null,
        footprint: null,
        previewImageUrl: previewUrl,
        thumbnailImageUrl: previewUrl,
        fullSourceUrl: `https://mast.stsci.edu/portal/Mashup/Clients/Mast/Portal.html?searchQuery=${encodeURIComponent(obsId)}`,
        corsSupportedOnImage: false,
        isCalibratedQuantitative: false,
        limitations: [
          'Public MAST CAOM image preview only (embargoed/exclusive observations excluded).',
          'Moving-target disk orientation varies by observation epoch and is displayed in dedicated viewer.',
        ],
        provenance: {
          sourceName: 'STScI Mikulski Archive for Space Telescopes (MAST)',
          sourceUrl: 'https://mast.stsci.edu/',
          attribution: `NASA / ESA / CSA / STScI (${mission})`,
          datasetIdentifier: obsId,
          retrievalTimeUtc: retrievalTimestampUtc,
          license: 'Public Domain (MAST Public Data)',
        },
      });
    });
}

// ---------- 6. OFFICIAL NASA MARS ROVER PUBLIC FEEDS ----------

const MarsRoverFeedSchema = z.object({
  images: z
    .array(
      z.object({
        imageid: z.string().optional(),
        sol: z.number().optional(),
        date_taken_utc: z.string().optional(),
        date_received: z.string().optional(),
        title: z.string().optional(),
        caption: z.string().optional(),
        camera: z
          .object({
            instrument: z.string().optional(),
            filter_name: z.string().optional(),
          })
          .optional(),
        image_files: z
          .object({
            small: z.string().optional(),
            medium: z.string().optional(),
            large: z.string().optional(),
          })
          .optional(),
        link: z.string().optional(),
      }),
    )
    .default([]),
});

export async function queryMarsRoverObservations(
  rover: 'perseverance' | 'curiosity' = 'perseverance',
  limit = 4,
  options?: ResilientFetchOptions,
): Promise<ObservationProduct[]> {
  const category = rover === 'perseverance' ? 'mars2020' : 'msl';
  const missionName = rover === 'perseverance' ? 'Mars 2020 Perseverance' : 'MSL Curiosity';
  const safeNum = Math.max(1, Math.min(10, Math.floor(limit)));
  const url = `https://mars.nasa.gov/rss/api/?feed=raw_images&category=${category}&feedtype=json&num=${safeNum}`;

  const parsed = await fetchJsonWithResilience(
    url,
    (json) => MarsRoverFeedSchema.parse(json),
    options,
  );
  const retrievalTimestampUtc = new Date().toISOString();

  return parsed.images.slice(0, safeNum).map((img, idx) => {
    const rawId = img.imageid || `${category}-sol${img.sol ?? 'x'}-${idx}`;
    const preview =
      img.image_files?.medium || img.image_files?.large || img.image_files?.small || null;
    const thumb = img.image_files?.small || preview;
    const rawUtc = img.date_taken_utc || null;
    const obsUtc = rawUtc ? (rawUtc.endsWith('Z') ? rawUtc : `${rawUtc}Z`) : null;
    const pubUtc = img.date_received
      ? img.date_received.endsWith('Z')
        ? img.date_received
        : `${img.date_received}Z`
      : null;

    return ObservationProductSchema.parse({
      id: `rover:${category}:${rawId}`,
      providerId: 'nasa-mars-rovers',
      targetBodyId: 'mars',
      title: `${missionName} Sol ${img.sol ?? '?'} — ${img.camera?.instrument ?? 'Camera'}`,
      missionName,
      instrumentName: img.camera?.instrument ?? 'Surface Camera',
      spectralBandOrFilter: img.camera?.filter_name || 'Raw Engineering/Science Frame',
      wavelengthNmOrRange: 'Visible RGB / Monochrome',
      observationTimestampUtc: obsUtc,
      publicationTimestampUtc: pubUtc,
      retrievalTimestampUtc,
      freshnessExpiresAtUtc: new Date(Date.now() + 3_600_000).toISOString(),
      processingLevel: 'raw',
      classification: 'observed',
      deliveryStatus: 'recently_published',
      colorInterpretation: 'natural_human_visible',
      colorDisclosure:
        'Unprocessed or quickly stretched rover raw camera downlink; radiance/white-balance calibration requires PDS RDR products.',
      geometryType: 'in_situ_surface_frame',
      spatialResolutionM: null,
      footprint: {
        id: `mars-rover-site-${category}`,
        targetBodyId: 'mars',
        regionName:
          rover === 'perseverance' ? 'Jezero Crater Landing Region' : 'Gale Crater Landing Region',
        latMinDeg: rover === 'perseverance' ? 18.2 : -4.8,
        latMaxDeg: rover === 'perseverance' ? 18.6 : -4.4,
        lonMinDeg: rover === 'perseverance' ? 77.3 : 137.2,
        lonMaxDeg: rover === 'perseverance' ? 77.7 : 137.6,
        geometryVerification: 'nominal_site_region' as const,
      },
      previewImageUrl: preview && preview.startsWith('https://') ? preview : null,
      thumbnailImageUrl: thumb && thumb.startsWith('https://') ? thumb : null,
      fullSourceUrl:
        img.link && img.link.startsWith('https://')
          ? img.link
          : `https://mars.nasa.gov/${category}/multimedia/raw-images/`,
      corsSupportedOnImage: true,
      isCalibratedQuantitative: false,
      limitations: [
        'Raw rover frame downlinked during active or intermittent DSN pass; not radiometrically calibrated.',
      ],
      provenance: {
        sourceName: `NASA ${missionName} Public Raw Images API`,
        sourceUrl: url,
        attribution: 'NASA / JPL-Caltech',
        datasetIdentifier: rawId,
        publicationDate: pubUtc ?? undefined,
        retrievalTimeUtc: retrievalTimestampUtc,
        license: 'Public Domain',
      },
    });
  });
}

// ---------- 7. UNIFIED BODY OBSERVATION ORCHESTRATOR ----------

export interface BodyObservationsResponse {
  bodyId: string;
  observations: ObservationProduct[];
  providerErrors: Array<{ providerId: string; message: string }>;
  retrievedAtUtc: string;
}

export async function fetchBodyObservations(
  bodyId: string,
  params: { dateUtc?: string; sourceId?: number; limit?: number } = {},
  options?: ResilientFetchOptions,
): Promise<BodyObservationsResponse> {
  const norm = bodyId.toLowerCase();
  const limit = Math.max(1, Math.min(12, params.limit ?? 6));
  const tasks: Array<{ providerId: string; run: () => Promise<ObservationProduct[]> }> = [];

  if (norm === 'sun') {
    tasks.push({
      providerId: 'helioviewer',
      run: () =>
        queryHelioviewerSolarObservations(
          { dateUtc: params.dateUtc, sourceId: params.sourceId },
          options,
        ),
    });
  } else if (norm === 'earth') {
    tasks.push({
      providerId: 'nasa-epic',
      run: () => queryEpicEarthObservations(params.dateUtc?.slice(0, 10), limit, options),
    });
  } else if (norm === 'mars') {
    tasks.push(
      {
        providerId: 'nasa-mars-rovers',
        run: () => queryMarsRoverObservations('perseverance', Math.ceil(limit / 2), options),
      },
      {
        providerId: 'pds-ode',
        run: () => queryOdePlanetaryProducts('mars', 3, 0, options),
      },
      {
        providerId: 'mast-telescopes',
        run: () => queryMastSolarSystemObservations('mars', 2, options),
      },
    );
  } else if (norm === 'moon' || norm === 'mercury' || norm === 'venus') {
    tasks.push({
      providerId: 'pds-ode',
      run: () => queryOdePlanetaryProducts(norm, limit, 0, options),
    });
  } else if (OPUS_PLANETS.has(norm)) {
    tasks.push(
      {
        providerId: 'pds-opus',
        run: () => queryOpusOuterPlanetObservations(norm, Math.ceil(limit / 2), options),
      },
      {
        providerId: 'mast-telescopes',
        run: () => queryMastSolarSystemObservations(norm, Math.ceil(limit / 2), options),
      },
    );
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const observations: ObservationProduct[] = [];
  const providerErrors: Array<{ providerId: string; message: string }> = [];

  settled.forEach((res, idx) => {
    const prov = tasks[idx]!.providerId;
    if (res.status === 'fulfilled') {
      observations.push(...res.value);
    } else {
      providerErrors.push({
        providerId: prov,
        message: res.reason instanceof Error ? res.reason.message : 'Upstream archive unavailable',
      });
    }
  });

  // Order newest observed timestamps first when available
  observations.sort((a, b) => {
    const ta = a.observationTimestampUtc ? Date.parse(a.observationTimestampUtc) : 0;
    const tb = b.observationTimestampUtc ? Date.parse(b.observationTimestampUtc) : 0;
    return tb - ta;
  });

  return {
    bodyId: norm,
    observations: observations.slice(0, limit * 2),
    providerErrors,
    retrievedAtUtc: new Date().toISOString(),
  };
}
