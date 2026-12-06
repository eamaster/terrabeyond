import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  ALL_CELESTIAL_BODIES,
  PRIMARY_SOLAR_SYSTEM_IDS,
  getPlanetaryLayer,
  requireCelestialBody,
  type ObservationFootprint,
  type Vector3,
} from '@terrabeyond/domain';
import { computeBodyEphemeris } from '@terrabeyond/astronomy';
import {
  computeMoonRelativeOrbitPath,
  computeRadialRingUvs,
  computeRenderOrbitPath,
  computeRenderSceneState,
  eclipticAuToThreeCoords,
  getScaleModeMetadata,
  projectEclipticAuToScene,
  type ScaleMode,
} from '@terrabeyond/visualisation';
import { simulationClock } from '../../state/simulationClock.js';
import {
  SceneLabelProjector,
  useProjectedLabelController,
  type ProjectedLabelController,
} from '../shared3d/ProjectedLabels3D.js';
import { useSafeWebglCanvasListeners } from '../shared3d/webglSafeListeners.js';
import {
  getCachedPlanetTexture,
  loadManagedPlanetTexture,
  releasePlanetTexture,
  retainPlanetTexture,
} from './planetTextureLoader.js';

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

const DEFAULT_CONTEXTUAL_IMAGERY_DATE = new Date(Date.now() - 2 * 86_400_000)
  .toISOString()
  .slice(0, 10);

function setBodyTexturedFlag(bodyId: string, loaded: boolean): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as { __TB_TEXTURED_BODIES__?: Record<string, boolean> };
  if (!win.__TB_TEXTURED_BODIES__) win.__TB_TEXTURED_BODIES__ = {};
  if (loaded) win.__TB_TEXTURED_BODIES__[bodyId] = true;
  else delete win.__TB_TEXTURED_BODIES__[bodyId];
}

function getFloatingOriginAu(selectedBodyId: string, epoch: Date, scaleMode: ScaleMode): Vector3 {
  if (scaleMode !== 'physical_distance') return { x: 0, y: 0, z: 0 };
  return computeBodyEphemeris(selectedBodyId, epoch).heliocentricEclipticAu;
}

function SimulationClockDriver() {
  useFrame((_, delta) => {
    simulationClock.advanceFrame(delta);
  });
  return null;
}

