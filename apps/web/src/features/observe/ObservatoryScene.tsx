import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  ALL_CELESTIAL_BODIES,
  PRIMARY_SOLAR_SYSTEM_IDS,
  getPlanetaryLayer,
  requireCelestialBody,
  type ObservationFootprint,
  type Vector3,
} from '@terrabeyond/domain';
import {
  LruTextureBudget,
  computeRadialRingUvs,
  computeRenderOrbitPath,
  computeRenderSceneState,
  eclipticAuToThreeCoords,
  getScaleModeMetadata,
  projectEclipticAuToScene,
  type ScaleMode,
} from '@terrabeyond/visualisation';
import { resolvePublicAssetUrl } from '../../services/assetUrl.js';
import { simulationClock } from '../../state/simulationClock.js';

export interface ObservatorySceneProps {
  selectedBodyId: string;
  onSelectBody: (id: string) => void;
  focusTrigger: number;
  focusMode: boolean;
  scaleMode: ScaleMode;
  showOrbits: boolean;
  showLabels: boolean;
  venusRadarMode?: boolean;
  earth3dLayerId?: string | null;
  imageryDateStr?: string;
  observationFootprints?: ObservationFootprint[];
  trajectoryAu?: Vector3[];
  onWebglError: () => void;
}

const textureCache = new LruTextureBudget<{ dispose: () => void; tex: THREE.Texture }>(16);
const highResCache = new LruTextureBudget<{ dispose: () => void; tex: THREE.Texture }>(4);
const inFlightLoads = new Map<string, Array<(tex: THREE.Texture) => void>>();

function loadManagedTexture(
  url: string,
  highRes: boolean,
  onReady: (tex: THREE.Texture) => void,
): void {
  const resolvedUrl = resolvePublicAssetUrl(url);
  const budget = highRes ? highResCache : textureCache;
  const hit = budget.get(resolvedUrl);
  if (hit) {
    onReady(hit.tex);
    return;
  }

  const waiters = inFlightLoads.get(resolvedUrl);
  if (waiters) {
    waiters.push(onReady);
    return;
  }

  inFlightLoads.set(resolvedUrl, [onReady]);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  loader.load(
    resolvedUrl,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      budget.set(resolvedUrl, { tex, dispose: () => tex.dispose() });
      const callbacks = inFlightLoads.get(resolvedUrl) ?? [];
      inFlightLoads.delete(resolvedUrl);
      for (const cb of callbacks) cb(tex);
    },
    undefined,
    () => {
      inFlightLoads.delete(resolvedUrl);
      // Keep fallback color material if texture request fails offline
    },
  );
}

