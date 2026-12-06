import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { ComponentDefinition, SpacecraftConfiguration } from '@terrabeyond/domain';
import { getComponentById } from '@terrabeyond/mission';
import {
  SceneLabelProjector,
  useProjectedLabelController,
  type ProjectedLabelController,
} from '../shared3d/ProjectedLabels3D.js';
import { useSafeWebglCanvasListeners } from '../shared3d/webglSafeListeners.js';

export interface Spacecraft3DViewerProps {
  spacecraft: SpacecraftConfiguration;
  selectedComponentId: string | null;
  onSelectComponent: (componentId: string) => void;
  exploded: boolean;
  onToggleExploded: () => void;
  onWebglContextLost?: () => void;
}

interface PlacedMesh {
  key: string;
  component: ComponentDefinition;
  quantity: number;
  unitIndex: number;
  position: [number, number, number];
}

const ZONE_ANCHORS: Record<ComponentDefinition['geometry']['mountZone'], [number, number, number]> =
  {
    aft_propulsion: [0, 0, -4.2],
    core_bus: [0, 0, 0],
    forward_payload: [0, 0, 4.4],
    port_wing: [-5.8, 0, 0.2],
    starboard_wing: [5.8, 0, 0.2],
    dorsal_mast: [0, 2.8, 1.0],
    ventral_radiator: [0, -3.0, -0.5],
  };

function computeModuleLayout(spacecraft: SpacecraftConfiguration, exploded: boolean): PlacedMesh[] {
  const zoneCounts = new Map<string, number>();
  const placed: PlacedMesh[] = [];
  const explodeFactor = exploded ? 1.5 : 1.0;

  for (const mod of spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (!def) continue;

    const zone = def.geometry.mountZone;
    const slot = zoneCounts.get(zone) ?? 0;
    zoneCounts.set(zone, slot + 1);
    const [ax, ay, az] = ZONE_ANCHORS[zone];

    const stackZ =
      zone === 'aft_propulsion' || zone === 'core_bus' || zone === 'forward_payload'
        ? (slot - 0.5) * 1.65
        : 0;
    const stackY = zone === 'port_wing' || zone === 'starboard_wing' ? slot * 1.15 : 0;

    // Render individual physical units cleanly so quantity changes correspond 1:1 to 3D hardware units.
    for (let u = 0; u < mod.quantity; u++) {
      const unitOffset = mod.quantity > 1 ? (u - (mod.quantity - 1) / 2) * 0.95 : 0;
      const ux = zone === 'port_wing' ? -u * 1.6 : zone === 'starboard_wing' ? u * 1.6 : unitOffset;
      const uy = zone === 'dorsal_mast' || zone === 'ventral_radiator' ? u * 0.65 : 0;
      placed.push({
        key: `${def.id}-${u}`,
        component: def,
        quantity: mod.quantity,
        unitIndex: u,
        position: [
          ax * explodeFactor + ux,
          ay * explodeFactor + stackY + uy,
          az * explodeFactor + stackZ,
        ],
      });
    }
  }

  return placed;
}

function ComponentMesh({
  item,
  isSelected,
  onSelect,
}: {
  item: PlacedMesh;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  const { component, position } = item;
  const { shape, dimensionsM, colorHex } = component.geometry;
  const sx = Math.max(0.5, Math.min(7.5, dimensionsM.x * 0.48));
  const sy = Math.max(0.35, Math.min(5.0, dimensionsM.y * 0.48));
  const sz = Math.max(0.5, Math.min(6.0, dimensionsM.z * 0.48));

  const geometry = useMemo(() => {
    switch (shape) {
      case 'cylinder':
        return new THREE.CylinderGeometry(sx * 0.5, sx * 0.5, sy, 20);
      case 'sphere':
        return new THREE.SphereGeometry(Math.max(sx, sy) * 0.45, 20, 16);
      case 'dish':
        return new THREE.ConeGeometry(sx * 0.55, sy * 0.75, 24, 1, true);
      case 'panel':
        return new THREE.BoxGeometry(sx, Math.max(0.1, sy * 0.25), sz);
      case 'truss':
        return new THREE.BoxGeometry(sx * 0.75, sy, sz * 0.75);
      case 'box':
      default:
        return new THREE.BoxGeometry(sx, sy, sz);
    }
  }, [shape, sx, sy, sz]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <group position={position}>
      <mesh
        geometry={geometry}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(component.id);
        }}
      >
        <meshStandardMaterial
          color={colorHex}
          roughness={0.42}
          metalness={0.35}
          wireframe={shape === 'truss'}
          side={shape === 'dish' ? THREE.DoubleSide : THREE.FrontSide}
          emissive={isSelected ? '#22d3ee' : '#000000'}
          emissiveIntensity={isSelected ? 0.45 : 0}
        />
      </mesh>
    </group>
  );
}

