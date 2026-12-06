import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export type WorldPositionGetter = (out: THREE.Vector3) => boolean;

export interface ProjectedLabelController {
  registerAnchor: (id: string, getWorldPos: WorldPositionGetter) => void;
  unregisterAnchor: (id: string) => void;
  setLabelElement: (id: string, el: HTMLElement | null) => void;
  projectAll: (camera: THREE.Camera, width: number, height: number) => void;
}

const SCRATCH_POS = new THREE.Vector3();

/**
 * Pure React-managed 3D-to-2D overlay projector replacing `@react-three/drei`'s `<Html>`
 * so zero nested React roots or imperative `appendChild`/`removeChild` calls mutate
 * `<Canvas>` wrappers during React 19 view transitions.
 */
export function useProjectedLabelController(): ProjectedLabelController {
  const anchorsRef = useRef<Map<string, WorldPositionGetter>>(new Map());
  const elementsRef = useRef<Map<string, HTMLElement>>(new Map());

  return useMemo<ProjectedLabelController>(
    () => ({
      registerAnchor(id, getWorldPos) {
        anchorsRef.current.set(id, getWorldPos);
      },
      unregisterAnchor(id) {
        anchorsRef.current.delete(id);
        const el = elementsRef.current.get(id);
        if (el) el.style.display = 'none';
      },
      setLabelElement(id, el) {
        if (el) {
          elementsRef.current.set(id, el);
        } else {
          elementsRef.current.delete(id);
        }
      },
      projectAll(camera, width, height) {
        if (width <= 0 || height <= 0) return;
        for (const [id, el] of elementsRef.current) {
          const getter = anchorsRef.current.get(id);
          if (!getter || !getter(SCRATCH_POS)) {
            el.style.display = 'none';
            continue;
          }
          SCRATCH_POS.project(camera);
          if (
            SCRATCH_POS.z > 1 ||
            SCRATCH_POS.z < -1 ||
            !Number.isFinite(SCRATCH_POS.x) ||
            !Number.isFinite(SCRATCH_POS.y)
          ) {
            el.style.display = 'none';
            continue;
          }
          const x = (SCRATCH_POS.x * 0.5 + 0.5) * width;
          const y = (-SCRATCH_POS.y * 0.5 + 0.5) * height;
          el.style.display = '';
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
      },
    }),
    [],
  );
}

/** R3F child component updating sibling React overlay label positions every rendered frame. */
export function SceneLabelProjector({ controller }: { controller: ProjectedLabelController }) {
  const { camera, size } = useThree();

  useEffect(() => {
    controller.projectAll(camera, size.width, size.height);
  }, [controller, camera, size.width, size.height]);

  useFrame(() => {
    controller.projectAll(camera, size.width, size.height);
  });

  return null;
}