function PlanetMesh({
  bodyId,
  isSelected,
  focusMode,
  scaleMode,
  showLabels,
  venusRadarMode,
  earth3dLayerId,
  imageryDateStr,
  observationFootprints,
  onSelect,
  onUpdateBodyPosition,
}: {
  bodyId: string;
  isSelected: boolean;
  focusMode: boolean;
  scaleMode: ScaleMode;
  showLabels: boolean;
  venusRadarMode: boolean;
  earth3dLayerId?: string | null;
  imageryDateStr?: string;
  observationFootprints?: ObservationFootprint[];
  onSelect: (id: string) => void;
  onUpdateBodyPosition: (id: string, x: number, y: number, z: number) => void;
}) {
  const body = requireCelestialBody(bodyId);
  const groupRef = useRef<THREE.Group>(null);
  const spinMeshRef = useRef<THREE.Mesh>(null);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  const earthDynamicWmsUrl = useMemo(() => {
    if (bodyId !== 'earth' || !earth3dLayerId) return null;
    const layer = getPlanetaryLayer(earth3dLayerId);
    if (!layer?.globe3dGlobalWmsUrlTemplate) return null;
    return layer.globe3dGlobalWmsUrlTemplate.replace('{Time}', imageryDateStr || '2026-12-03');
  }, [bodyId, earth3dLayerId, imageryDateStr]);

  const useHighRes = (isSelected && focusMode) || Boolean(earthDynamicWmsUrl);
  const targetTexPath = earthDynamicWmsUrl
    ? earthDynamicWmsUrl
    : bodyId === 'venus' && venusRadarMode && body.rendering.alternateSurfaceTexturePath
      ? body.rendering.alternateSurfaceTexturePath
      : isSelected && focusMode
        ? body.rendering.highResTexturePath
        : body.rendering.overviewTexturePath;

  useEffect(() => {
    let active = true;
    const resolved = resolvePublicAssetUrl(targetTexPath);
    const budget = useHighRes ? highResCache : textureCache;
    budget.retain(resolved);
    loadManagedTexture(targetTexPath, useHighRes, (tex) => {
      if (active) setTexture(tex);
    });
    return () => {
      active = false;
      budget.release(resolved);
    };
  }, [targetTexPath, useHighRes]);

  // Ring geometry with radial UVs (Saturn & subtle Uranus)
  const ringGeo = useMemo(() => {
    if (bodyId !== 'saturn' && bodyId !== 'uranus') return null;
    const inner = bodyId === 'saturn' ? 1.24 : 1.55;
    const outer = bodyId === 'saturn' ? 2.32 : 1.82;
    const geo = new THREE.RingGeometry(inner, outer, 96, 1);
    const posAttr = geo.attributes.position;
    if (posAttr) {
      const radialUvs = computeRadialRingUvs(posAttr.array, inner, outer);
      geo.setAttribute('uv', new THREE.BufferAttribute(radialUvs, 2));
    }
    return geo;
  }, [bodyId]);

  const [ringTexture, setRingTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!body.rendering.ringAlphaTexturePath) return;
    let active = true;
    loadManagedTexture(body.rendering.ringAlphaTexturePath, false, (tex) => {
      if (active) setRingTexture(tex);
    });
    return () => {
      active = false;
    };
  }, [body.rendering.ringAlphaTexturePath]);

  useEffect(() => {
    return () => {
      ringGeo?.dispose();
    };
  }, [ringGeo]);

  // Compute initial position synchronously so static paused render is immediately accurate
  const initialState = useMemo(() => {
    const epoch = simulationClock.getEpochDate();
    const floatingOrigin =
      scaleMode === 'physical_distance'
        ? computeRenderSceneState([bodyId], epoch, 'overview')[0]!.scientificHeliocentricEclipticAu
        : undefined;
    return computeRenderSceneState(
      [bodyId],
      epoch,
      scaleMode,
      scaleMode === 'physical_distance' ? floatingOrigin : undefined,
    )[0]!;
  }, [bodyId, scaleMode]);

  useFrame((_, delta) => {
    const epochMs = simulationClock.getEpochMs();
    const floatingOrigin =
      scaleMode === 'physical_distance'
        ? computeRenderSceneState(
            [isSelected ? bodyId : 'earth'],
            new Date(epochMs),
            'overview',
          )[0]!.scientificHeliocentricEclipticAu
        : { x: 0, y: 0, z: 0 };

    const st = computeRenderSceneState([bodyId], new Date(epochMs), scaleMode, floatingOrigin)[0]!;

    if (groupRef.current) {
      groupRef.current.position.set(st.renderPosition.x, st.renderPosition.y, st.renderPosition.z);
      onUpdateBodyPosition(bodyId, st.renderPosition.x, st.renderPosition.y, st.renderPosition.z);
    }
    if (spinMeshRef.current) {
      // Combine IAU prime meridian spin with continuous visual rotation when animated
      spinMeshRef.current.rotation.y =
        st.spinAngleRad + (simulationClock.isPlaying() ? delta * 0.2 : 0);
    }
  });

  const radius = initialState.visualRadius;
  const obliquityRad = initialState.obliquityRad;

  return (
    <group
      ref={groupRef}
      position={[
        initialState.renderPosition.x,
        initialState.renderPosition.y,
        initialState.renderPosition.z,
      ]}
    >
      <group rotation={[obliquityRad, 0, 0]}>
        <mesh
          ref={spinMeshRef}
          name={`planet-mesh-${bodyId}`}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(bodyId);
          }}
        >
          <sphereGeometry args={[radius, useHighRes ? 64 : 40, useHighRes ? 48 : 28]} />
          {bodyId === 'sun' ? (
            <meshBasicMaterial
              map={texture ?? undefined}
              color={texture ? '#ffffff' : body.rendering.accentHex}
            />
          ) : (
            <meshStandardMaterial
              map={texture ?? undefined}
              color={texture ? '#ffffff' : body.rendering.accentHex}
              roughness={0.82}
              metalness={0.05}
            />
          )}
        </mesh>

        {ringGeo ? (
          <mesh rotation={[-Math.PI / 2, 0, 0]} scale={[radius, radius, radius]}>
            <primitive object={ringGeo} attach="geometry" />
            <meshStandardMaterial
              map={ringTexture ?? undefined}
              color={bodyId === 'saturn' ? '#f3e5c8' : '#a5f3fc'}
              transparent
              opacity={bodyId === 'saturn' ? 0.92 : 0.28}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        ) : null}

        {/* Surface-anchored observation footprint pins for compatible bodies (§11) */}
        {isSelected && observationFootprints && observationFootprints.length > 0
          ? observationFootprints.slice(0, 6).map((fp) => {
              const lat = (((fp.latMinDeg + fp.latMaxDeg) / 2) * Math.PI) / 180;
              const lon = (((fp.lonMinDeg + fp.lonMaxDeg) / 2) * Math.PI) / 180;
              const markerR = radius * 1.03;
              const mx = markerR * Math.cos(lat) * Math.cos(lon);
              const my = markerR * Math.sin(lat);
              const mz = -markerR * Math.cos(lat) * Math.sin(lon);
              return (
                <mesh key={fp.id} position={[mx, my, mz]}>
                  <sphereGeometry args={[Math.max(0.03, radius * 0.06), 12, 12]} />
                  <meshBasicMaterial color="#fbbf24" />
                </mesh>
              );
            })
          : null}
      </group>

      {isSelected ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[radius * 1.42, radius * 1.5, 48]} />
          <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.85} />
        </mesh>
      ) : null}

      {showLabels ? (
        <Html position={[0, radius + 0.35, 0]} center zIndexRange={[5, 0]}>
          <button
            type="button"
            onClick={() => onSelect(bodyId)}
            className={`rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isSelected
                ? 'bg-sky-500 text-slate-950 shadow'
                : 'border border-slate-700/70 bg-slate-950/85 text-slate-200 hover:bg-sky-500/80 hover:text-slate-950'
            }`}
          >
            {body.name}
          </button>
        </Html>
      ) : null}
    </group>
  );
}