function SpacecraftRig({
  spacecraft,
  selectedComponentId,
  onSelectComponent,
  exploded,
  resetSignal,
  reduceMotion,
  labelController,
}: {
  spacecraft: SpacecraftConfiguration;
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
  exploded: boolean;
  resetSignal: number;
  reduceMotion: boolean;
  labelController: ProjectedLabelController;
}) {
  const groupRef = useRef<THREE.Group | null>(null);
  const { camera } = useThree();
  const placed = useMemo(() => computeModuleLayout(spacecraft, exploded), [spacecraft, exploded]);
  const selectedPrimary = useMemo(
    () => placed.find((m) => m.component.id === selectedComponentId && m.unitIndex === 0) ?? null,
    [placed, selectedComponentId],
  );

  useEffect(() => {
    camera.position.set(11.5, 6.8, 12.5);
    camera.lookAt(0, 0, 0);
  }, [camera, resetSignal]);

  useEffect(() => {
    if (!selectedPrimary) {
      labelController.unregisterAnchor('selected-module');
      return;
    }
    const [px, py, pz] = selectedPrimary.position;
    labelController.registerAnchor('selected-module', (out) => {
      out.set(px, py + 0.9, pz);
      if (groupRef.current) {
        groupRef.current.updateMatrixWorld();
        groupRef.current.localToWorld(out);
      }
      return true;
    });
    return () => labelController.unregisterAnchor('selected-module');
  }, [selectedPrimary, labelController]);

  useFrame((_, delta) => {
    if (groupRef.current && !reduceMotion) {
      groupRef.current.rotation.y += delta * 0.08;
    }
  });

  return (
    <>
      <ambientLight intensity={0.65} />
      <directionalLight position={[12, 16, 10]} intensity={1.35} />
      <directionalLight position={[-10, -8, -12]} intensity={0.45} color="#60a5fa" />
      <gridHelper args={[24, 16, '#1e293b', '#0f172a']} position={[0, -5.2, 0]} />
      <group ref={groupRef}>
        {placed.map((item) => (
          <ComponentMesh
            key={item.key}
            item={item}
            isSelected={item.component.id === selectedComponentId}
            onSelect={onSelectComponent}
          />
        ))}
      </group>
      <OrbitControls
        enableDamping={!reduceMotion}
        dampingFactor={0.08}
        minDistance={5}
        maxDistance={35}
      />
      <SceneLabelProjector controller={labelController} />
    </>
  );
}

/**
 * Interactive procedural Three.js modular spacecraft assembly viewer.
 * Handles WebGL context loss, `prefers-reduced-motion`, 1:1 module quantity rendering, and GPU disposal.
 */
export default function Spacecraft3DViewer({
  spacecraft,
  selectedComponentId,
  onSelectComponent,
  exploded,
  onToggleExploded,
  onWebglContextLost,
}: Spacecraft3DViewerProps) {
  const [resetSignal, setResetSignal] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const { contextLost, bindCanvasListeners } = useSafeWebglCanvasListeners(onWebglContextLost);
  const labelController = useProjectedLabelController();

  const selectedMod = useMemo(() => {
    if (!selectedComponentId) return null;
    const mod = spacecraft.modules.find(
      (m) => m.enabled && m.quantity > 0 && m.componentId === selectedComponentId,
    );
    const comp = mod ? getComponentById(mod.componentId) : null;
    return mod && comp ? { name: comp.name.split('(')[0]!.trim(), quantity: mod.quantity } : null;
  }, [spacecraft.modules, selectedComponentId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduceMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <div
      className="space-y-2 rounded-xl border border-slate-200 bg-slate-950 p-3 text-slate-100 dark:border-slate-800"
      data-testid="spacecraft-3d-viewer"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="font-semibold text-cyan-300">
            3D Procedural Modular Spacecraft Assembly
          </span>
          <span className="ml-2 text-slate-300">
            Click subsystem to inspect — conceptual schematic geometry (not CAD/FEA)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleExploded}
            data-testid="spacecraft-3d-explode-btn"
            className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium hover:bg-slate-800"
          >
            {exploded ? 'Assemble' : 'Explode'}
          </button>
          <button
            type="button"
            onClick={() => setResetSignal((n) => n + 1)}
            data-testid="spacecraft-3d-reset-btn"
            className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium hover:bg-slate-800"
          >
            Reset View
          </button>
        </div>
      </div>

      {contextLost ? (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/60 bg-amber-950/50 p-4 text-xs text-amber-200"
        >
          WebGL context lost — switch to 2D Schematic or wait for GPU recovery.
        </div>
      ) : null}

      <div className="relative h-[300px] w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
        <Canvas
          camera={{ position: [11.5, 6.8, 12.5], fov: 44 }}
          dpr={[1, 2]}
          onCreated={({ gl }) => {
            bindCanvasListeners(gl.domElement);
          }}
        >
          <SpacecraftRig
            spacecraft={spacecraft}
            selectedComponentId={selectedComponentId}
            onSelectComponent={onSelectComponent}
            exploded={exploded}
            resetSignal={resetSignal}
            reduceMotion={reduceMotion}
            labelController={labelController}
          />
        </Canvas>
        {selectedMod ? (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div
              ref={(el) => labelController.setLabelElement('selected-module', el)}
              className="pointer-events-none absolute top-0 left-0 whitespace-nowrap rounded bg-slate-950/90 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 shadow ring-1 ring-cyan-500/60"
              style={{ display: 'none' }}
            >
              {selectedMod.name} ×{selectedMod.quantity}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
