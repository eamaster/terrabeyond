import { useEffect, useMemo, useRef, useState } from 'react';
import OLMap from 'ol/Map.js';
import View from 'ol/View.js';
import ImageLayer from 'ol/layer/Image.js';
import ImageStatic from 'ol/source/ImageStatic.js';
import TileLayer from 'ol/layer/Tile.js';
import WMTS from 'ol/source/WMTS.js';
import WMTSTileGrid from 'ol/tilegrid/WMTS.js';
import TileWMS from 'ol/source/TileWMS.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import { Polygon } from 'ol/geom.js';
import Point from 'ol/geom/Point.js';
import Style from 'ol/style/Style.js';
import Fill from 'ol/style/Fill.js';
import Stroke from 'ol/style/Stroke.js';
import CircleStyle from 'ol/style/Circle.js';
import TextStyle from 'ol/style/Text.js';
import Projection from 'ol/proj/Projection.js';
import { addEquivalentProjections, addProjection, get as getProjection } from 'ol/proj.js';
import 'ol/ol.css';
import {
  PLANETARY_REFERENCE_FRAMES,
  getLayersForBody,
  getReferenceFrameForBody,
  getTileMatrixDefinition,
  requireCelestialBody,
  type ObservationFootprint,
  type PlanetaryLayer,
} from '@terrabeyond/domain';
import type { CellGapStatus, KnowledgeGapCell } from '@terrabeyond/observation';
import {
  computeBodyCoordinateTuple,
  normalizeFootprintAntimeridian,
  type GeodeticCoordinatePair,
} from '@terrabeyond/visualisation';
import { ClassificationBadge, FreshnessBadge } from '@terrabeyond/ui';
import { resolvePublicAssetUrl } from '../../services/assetUrl.js';

export interface OverlayRegionMarker {
  name: string;
  lat: number;
  lon: number;
  radiusDeg: number;
  intensity: number;
  summary: string;
  datasetId: string;
}

const GAP_FILL_COLORS: Record<CellGapStatus, string> = {
  well_covered_multi_modal: 'rgba(16, 185, 129, 0.16)',
  resolution_or_modality_gap: 'rgba(56, 189, 248, 0.22)',
  conflicting_evidence: 'rgba(245, 158, 11, 0.30)',
  unsearched_archive_uncertainty: 'rgba(148, 163, 184, 0.25)',
  confirmed_coverage_limitation: 'rgba(239, 68, 68, 0.28)',
};

const DEFAULT_CONTEXTUAL_IMAGERY_DATE = new Date(Date.now() - 2 * 86_400_000)
  .toISOString()
  .slice(0, 10);

let registeredPlanetaryProjections = false;

function ensurePlanetaryProjectionsRegistered() {
  if (registeredPlanetaryProjections) return;
  const epsg4326 = getProjection('EPSG:4326');
  const degProjections: Projection[] = [];
  if (epsg4326) degProjections.push(epsg4326);

  for (const frame of PLANETARY_REFERENCE_FRAMES) {
    if (frame.crsCode === 'EPSG:4326' || getProjection(frame.crsCode)) continue;
    const proj = new Projection({
      code: frame.crsCode,
      units: 'degrees',
      extent: [-180, -90, 180, 90],
      global: true,
      worldExtent: [-180, -90, 180, 90],
      axisOrientation: 'neu',
    });
    addProjection(proj);
    degProjections.push(proj);
  }
  if (degProjections.length > 1) {
    addEquivalentProjections(degProjections);
  }
  registeredPlanetaryProjections = true;
}

function buildRestWmtsTemplate(
  layer: PlanetaryLayer,
  dateStr: string,
  matrixSetId: string,
): string {
  return layer.urlTemplate
    .replace('{Time}', dateStr)
    .replace('{TIME}', dateStr)
    .replace('{TileMatrixSet}', matrixSetId);
}

/**
 * Reusable OpenLayers layer factory (§13) consumed across Observe Scientific Map
 * and Discover Knowledge-Gap overlays. Zero separate per-provider implementations.
 */