function PlanetMesh({
  bodyId,
  selectedBodyId,
  isSelected,
  focusMode,
  scaleMode,
  showLabels,
  venusRadarMode,
  earth3dLayerId,
  imageryDateStr,
  observationFootprints,
  labelController,
  onSelect,
  onUpdateBodyPosition,
}: {
  bodyId: string;
  selectedBodyId: string;
  isSelected: boolean;
  focusMode: boolean;
  scaleMode: ScaleMode;
  showLabels: boolean;
  venusRadarMode: boolean;
  earth3dLayerId?: string | null;
  imageryDateStr?: string;
  observationFootprints?: ObservationFootprint[];
  labelController: ProjectedLabelController;
  onSelect: (id: string) => void;
  onUpdateBodyPosition: (id: string, x: number, y: number, z: number) => void;
}) {
  const body = requireCelestialBody(bodyId);
  const groupRef = useRef<THREE.Group>(null);
  const spinMeshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  const earthDynamicWmsUrl = useMemo(() => {
    if (bodyId !== 'earth' || !earth3dLayerId) return null;
    const layer = getPlanetaryLayer(earth3dLayerId);
    if (!layer?.globe3dGlobalWmsUrlTemplate) return null;
    return layer.globe3dGlobalWmsUrlTemplate.replace(
      '{Time}',
      imageryDateStr || DEFAULT_CONTEXTUAL_IMAGERY_DATE,
    );
  }, [bodyId, earth3dLayerId, imageryDateStr]);

  const useHighRes = (isSelected && focusMode) || Boolean(earthDynamicWmsUrl);
  const targetTexPath = earthDynamicWmsUrl
    ? earthDynamicWmsUrl
    : bodyId === 'venus' && venusRadarMode && body.rendering.alternateSurfaceTexturePath
      ? body.rendering.alternateSurfaceTexturePath
      : isSelected && focusMode
        ? body.rendering.highResTexturePath
        : body.rendering.overviewTexturePath;

  const cachedTargetTex = getCachedPlanetTexture(targetTexPath, useHighRes);
  const cachedOverviewTex = getCachedPlanetTexture(body.rendering.overviewTexturePath, false);
  const [loadedTex, setLoadedTex] = useState<{ key: string; tex: THREE.Texture } | null>(null);
  const textureKey = `${targetTexPath}:${useHighRes ? 'hi' : 'lo'}`;
  const texture =
    cachedTargetTex ?? (loadedTex?.key === textureKey ? loadedTex.tex : null) ?? cachedOverviewTex;

  useEffect(() => {
    let active = true;
    const resolved = retainPlanetTexture(targetTexPath, useHighRes);
    if (!cachedTargetTex) {
      loadManagedPlanetTexture(targetTexPath, useHighRes, (tex) => {
        if (active) {
          setLoadedTex({ key: textureKey, tex });
          invalidate();
        }
      });
    }
    return () => {
      active = false;
      releasePlanetTexture(resolved, useHighRes);
    };
  }, [targetTexPath, useHighRes, textureKey, cachedTargetTex, invalidate]);

  useEffect(() => {
    if (matRef.current) {
      matRef.current.needsUpdate = true;
    }
    setBodyTexturedFlag(bodyId, Boolean(texture));
    invalidate();
  }, [bodyId, texture, invalidate]);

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

  const [ringTexture, setRingTexture] = useState<THREE.Texture | null>(() =>
    body.rendering.ringAlphaTexturePath
      ? getCachedPlanetTexture(body.rendering.ringAlphaTexturePath, false)
      : null,
  );
  useEffect(() => {
    if (!body.rendering.ringAlphaTexturePath) return;
    let active = true;
    loadManagedPlanetTexture(body.rendering.ringAlphaTexturePath, false, (tex) => {
      if (active) {
        setRingTexture(tex);
        invalidate();
      }
    });
    return () => {
      active = false;
    };
  }, [body.rendering.ringAlphaTexturePath, invalidate]);

  useEffect(() => {
    return () => {
      ringGeo?.dispose();
    };
  }, [ringGeo]);

  // Compute initial position synchronously so static paused render is immediately accurate
  const initialState = useMemo(() => {
    const epoch = simulationClock.getEpochDate();
    const floatingOrigin = getFloatingOriginAu(selectedBodyId, epoch, scaleMode);
    return computeRenderSceneState([bodyId], epoch, scaleMode, floatingOrigin)[0]!;
  }, [bodyId, selectedBodyId, scaleMode]);

  useEffect(() => {
    onUpdateBodyPosition(
      bodyId,
      initialState.renderPosition.x,
      initialState.renderPosition.y,
      initialState.renderPosition.z,
    );
  }, [bodyId, initialState, onUpdateBodyPosition]);

  const radius = initialState.visualRadius;
  const obliquityRad = initialState.obliquityRad;

  useEffect(() => {
    if (!showLabels) {
      labelController.unregisterAnchor(bodyId);
      return;
    }
    labelController.registerAnchor(bodyId, (out) => {
      const grp = groupRef.current;
      if (grp) {
        out.set(grp.position.x, grp.position.y + radius + 0.35, grp.position.z);
      } else {
        out.set(
          initialState.renderPosition.x,
          initialState.renderPosition.y + radius + 0.35,
          initialState.renderPosition.z,
        );
      }
      return true;
    });
    return () => labelController.unregisterAnchor(bodyId);
  }, [bodyId, showLabels, radius, initialState, labelController]);

  useFrame(() => {
    const epoch = simulationClock.getEpochDate();
    const floatingOrigin = getFloatingOriginAu(selectedBodyId, epoch, scaleMode);
    const st = computeRenderSceneState([bodyId], epoch, scaleMode, floatingOrigin)[0]!;

    if (groupRef.current) {
      groupRef.current.position.set(st.renderPosition.x, st.renderPosition.y, st.renderPosition.z);
      onUpdateBodyPosition(bodyId, st.renderPosition.x, st.renderPosition.y, st.renderPosition.z);
    }
    if (spinMeshRef.current) {
      spinMeshRef.current.rotation.y = st.spinAngleRad;
    }
  });

  return (
    <group
      ref={groupRef}
      position={[
        initialState.renderPosition.x,
        initialState.renderPosition.y,
        initialState.renderPosition.z,
      ]}
    >
      {bodyId === 'sun' ? <pointLight intensity={2.6} decay={0} color="#fff7ed" /> : null}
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
              ref={matRef as React.RefObject<THREE.MeshBasicMaterial>}
              key={texture ? 'sun-tex' : 'sun-solid'}
              map={texture ?? undefined}
              color={texture ? '#ffffff' : body.rendering.accentHex}
            />
          ) : (
            <meshStandardMaterial
              ref={matRef as React.RefObject<THREE.MeshStandardMaterial>}
              key={texture ? 'planet-tex' : 'planet-solid'}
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
              key={ringTexture ? 'ring-tex' : 'ring-solid'}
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
  const helioOrbitsGroupRef = useRef<THREE.Group>(null);
  const moonOrbitGroupRef = useRef<THREE.Group>(null);
  const [orbitSampleEpochMs, setOrbitSampleEpochMs] = useState(() => simulationClock.getEpochMs());
  const orbitSampleEpochRef = useRef(orbitSampleEpochMs);

  const helioOrbits = useMemo(() => {
    if (!showOrbits) return [];
    const sampleEpoch = new Date(orbitSampleEpochMs);
    return ALL_CELESTIAL_BODIES.filter((b) => b.id !== 'sun' && b.id !== 'moon').map((b) => {
      const pts = computeRenderOrbitPath(
        b.id,
        sampleEpoch,
        scaleMode,
        { x: 0, y: 0, z: 0 },
        128,
      ).map((p) => [p.x, p.y, p.z] as [number, number, number]);
      return {
        id: b.id,
        color: b.id === selectedBodyId ? '#38bdf8' : b.rendering.accentHex,
        opacity: b.id === selectedBodyId ? 0.72 : 0.24,
        pts,
      };
    });
  }, [scaleMode, selectedBodyId, showOrbits, orbitSampleEpochMs]);

  const moonOrbitPts = useMemo(() => {
    if (!showOrbits) return [];
    return computeMoonRelativeOrbitPath(new Date(orbitSampleEpochMs), scaleMode, 128).map(
      (p) => [p.x, p.y, p.z] as [number, number, number],
    );
  }, [scaleMode, showOrbits, orbitSampleEpochMs]);

  const initialOffsets = useMemo(() => {
    const epoch = new Date(orbitSampleEpochMs);
    const floatingOrigin = getFloatingOriginAu(selectedBodyId, epoch, scaleMode);
    const earthPos = computeRenderSceneState(['earth'], epoch, scaleMode, floatingOrigin)[0]!
      .renderPosition;
    const originThree =
      scaleMode === 'physical_distance'
        ? eclipticAuToThreeCoords(floatingOrigin)
        : { x: 0, y: 0, z: 0 };
    const helioOffset: [number, number, number] =
      scaleMode === 'physical_distance'
        ? [-originThree.x * 40, -originThree.y * 40, -originThree.z * 40]
        : [0, 0, 0];
    return {
      earthPos: [earthPos.x, earthPos.y, earthPos.z] as [number, number, number],
      helioOffset,
    };
  }, [orbitSampleEpochMs, selectedBodyId, scaleMode]);

  useFrame(() => {
    const epochMs = simulationClock.getEpochMs();
    const epoch = new Date(epochMs);
    const floatingOrigin = getFloatingOriginAu(selectedBodyId, epoch, scaleMode);
    const [earthState, moonState] = computeRenderSceneState(
      ['earth', 'moon'],
      epoch,
      scaleMode,
      floatingOrigin,
    );

    if (helioOrbitsGroupRef.current) {
      if (scaleMode === 'physical_distance') {
        const originThree = eclipticAuToThreeCoords(floatingOrigin);
        helioOrbitsGroupRef.current.position.set(
          -originThree.x * 40,
          -originThree.y * 40,
          -originThree.z * 40,
        );
      } else {
        helioOrbitsGroupRef.current.position.set(0, 0, 0);
      }
    }

    if (moonOrbitGroupRef.current && earthState) {
      moonOrbitGroupRef.current.position.set(
        earthState.renderPosition.x,
        earthState.renderPosition.y,
        earthState.renderPosition.z,
      );
    }

    if (typeof window !== 'undefined' && earthState && moonState && moonOrbitGroupRef.current) {
      (window as unknown as { __TB_SCENE_SYNC__?: unknown }).__TB_SCENE_SYNC__ = {
        epochMs,
        scaleMode,
        earthPos: earthState.renderPosition,
        moonPos: moonState.renderPosition,
        moonOrbitCenter: {
          x: moonOrbitGroupRef.current.position.x,
          y: moonOrbitGroupRef.current.position.y,
          z: moonOrbitGroupRef.current.position.z,
        },
      };
    }

    // Refresh nodal orbital geometry only every ~14 simulated days to keep React updates off 60 FPS hot path
    if (Math.abs(epochMs - orbitSampleEpochRef.current) > 14 * 86_400_000) {
      orbitSampleEpochRef.current = epochMs;
      setOrbitSampleEpochMs(epochMs);
    }
  });

  if (!showOrbits) return null;

  return (
    <>
      <group ref={helioOrbitsGroupRef} position={initialOffsets.helioOffset}>
        {helioOrbits.map((o) =>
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
      </group>
      {moonOrbitPts.length > 1 ? (
        <group ref={moonOrbitGroupRef} position={initialOffsets.earthPos}>
          <Line
            points={moonOrbitPts}
            color={selectedBodyId === 'moon' ? '#38bdf8' : '#cbd5e1'}
            lineWidth={selectedBodyId === 'moon' ? 1.5 : 0.8}
            transparent
            opacity={selectedBodyId === 'moon' ? 0.72 : 0.35}
          />
        </group>
      ) : null}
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
    return simulationClock.subscribe(() => {
      if (!simulationClock.isPlaying()) invalidate();
    });
  }, [invalidate]);

  useEffect(() => {
    const targetVec = bodyPositionMap.current[selectedBodyId]?.clone();
    const epoch = simulationClock.getEpochDate();
    const floatingOrigin = getFloatingOriginAu(selectedBodyId, epoch, scaleMode);
    const fallback = computeRenderSceneState(
      [selectedBodyId],
      epoch,
      scaleMode,
      floatingOrigin,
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
  imageryDateStr = DEFAULT_CONTEXTUAL_IMAGERY_DATE,
  observationFootprints = [],
  trajectoryAu,
  onWebglError,
}: ObservatorySceneProps) {
  const [playing, setPlaying] = useState(() => simulationClock.isPlaying());
  const [hidden, setHidden] = useState(false);
  const bodyPositionMap = useRef<Record<string, THREE.Vector3>>({});
  const { contextLost, bindCanvasListeners } = useSafeWebglCanvasListeners();
  const labelController = useProjectedLabelController();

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
        <div className="relative h-full w-full">
          <Canvas
            style={{ width: '100%', height: '100%' }}
            dpr={[1, 2]}
            frameloop={hidden ? 'never' : playing ? 'always' : 'demand'}
            camera={{ position: [0, 26, 38], fov: 45, near: 0.05, far: 1200 }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              performance.mark('terrabeyond:3d-ready');
              bindCanvasListeners(gl.domElement);
            }}
          >
            <color attach="background" args={['#040710']} />
            <ambientLight intensity={0.28} />
            <SimulationClockDriver />

            {PRIMARY_SOLAR_SYSTEM_IDS.map((id) => (
              <PlanetMesh
                key={id}
                bodyId={id}
                selectedBodyId={selectedBodyId}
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
                labelController={labelController}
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

            <SceneLabelProjector controller={labelController} />
          </Canvas>

          {/* React-owned projected planet label overlay (no Drei <Html> DOM portals) */}
          {showLabels ? (
            <div
              className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
              aria-label="Projected celestial body labels"
            >
              {PRIMARY_SOLAR_SYSTEM_IDS.map((id) => {
                const body = requireCelestialBody(id);
                const isSelected = selectedBodyId === id;
                return (
                  <div
                    key={id}
                    ref={(el) => labelController.setLabelElement(id, el)}
                    className="pointer-events-auto absolute top-0 left-0"
                    style={{ display: 'none' }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBody(id)}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        isSelected
                          ? 'bg-sky-500 text-slate-950 shadow'
                          : 'border border-slate-700/70 bg-slate-950/85 text-slate-200 hover:bg-sky-500/80 hover:text-slate-950'
                      }`}
                    >
                      {body.name}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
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
