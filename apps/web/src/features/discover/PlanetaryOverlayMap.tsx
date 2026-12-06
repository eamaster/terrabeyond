import { useEffect, useRef } from 'react';
import OLMap from 'ol/Map.js';
import View from 'ol/View.js';
import ImageLayer from 'ol/layer/Image.js';
import ImageStatic from 'ol/source/ImageStatic.js';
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
import 'ol/ol.css';
import { requireCelestialBody } from '@terrabeyond/domain';
import type { CellGapStatus, KnowledgeGapCell } from '@terrabeyond/observation';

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

export default function PlanetaryOverlayMap({
  bodyId,
  cells,
  showGapGrid,
  overlayRegions,
  showOverlayRegions,
  onSelectCell,
}: {
  bodyId: string;
  cells: KnowledgeGapCell[];
  showGapGrid: boolean;
  overlayRegions: OverlayRegionMarker[];
  showOverlayRegions: boolean;
  onSelectCell: (cell: KnowledgeGapCell) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const gapSourceRef = useRef(new VectorSource());
  const overlaySourceRef = useRef(new VectorSource());
  const baseLayerRef = useRef<ImageLayer<ImageStatic> | null>(null);

  const body = requireCelestialBody(bodyId);
  const mapImageUrl =
    body.rendering.alternateSurfaceTexturePath ?? body.rendering.overviewTexturePath;
  const initialMapUrlRef = useRef(mapImageUrl);
  const onSelectCellRef = useRef(onSelectCell);

  useEffect(() => {
    onSelectCellRef.current = onSelectCell;
  }, [onSelectCell]);

  useEffect(() => {
    if (!containerRef.current) return;
    const baseLayer = new ImageLayer({
      source: new ImageStatic({
        url: initialMapUrlRef.current,
        imageExtent: [-180, -90, 180, 90],
        projection: 'EPSG:4326',
      }),
    });
    baseLayerRef.current = baseLayer;

    const gapLayer = new VectorLayer({ source: gapSourceRef.current });
    const overlayLayer = new VectorLayer({ source: overlaySourceRef.current });

    const map = new OLMap({
      target: containerRef.current,
      layers: [baseLayer, gapLayer, overlayLayer],
      view: new View({
        projection: 'EPSG:4326',
        center: [0, 0],
        zoom: 1.1,
        minZoom: 1,
        maxZoom: 6,
        extent: [-180, -90, 180, 90],
      }),
    });

    map.on('singleclick', (evt) => {
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f) => f);
      const cell = hit?.get('gapCell') as KnowledgeGapCell | undefined;
      if (cell) onSelectCellRef.current(cell);
    });

    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, []);

  // Update base texture when selected body changes
  useEffect(() => {
    if (!baseLayerRef.current) return;
    baseLayerRef.current.setSource(
      new ImageStatic({
        url: mapImageUrl,
        imageExtent: [-180, -90, 180, 90],
        projection: 'EPSG:4326',
      }),
    );
  }, [mapImageUrl]);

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
    <div
      ref={containerRef}
      className="h-72 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950 sm:h-80 dark:border-slate-800"
      aria-label={`Equirectangular planetary map for ${body.name}`}
      data-testid="discover-openlayers-map"
    />
  );
}
