import { useEffect, useMemo, useState } from 'react';
import { ALL_CELESTIAL_BODIES, PRIMARY_SOLAR_SYSTEM_IDS, type Vector3 } from '@terrabeyond/domain';
import { computeBodyEphemeris, sampleOrbitalPathEclipticAu } from '@terrabeyond/astronomy';
import { overviewRadiusFromAu, type ScaleMode } from '@terrabeyond/visualisation';
import { simulationClock } from '../../state/simulationClock.js';

function toSvgXY(ecl: Vector3, scaleMode: ScaleMode): [number, number] {
  const r = Math.hypot(ecl.x, ecl.y);
  if (r === 0) return [0, 0];
  const scaled = scaleMode === 'physical_distance' ? r * 8.5 : overviewRadiusFromAu(r) * 7.8;
  const f = scaled / r;
  return [ecl.x * f, -ecl.y * f];
}

export function Observatory2DFallback({
  selectedBodyId,
  onSelectBody,
  scaleMode,
  showOrbits,
  showLabels,
  trajectoryAu,
  webglUnavailableReason,
}: {
  selectedBodyId: string;
  onSelectBody: (id: string) => void;
  scaleMode: ScaleMode;
  showOrbits: boolean;
  showLabels: boolean;
  trajectoryAu?: Vector3[];
  webglUnavailableReason?: string | null;
}) {
  const [epochMs, setEpochMs] = useState(() => simulationClock.getEpochMs());
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (simulationClock.isPlaying()) {
        simulationClock.advanceFrame(dt);
        setEpochMs(simulationClock.getEpochMs());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const unsub = simulationClock.subscribe(() => setEpochMs(simulationClock.getEpochMs()));
    return () => {
      cancelAnimationFrame(raf);
      unsub();
    };
  }, []);

  const epochDate = useMemo(() => new Date(epochMs), [epochMs]);
  const epochDayKey = epochDate.toISOString().slice(0, 10);

  const bodiesData = useMemo(() => {
    const earthEph = computeBodyEphemeris('earth', epochDate);
    const [ex, ey] = toSvgXY(earthEph.heliocentricEclipticAu, scaleMode);

    return PRIMARY_SOLAR_SYSTEM_IDS.map((id) => {
      const body = ALL_CELESTIAL_BODIES.find((b) => b.id === id)!;
      const eph = computeBodyEphemeris(id, epochDate);
      let [x, y] = toSvgXY(eph.heliocentricEclipticAu, scaleMode);
      if (id === 'moon') {
        const dx = x - ex;
        const dy = y - ey;
        const len = Math.hypot(dx, dy) || 1;
        x = ex + (dx / len) * 14;
        y = ey + (dy / len) * 14;
      }
      return { body, x, y, eph };
    });
  }, [epochDate, scaleMode]);

  const orbitPaths = useMemo(() => {
    if (!showOrbits) return [];
    const dayEpoch = new Date(`${epochDayKey}T00:00:00Z`);
    return ALL_CELESTIAL_BODIES.filter((b) => b.id !== 'sun' && b.id !== 'moon').map((b) => {
      const pts = sampleOrbitalPathEclipticAu(b.id, dayEpoch, 96).map((p) => {
        const [x, y] = toSvgXY(p, scaleMode);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      return { id: b.id, color: b.rendering.accentHex, points: pts.join(' ') };
    });
  }, [showOrbits, scaleMode, epochDayKey]);

  const trajPoints = useMemo(() => {
    if (!trajectoryAu || trajectoryAu.length < 2) return '';
    return trajectoryAu
      .map((p) => {
        const [x, y] = toSvgXY(p, scaleMode);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [trajectoryAu, scaleMode]);

  const earthBodyPos = bodiesData.find((b) => b.body.id === 'earth') ?? null;
  const moonBodyDef = ALL_CELESTIAL_BODIES.find((b) => b.id === 'moon')!;

  const viewHalf = 410 / zoom;

  return (
    <div
      className="relative flex h-full w-full flex-col bg-[#040710]"
      data-testid="observatory-2d-fallback"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-300">
        <span>
          <strong className="text-sky-400">2D Ecliptic Planisphere</strong>
          {webglUnavailableReason
            ? ` — ${webglUnavailableReason}`
            : ' (J2000 Ecliptic North Projection)'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, z / 1.35))}
            className="rounded border border-slate-700 px-2 py-0.5 hover:bg-slate-800"
            aria-label="Zoom out 2D planisphere"
          >
            −
          </button>
          <span className="font-mono text-[11px]">{zoom.toFixed(1)}x</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, z * 1.35))}
            className="rounded border border-slate-700 px-2 py-0.5 hover:bg-slate-800"
            aria-label="Zoom in 2D planisphere"
          >
            +
          </button>
        </div>
      </div>

      <svg
        viewBox={`${-viewHalf} ${-viewHalf} ${viewHalf * 2} ${viewHalf * 2}`}
        className="h-full w-full flex-1"
        role="group"
        aria-label="2D heliocentric ecliptic solar system planisphere"
      >
        <line
          x1={-viewHalf}
          y1={0}
          x2={viewHalf}
          y2={0}
          stroke="#1e293b"
          strokeWidth={0.6 / zoom}
        />
        <line
          x1={0}
          y1={-viewHalf}
          x2={0}
          y2={viewHalf}
          stroke="#1e293b"
          strokeWidth={0.6 / zoom}
        />

        {orbitPaths.map((o) => (
          <polyline
            key={o.id}
            points={o.points}
            fill="none"
            stroke={o.id === selectedBodyId ? '#38bdf8' : o.color}
            strokeOpacity={o.id === selectedBodyId ? 0.85 : 0.3}
            strokeWidth={(o.id === selectedBodyId ? 1.8 : 0.9) / zoom}
          />
        ))}

        {showOrbits && earthBodyPos ? (
          <circle
            data-testid="orbit-2d-moon"
            cx={earthBodyPos.x}
            cy={earthBodyPos.y}
            r={14}
            fill="none"
            stroke={selectedBodyId === 'moon' ? '#38bdf8' : moonBodyDef.rendering.accentHex}
            strokeOpacity={selectedBodyId === 'moon' ? 0.85 : 0.4}
            strokeWidth={(selectedBodyId === 'moon' ? 1.6 : 0.85) / zoom}
          />
        ) : null}

        {trajPoints ? (
          <polyline points={trajPoints} fill="none" stroke="#22d3ee" strokeWidth={2.2 / zoom} />
        ) : null}

        {bodiesData.map(({ body, x, y }) => {
          const isSel = body.id === selectedBodyId;
          const r =
            (body.id === 'sun'
              ? 9
              : body.id === 'moon'
                ? 2.5
                : body.id === 'jupiter' || body.id === 'saturn'
                  ? 6.5
                  : 4.2) / Math.sqrt(zoom);
          return (
            <g
              key={body.id}
              transform={`translate(${x}, ${y})`}
              onClick={() => onSelectBody(body.id)}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`Select ${body.name}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectBody(body.id);
              }}
            >
              {isSel ? (
                <circle r={r * 1.8} fill="none" stroke="#38bdf8" strokeWidth={1.4 / zoom} />
              ) : null}
              <circle r={r} fill={body.rendering.accentHex} />
              {showLabels ? (
                <text
                  x={r + 3 / zoom}
                  y={(body.id === 'moon' ? -6 : 3) / zoom}
                  fill={isSel ? '#38bdf8' : '#cbd5e1'}
                  fontSize={10 / zoom}
                  fontWeight={isSel ? '700' : '500'}
                >
                  {body.name}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