function createOpenLayersScientificLayer(
  layerDef: PlanetaryLayer,
  dateStr: string,
  opacity: number,
  isOnline: boolean,
  onTileLoadError: () => void,
  onTileLoadSuccess: () => void,
): TileLayer<WMTS | TileWMS> | ImageLayer<ImageStatic> {
  if (!isOnline || layerDef.capabilities.sourceFormat === 'static_webp') {
    const imgUrl =
      layerDef.capabilities.sourceFormat === 'static_webp'
        ? resolvePublicAssetUrl(layerDef.urlTemplate)
        : resolvePublicAssetUrl(
            requireCelestialBody(layerDef.targetBodyId).rendering.overviewTexturePath,
          );

    return new ImageLayer({
      opacity,
      source: new ImageStatic({
        url: imgUrl,
        imageExtent: [-180, -90, 180, 90],
        projection: layerDef.crs || 'EPSG:4326',
      }),
    });
  }

  if (layerDef.capabilities.sourceFormat === 'wmts' && layerDef.tileMatrixDefinitionId) {
    const matrix = getTileMatrixDefinition(layerDef.tileMatrixDefinitionId);
    if (matrix) {
      const resolutions = matrix.levels.map((l) => l.resolutionDegPerPx);
      const matrixIds = matrix.levels.map((l) => String(l.zoom));
      const tileSizes = matrix.levels.map(
        (l) => [l.tileWidthPx, l.tileHeightPx] as [number, number],
      );
      const tileGrid = new WMTSTileGrid({
        origin: [matrix.topLeftLonDeg, matrix.topLeftLatDeg],
        extent: [-180, -90, 180, 90],
        resolutions,
        matrixIds,
        tileSizes,
      });

      const template = buildRestWmtsTemplate(
        layerDef,
        dateStr ||
          layerDef.timeDimension.defaultDateStr ||
          new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
        matrix.matrixSetId,
      );
      const source = new WMTS({
        url: template,
        layer: layerDef.scientificProductId,
        matrixSet: matrix.matrixSetId,
        format: layerDef.imageMimeType,
        style: 'default',
        requestEncoding: 'REST',
        projection: matrix.crs || 'EPSG:4326',
        tileGrid,
        wrapX: false,
        crossOrigin: layerDef.capabilities.corsSupported ? 'anonymous' : undefined,
      });
      source.on('tileloaderror', onTileLoadError);
      source.on('tileloadend', onTileLoadSuccess);
      return new TileLayer({ opacity, source });
    }
  }

  if (layerDef.capabilities.sourceFormat === 'wms' && layerDef.wmsParams) {
    const source = new TileWMS({
      url: layerDef.urlTemplate,
      params: {
        LAYERS: layerDef.wmsParams.layers,
        VERSION: layerDef.wmsParams.version,
        STYLES: layerDef.wmsParams.styles,
        FORMAT: layerDef.wmsParams.format,
      },
      projection: layerDef.wmsParams.crsValue || 'EPSG:4326',
      wrapX: false,
      crossOrigin: layerDef.capabilities.corsSupported ? 'anonymous' : undefined,
    });
    source.on('tileloaderror', onTileLoadError);
    source.on('tileloadend', onTileLoadSuccess);
    return new TileLayer({ opacity, source });
  }

  const fallbackPath = requireCelestialBody(layerDef.targetBodyId).rendering.overviewTexturePath;
  return new ImageLayer({
    opacity,
    source: new ImageStatic({
      url: resolvePublicAssetUrl(fallbackPath),
      imageExtent: [-180, -90, 180, 90],
      projection: 'EPSG:4326',
    }),
  });
}