function OrbitLines({
  scaleMode,
  selectedBodyId,
  showOrbits,
}: {
  scaleMode: ScaleMode;
  selectedBodyId: string;
  showOrbits: boolean;
}) {
  const epoch = simulationClock.getEpochDate();
  const epochDayKey = epoch.toISOString().slice(0, 10);
  const orbits = useMemo(() => {
    if (!showOrbits) return [];
    const dayEpoch = new Date(`${epochDayKey}T00:00:00Z`);
    const floatingOrigin =
      scaleMode === 'physical_distance'
        ? computeRenderSceneState([selectedBodyId], dayEpoch, 'overview')[0]!
            .scientificHeliocentricEclipticAu
        : { x: 0, y: 0, z: 0 };

    return ALL_CELESTIAL_BODIES.filter((b) => b.id !== 'sun').map((b) => {
      const pts = computeRenderOrbitPath(b.id, dayEpoch, scaleMode, floatingOrigin, 128).map(
        (p) => [p.x, p.y, p.z] as [number, number, number],
      );
      return {
        id: b.id,
        color: b.id === selectedBodyId ? '#38bdf8' : b.rendering.accentHex,
        opacity: b.id === selectedBodyId ? 0.72 : 0.24,
        pts,
      };
    });
  }, [scaleMode, selectedBodyId, showOrbits, epochDayKey]);

  if (!showOrbits) return null;

  return (
    <>
      {orbits.map((o) =>
        o.pts.length > 1 ? (
          <Line
            key={o.id}
            points={o.pts}
            color={o.color}
            lineWidth={o.id === selectedBodyId ? 1.5 : 0.8}
            transparent
            opacity={o.opacity}
          />
        ) : null,
      )}
    </>
  );
}

