import React from 'react';
import type { ComponentDefinition, SpacecraftConfiguration } from '@terrabeyond/domain';
import { getComponentById } from '@terrabeyond/mission';

export interface Spacecraft2DFallbackProps {
  spacecraft: SpacecraftConfiguration;
  selectedComponentId: string | null;
  onSelectComponent: (componentId: string) => void;
  exploded: boolean;
  onToggleExploded: () => void;
}

interface PositionedModule {
  component: ComponentDefinition;
  quantity: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const MOUNT_BASE: Record<ComponentDefinition['geometry']['mountZone'], { x: number; y: number }> = {
  aft_propulsion: { x: 110, y: 150 },
  core_bus: { x: 260, y: 150 },
  forward_payload: { x: 420, y: 150 },
  port_wing: { x: 260, y: 55 },
  starboard_wing: { x: 260, y: 245 },
  dorsal_mast: { x: 355, y: 72 },
  ventral_radiator: { x: 355, y: 228 },
};

const ZONE_INDEX_OFFSET = 22;

/**
 * Interactive accessible 2D SVG schematic of the modular conceptual spacecraft configuration.
 */
export function Spacecraft2DFallback({
  spacecraft,
  selectedComponentId,
  onSelectComponent,
  exploded,
  onToggleExploded,
}: Spacecraft2DFallbackProps) {
  const zoneCounts = new Map<string, number>();
  const positioned: PositionedModule[] = [];

  for (const mod of spacecraft.modules) {
    if (!mod.enabled || mod.quantity <= 0) continue;
    const def = getComponentById(mod.componentId);
    if (!def) continue;

    const zone = def.geometry.mountZone;
    const slot = zoneCounts.get(zone) ?? 0;
    zoneCounts.set(zone, slot + 1);

    const base = MOUNT_BASE[zone];
    const explodeBoost = exploded ? 1.25 : 1.0;
    const dx =
      (base.x - 260) * explodeBoost +
      slot * (zone === 'port_wing' || zone === 'starboard_wing' ? 42 : 0);
    const dy =
      (base.y - 150) * explodeBoost +
      (zone === 'aft_propulsion' || zone === 'core_bus' || zone === 'forward_payload'
        ? (slot - 0.5) * ZONE_INDEX_OFFSET
        : 0);

    const w = Math.max(26, Math.min(82, def.geometry.dimensionsM.y * 12));
    const h = Math.max(20, Math.min(48, def.geometry.dimensionsM.x * 8));

    positioned.push({
      component: def,
      quantity: mod.quantity,
      cx: 260 + dx,
      cy: 150 + dy,
      w,
      h,
    });
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-950 p-3 text-slate-100 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="font-semibold text-cyan-300">2D Conceptual Assembly Schematic</span>
          <span className="ml-2 text-slate-400">
            Schematic layout only — not structural CAD/FEA
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleExploded}
          className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium hover:bg-slate-800"
        >
          {exploded ? 'Assemble View' : 'Explode Zones'}
        </button>
      </div>

      <svg
        viewBox="0 0 540 300"
        role="img"
        aria-label="Conceptual modular spacecraft 2D schematic"
        className="w-full rounded-lg border border-slate-800 bg-slate-900/70"
      >
        <line
          x1="55"
          y1="150"
          x2="485"
          y2="150"
          stroke="#334155"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
        <line
          x1="260"
          y1="30"
          x2="260"
          y2="270"
          stroke="#334155"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />

        <text x="16" y="18" fill="#94a3b8" fontSize="10">
          Aft Propulsion
        </text>
        <text x="225" y="18" fill="#94a3b8" fontSize="10">
          Core Avionics / ECLSS
        </text>
        <text x="410" y="18" fill="#94a3b8" fontSize="10">
          Forward Payload / Hab
        </text>

        {positioned.map(({ component, quantity, cx, cy, w, h }) => {
          const isSelected = component.id === selectedComponentId;
          return (
            <g key={component.id}>
              <rect
                x={cx - w / 2}
                y={cy - h / 2}
                width={w}
                height={h}
                rx={component.geometry.shape === 'sphere' ? h / 2 : 5}
                fill={component.geometry.colorHex}
                fillOpacity={0.85}
                stroke={isSelected ? '#22d3ee' : '#e2e8f0'}
                strokeWidth={isSelected ? 3 : 1}
                className="cursor-pointer"
                onClick={() => onSelectComponent(component.id)}
              />
              <text
                x={cx}
                y={cy + 3}
                textAnchor="middle"
                fill="#020617"
                fontSize="8.5"
                fontWeight="700"
                className="pointer-events-none select-none"
              >
                {component.category.slice(0, 6).toUpperCase()} ×{quantity}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="flex flex-wrap gap-1.5" aria-label="Spacecraft subsystem module selectors">
        {positioned.map(({ component, quantity }) => {
          const active = component.id === selectedComponentId;
          return (
            <button
              key={component.id}
              type="button"
              onClick={() => onSelectComponent(component.id)}
              aria-pressed={active}
              className={`rounded border px-2 py-1 text-[11px] font-medium transition ${
                active
                  ? 'border-cyan-400 bg-cyan-950/70 text-cyan-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
            >
              {component.name.split('(')[0]!.trim()} ×{quantity}
            </button>
          );
        })}
      </div>
    </div>
  );
}