export default function PlanetaryOverlayMap({
  bodyId,
  cells,
  showGapGrid,
  overlayRegions,
  showOverlayRegions,
  onSelectCell,
  observationFootprints = [],
  activeLayerId,
  overlayLayerId = null,
  overlayOpacity = 0.72,
  dateStr = DEFAULT_CONTEXTUAL_IMAGERY_DATE,
  isOnline = true,
  heightClassName = 'h-72 sm:h-80',
}: {
  bodyId: string;
  cells: KnowledgeGapCell[];
  showGapGrid: boolean;
  overlayRegions: OverlayRegionMarker[];
  showOverlayRegions: boolean;
  onSelectCell: (cell: KnowledgeGapCell) => void;
  observationFootprints?: ObservationFootprint[];
  activeLayerId?: string;
  overlayLayerId?: string | null;
  overlayOpacity?: number;
  dateStr?: string;
  isOnline?: boolean;
  heightClassName?: string;
}) {
  ensurePlanetaryProjectionsRegistered();

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const gapSourceRef = useRef(new VectorSource());
  const footprintSourceRef = useRef(new VectorSource());
  const overlaySourceRef = useRef(new VectorSource());
  const baseLayerContainerRef = useRef<TileLayer<WMTS | TileWMS> | ImageLayer<ImageStatic> | null>(
    null,
  );
  const thematicLayerContainerRef = useRef<
    TileLayer<WMTS | TileWMS> | ImageLayer<ImageStatic> | null
  >(null);

  const body = requireCelestialBody(bodyId);
  const bodyLayers = useMemo(() => getLayersForBody(bodyId), [bodyId]);
  const refFrame = useMemo(() => getReferenceFrameForBody(bodyId), [bodyId]);

  const [layerSelection, setLayerSelection] = useState<{
    bodyId: string;
    baseId: string;
    overlayId: string;
  } | null>(null);
  const [localOpacity, setLocalOpacity] = useState<number>(overlayOpacity);
  const [localDateStr, setLocalDateStr] = useState<string>(dateStr);
  const [tileStatus, setTileStatus] = useState<{
    layerKey: string;
    errors: number;
    fallback: boolean;
  }>({ layerKey: '', errors: 0, fallback: false });
  const [cursorCoord, setCursorCoord] = useState<GeodeticCoordinatePair | null>(null);

  const defaultBaseId =
    (activeLayerId && bodyLayers.some((l) => l.id === activeLayerId) && activeLayerId) ||
    bodyLayers[0]?.id ||
    '';

  const selectedBaseId =
    layerSelection &&
    layerSelection.bodyId === bodyId &&
    bodyLayers.some((l) => l.id === layerSelection.baseId)
      ? layerSelection.baseId
      : defaultBaseId;

  const selectedOverlayId =
    layerSelection && layerSelection.bodyId === bodyId
      ? layerSelection.overlayId
      : (overlayLayerId ?? '');

  const activeLayerKey = `${bodyId}:${selectedBaseId}:${selectedOverlayId}:${localDateStr}`;
  const tileErrors = tileStatus.layerKey === activeLayerKey ? tileStatus.errors : 0;
  const forcedOfflineFallback =
    tileStatus.layerKey === activeLayerKey ? tileStatus.fallback : false;

  const effectiveBaseLayer = useMemo(() => {
    if (forcedOfflineFallback) {
      return (
        bodyLayers.find((l) => l.capabilities.sourceFormat === 'static_webp') ?? bodyLayers[0]!
      );
    }
    return bodyLayers.find((l) => l.id === selectedBaseId) ?? bodyLayers[0]!;
  }, [bodyLayers, selectedBaseId, forcedOfflineFallback]);

  const effectiveOverlayLayer = useMemo(
    () => (selectedOverlayId ? (bodyLayers.find((l) => l.id === selectedOverlayId) ?? null) : null),
    [bodyLayers, selectedOverlayId],
  );

  const onSelectCellRef = useRef(onSelectCell);
  const bodyIdRef = useRef(bodyId);
  const activeLayerKeyRef = useRef(activeLayerKey);
  useEffect(() => {
    onSelectCellRef.current = onSelectCell;
    bodyIdRef.current = bodyId;
    activeLayerKeyRef.current = activeLayerKey;
  }, [onSelectCell, bodyId, activeLayerKey]);

  // Mount OpenLayers map once
  useEffect(() => {
    if (!containerRef.current) return;
    const gapLayer = new VectorLayer({ source: gapSourceRef.current, zIndex: 10 });
    const fpLayer = new VectorLayer({ source: footprintSourceRef.current, zIndex: 11 });
    const regionLayer = new VectorLayer({ source: overlaySourceRef.current, zIndex: 12 });

    const map = new OLMap({
      target: containerRef.current,
      layers: [gapLayer, fpLayer, regionLayer],
      view: new View({
        projection: 'EPSG:4326',
        center: [0, 0],
        zoom: 1.1,
        minZoom: 0,
        maxZoom: 8,
        extent: [-180, -90, 180, 90],
      }),
    });

    map.on('singleclick', (evt) => {
      const lon = evt.coordinate[0];
      const lat = evt.coordinate[1];
      if (
        typeof lat === 'number' &&
        typeof lon === 'number' &&
        Number.isFinite(lat) &&
        Number.isFinite(lon)
      ) {
        setCursorCoord(computeBodyCoordinateTuple(bodyIdRef.current, lat, lon));
      }
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f) => f);
      const cell = hit?.get('gapCell') as KnowledgeGapCell | undefined;
      if (cell) onSelectCellRef.current(cell);
    });

    map.on('pointermove', (evt) => {
      const lon = evt.coordinate[0];
      const lat = evt.coordinate[1];
      if (
        typeof lat === 'number' &&
        typeof lon === 'number' &&
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90
      ) {
        setCursorCoord(computeBodyCoordinateTuple(bodyIdRef.current, lat, lon));
      }
    });

    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, []);

  // Rebuild base scientific layer whenever selected layer/date/online changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !effectiveBaseLayer) return;
    if (baseLayerContainerRef.current) {
      map.removeLayer(baseLayerContainerRef.current);
    }
    const nextLayer = createOpenLayersScientificLayer(
      effectiveBaseLayer,
      localDateStr,
      1,
      isOnline,
      () =>
        setTileStatus((prev) => {
          const k = activeLayerKeyRef.current;
          return {
            layerKey: k,
            errors: prev.layerKey === k ? prev.errors + 1 : 1,
            fallback: prev.layerKey === k ? prev.fallback : false,
          };
        }),
      () =>
        setTileStatus((prev) => {
          const k = activeLayerKeyRef.current;
          return {
            layerKey: k,
            errors: 0,
            fallback: prev.layerKey === k ? prev.fallback : false,
          };
        }),
    );
    nextLayer.setZIndex(1);
    map.addLayer(nextLayer);
    baseLayerContainerRef.current = nextLayer;
  }, [effectiveBaseLayer, localDateStr, isOnline]);

  // Rebuild optional translucent thematic overlay layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (thematicLayerContainerRef.current) {
      map.removeLayer(thematicLayerContainerRef.current);
      thematicLayerContainerRef.current = null;
    }
    if (!effectiveOverlayLayer) return;
    const overlayLayer = createOpenLayersScientificLayer(
      effectiveOverlayLayer,
      localDateStr,
      localOpacity,
      isOnline,
      () =>
        setTileStatus((prev) => {
          const k = activeLayerKeyRef.current;
          return {
            layerKey: k,
            errors: prev.layerKey === k ? prev.errors + 1 : 1,
            fallback: prev.layerKey === k ? prev.fallback : false,
          };
        }),
      () => {},
    );
    overlayLayer.setZIndex(2);
    map.addLayer(overlayLayer);
    thematicLayerContainerRef.current = overlayLayer;
  }, [effectiveOverlayLayer, localDateStr, localOpacity, isOnline]);

  useEffect(() => {
    if (thematicLayerContainerRef.current) {
      thematicLayerContainerRef.current.setOpacity(localOpacity);
    }
  }, [localOpacity]);

  // Update Knowledge-Gap grid cells
  useEffect(() => {
    const src = gapSourceRef.current;
    src.clear();
    if (!showGapGrid) return;

    for (const cell of cells) {
      const poly = new Polygon([
        [
          [cell.lonMinDeg, cell.latMinDeg],
          [cell.lonMaxDeg, cell.latMinDeg],
          [cell.lonMaxDeg, cell.latMaxDeg],
          [cell.lonMinDeg, cell.latMaxDeg],
          [cell.lonMinDeg, cell.latMinDeg],
        ],
      ]);
      const feature = new Feature({ geometry: poly });
      feature.set('gapCell', cell);
      feature.setStyle(
        new Style({
          fill: new Fill({ color: GAP_FILL_COLORS[cell.status] }),
          stroke: new Stroke({ color: 'rgba(226, 232, 240, 0.35)', width: 1 }),
        }),
      );
      src.addFeature(feature);
    }
  }, [cells, showGapGrid]);

  // Render verified observation footprints (with antimeridian splitting)
  useEffect(() => {
    const src = footprintSourceRef.current;
    src.clear();
    for (const fp of observationFootprints) {
      const segs = normalizeFootprintAntimeridian(fp);
      for (const s of segs) {
        const poly = new Polygon([
          [
            [s.lonMinDeg, s.latMinDeg],
            [s.lonMaxDeg, s.latMinDeg],
            [s.lonMaxDeg, s.latMaxDeg],
            [s.lonMinDeg, s.latMaxDeg],
            [s.lonMinDeg, s.latMinDeg],
          ],
        ]);
        const feat = new Feature({ geometry: poly });
        feat.setStyle(
          new Style({
            fill: new Fill({ color: 'rgba(251, 191, 36, 0.14)' }),
            stroke: new Stroke({ color: '#f59e0b', width: 2 }),
          }),
        );
        src.addFeature(feat);
      }
    }
  }, [observationFootprints]);

  // Update Scientific Region markers
  useEffect(() => {
    const src = overlaySourceRef.current;
    src.clear();
    if (!showOverlayRegions) return;

    for (const reg of overlayRegions) {
      const feature = new Feature({ geometry: new Point([reg.lon, reg.lat]) });
      feature.setStyle(
        new Style({
          image: new CircleStyle({
            radius: 7,
            fill: new Fill({ color: 'rgba(56, 189, 248, 0.9)' }),
            stroke: new Stroke({ color: '#0f172a', width: 2 }),
          }),
          text: new TextStyle({
            text: reg.name,
            offsetY: -14,
            font: '600 11px Inter, sans-serif',
            fill: new Fill({ color: '#f8fafc' }),
            stroke: new Stroke({ color: '#020617', width: 3 }),
          }),
        }),
      );
      src.addFeature(feature);
    }
  }, [overlayRegions, showOverlayRegions]);

  return (
    <div className="flex flex-col gap-2" data-testid="planetary-map-wrapper">
      {/* Unified Layer & Coordinate Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`map-base-${bodyId}`}>
            Base scientific map layer
          </label>
          <select
            id={`map-base-${bodyId}`}
            value={effectiveBaseLayer?.id ?? ''}
            onChange={(e) => {
              const nextBase = e.target.value;
              setLayerSelection({ bodyId, baseId: nextBase, overlayId: selectedOverlayId });
              setTileStatus({
                layerKey: `${bodyId}:${nextBase}:${selectedOverlayId}:${localDateStr}`,
                errors: 0,
                fallback: false,
              });
            }}
            data-testid="map-base-layer-select"
            className="max-w-[260px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            {bodyLayers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>

          {bodyLayers.length > 1 ? (
            <>
              <label className="sr-only" htmlFor={`map-overlay-${bodyId}`}>
                Optional overlay layer
              </label>
              <select
                id={`map-overlay-${bodyId}`}
                value={selectedOverlayId}
                onChange={(e) =>
                  setLayerSelection({ bodyId, baseId: selectedBaseId, overlayId: e.target.value })
                }
                data-testid="map-overlay-layer-select"
                className="max-w-[220px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="">Overlay: None</option>
                {bodyLayers
                  .filter((l) => l.id !== effectiveBaseLayer?.id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      Overlay: {l.title}
                    </option>
                  ))}
              </select>
            </>
          ) : null}

          {effectiveOverlayLayer ? (
            <label className="flex items-center gap-1.5 text-[11px]">
              <span>Opacity {Math.round(localOpacity * 100)}%</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={localOpacity}
                onChange={(e) => setLocalOpacity(Number(e.target.value))}
                data-testid="map-overlay-opacity"
                className="w-20 accent-sky-500"
              />
            </label>
          ) : null}

          {effectiveBaseLayer?.timeDimension.isTimeVarying ||
          effectiveOverlayLayer?.timeDimension.isTimeVarying ? (
            <label className="flex items-center gap-1 text-[11px]">
              <span>Imagery UTC:</span>
              <input
                type="date"
                min={effectiveBaseLayer?.timeDimension.startUtc?.slice(0, 10) ?? '2000-02-24'}
                max="2026-12-06"
                value={localDateStr}
                onChange={(e) => setLocalDateStr(e.target.value)}
                data-testid="map-layer-date-input"
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
          ) : null}
        </div>

        {effectiveBaseLayer ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <ClassificationBadge classification={effectiveBaseLayer.classification} />
            <FreshnessBadge
              status={
                isOnline && !forcedOfflineFallback
                  ? effectiveBaseLayer.deliveryStatus
                  : 'reference_texture'
              }
            />
          </div>
        ) : null}
      </div>

      {tileErrors > 2 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-800 dark:text-amber-200"
        >
          <span>
            Some upstream scientific map tiles returned missing-coverage or network errors (
            {tileErrors}). Missing tiles are left blank rather than interpolated.
          </span>
          <button
            type="button"
            onClick={() =>
              setTileStatus((prev) => ({
                layerKey: activeLayerKey,
                errors: prev.layerKey === activeLayerKey ? prev.errors : 0,
                fallback: true,
              }))
            }
            className="rounded border border-amber-500/60 px-2 py-0.5 font-semibold"
          >
            Switch to Bundled Reference Mosaic
          </button>
        </div>
      ) : null}

      {/* OpenLayers Canvas Viewport */}
      <div
        className={`${heightClassName} w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950 dark:border-slate-800`}
        aria-label={`Scientific map for ${body.name} in ${refFrame?.bodyFixedFrame ?? effectiveBaseLayer?.crs}`}
        data-testid="discover-openlayers-map"
      >
        <div ref={containerRef} className="h-full w-full" />
      </div>

      {/* Legend, Reference Frame & Planetary Coordinate Telemetry */}
      {effectiveBaseLayer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          <div className="space-y-0.5">
            <div>
              <strong>Frame:</strong>{' '}
              <span className="font-mono">{refFrame?.crsCode ?? effectiveBaseLayer.crs}</span> (
              {refFrame?.latitudeConvention ?? 'planetocentric'} lat,{' '}
              {refFrame?.longitudeConvention ?? 'east_180'}, R=
              {refFrame?.equatorialRadiusKm.toLocaleString()} km) •{' '}
              {effectiveBaseLayer.spatialResolutionDescription}
            </div>
            <div>{effectiveBaseLayer.legendSummary}</div>
          </div>
          {cursorCoord ? (
            <div className="font-mono text-[10px] text-sky-700 dark:text-sky-300">
              Lat(centric) {cursorCoord.planetocentricLatDeg.toFixed(2)}° | Lat(graphic){' '}
              {cursorCoord.planetographicLatDeg.toFixed(2)}° | Lon{' '}
              {cursorCoord.lonEast180Deg.toFixed(2)}°E ({cursorCoord.lonEast360Deg.toFixed(2)}°/360)
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