function TrajectoryArc3D({
  trajectoryAu,
  scaleMode,
  selectedBodyId,
}: {
  trajectoryAu: Vector3[];
  scaleMode: ScaleMode;
  selectedBodyId: string;
}) {
  const points = useMemo(() => {
    const epoch = simulationClock.getEpochDate();
    const floatingOrigin =
      scaleMode === 'physical_distance'
        ? computeRenderSceneState([selectedBodyId], epoch, 'overview')[0]!
            .scientificHeliocentricEclipticAu
        : { x: 0, y: 0, z: 0 };

    return trajectoryAu.map((pt) => {
      const p = projectEclipticAuToScene(pt, scaleMode, floatingOrigin);
      return [p.x, p.y, p.z] as [number, number, number];
    });
  }, [trajectoryAu, scaleMode, selectedBodyId]);

  if (points.length < 2) return null;
  return <Line points={points} color="#22d3ee" lineWidth={2.2} dashed={false} />;
}

function CameraController({
  selectedBodyId,
  focusTrigger,
  focusMode,
  scaleMode,
  bodyPositionMap,
}: {
  selectedBodyId: string;
  focusTrigger: number;
  focusMode: boolean;
  scaleMode: ScaleMode;
  bodyPositionMap: React.MutableRefObject<Record<string, THREE.Vector3>>;
}) {
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const { camera, invalidate } = useThree();
  const animGoalRef = useRef<{ target: THREE.Vector3; camPos: THREE.Vector3 } | null>(null);

  useEffect(() => {
    const targetVec = bodyPositionMap.current[selectedBodyId]?.clone();
    const fallback = computeRenderSceneState(
      [selectedBodyId],
      simulationClock.getEpochDate(),
      scaleMode,
    )[0]!;
    const target =
      targetVec ??
      new THREE.Vector3(
        fallback.renderPosition.x,
        fallback.renderPosition.y,
        fallback.renderPosition.z,
      );

    const dist = focusMode
      ? Math.max(fallback.visualRadius * 3.8, 1.4)
      : selectedBodyId === 'sun'
        ? 38
        : Math.max(fallback.visualRadius * 8.5, 5.2);

    const camPos = target.clone().add(new THREE.Vector3(dist * 0.72, dist * 0.45, dist * 0.85));

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion || focusTrigger === 0) {
      camera.position.copy(camPos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(target);
        controlsRef.current.update();
      }
      animGoalRef.current = null;
      invalidate();
    } else {
      animGoalRef.current = { target, camPos };
      invalidate();
    }
  }, [selectedBodyId, focusTrigger, focusMode, scaleMode, camera, invalidate, bodyPositionMap]);

  useFrame((_, delta) => {
    simulationClock.advanceFrame(delta);

    if (animGoalRef.current && controlsRef.current) {
      const alpha = Math.min(1, delta * 5.5);
      controlsRef.current.target.lerp(animGoalRef.current.target, alpha);
      camera.position.lerp(animGoalRef.current.camPos, alpha);
      controlsRef.current.update();
      if (
        camera.position.distanceTo(animGoalRef.current.camPos) < 0.04 &&
        controlsRef.current.target.distanceTo(animGoalRef.current.target) < 0.04
      ) {
        animGoalRef.current = null;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      minDistance={0.5}
      maxDistance={260}
      onChange={() => invalidate()}
    />
  );
}

export default function ObservatoryScene({
  selectedBodyId,
  onSelectBody,
  focusTrigger,
  focusMode,
  scaleMode,
  showOrbits,
  showLabels,
  venusRadarMode = false,
  earth3dLayerId = null,
  imageryDateStr = '2026-12-03',
  observationFootprints = [],
  trajectoryAu,
  onWebglError,
}: ObservatorySceneProps) {
  const [playing, setPlaying] = useState(() => simulationClock.isPlaying());
  const [hidden, setHidden] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const bodyPositionMap = useRef<Record<string, THREE.Vector3>>({});

  useEffect(() => {
    const unsub = simulationClock.subscribe(() => {
      setPlaying(simulationClock.isPlaying());
    });
    const onVis = () => setHidden(document.visibilityState !== 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const scaleMeta = getScaleModeMetadata(scaleMode);
  const sunEcliptic = useMemo(() => eclipticAuToThreeCoords({ x: 0, y: 0, z: 0 }), []);

  return (
    <div
      className="absolute inset-0 select-none bg-[#040710]"
      data-testid="observatory-3d-container"
    >
      {contextLost ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-medium text-amber-300">
            WebGL context paused or lost. Attempting graceful recovery…
          </p>
          <button
            type="button"
            onClick={onWebglError}
            className="rounded border border-sky-500/50 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300 hover:bg-sky-500/20"
          >
            Switch to 2D Planisphere
          </button>
        </div>
      ) : (
        <div className="absolute inset-0">
          <Canvas
            style={{ width: '100%', height: '100%' }}
            dpr={[1, 2]}
            frameloop={hidden ? 'never' : playing ? 'always' : 'demand'}
            camera={{ position: [0, 26, 38], fov: 45, near: 0.05, far: 1200 }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              performance.mark('terrabeyond:3d-ready');
              const dom = gl.domElement;
              dom.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                setContextLost(true);
              });
              dom.addEventListener('webglcontextrestored', () => {
                setContextLost(false);
              });
            }}
          >
            <color attach="background" args={['#040710']} />
            <ambientLight intensity={0.28} />
            <pointLight
              position={[sunEcliptic.x, sunEcliptic.y, sunEcliptic.z]}
              intensity={2.6}
              decay={0}
              color="#fff7ed"
            />

            {PRIMARY_SOLAR_SYSTEM_IDS.map((id) => (
              <PlanetMesh
                key={id}
                bodyId={id}
                isSelected={selectedBodyId === id}
                focusMode={focusMode}
                scaleMode={scaleMode}
                showLabels={showLabels}
                venusRadarMode={venusRadarMode}
                earth3dLayerId={earth3dLayerId}
                imageryDateStr={imageryDateStr}
                observationFootprints={
                  selectedBodyId === id
                    ? observationFootprints.filter((fp) => fp.targetBodyId === id)
                    : undefined
                }
                onSelect={onSelectBody}
                onUpdateBodyPosition={(id, x, y, z) => {
                  bodyPositionMap.current[id] = new THREE.Vector3(x, y, z);
                }}
              />
            ))}

            <OrbitLines
              scaleMode={scaleMode}
              selectedBodyId={selectedBodyId}
              showOrbits={showOrbits}
            />

            {trajectoryAu && trajectoryAu.length > 1 ? (
              <TrajectoryArc3D
                trajectoryAu={trajectoryAu}
                scaleMode={scaleMode}
                selectedBodyId={selectedBodyId}
              />
            ) : null}

            <CameraController
              selectedBodyId={selectedBodyId}
              focusTrigger={focusTrigger}
              focusMode={focusMode}
              scaleMode={scaleMode}
              bodyPositionMap={bodyPositionMap}
            />
          </Canvas>
        </div>
      )}

      {/* Scale disclosure pill (§8) */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 max-w-md rounded border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur-sm">
        <span className="font-semibold text-amber-300">
          {scaleMeta.isVisuallyExaggerated ? 'Visual Scale Adjusted: ' : 'True Distance Scale: '}
        </span>
        {scaleMeta.scaleDisclosure}
      </div>
    </div>
  );
}
