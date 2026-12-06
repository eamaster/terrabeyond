export type GraphNodeKind =
  | 'observation'
  | 'uncertainty'
  | 'engineering_constraint'
  | 'resource_requirement'
  | 'mission_assumption'
  | 'candidate_observation'
  | 'exploration_objective';

export interface EvidenceGraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  bodyId: string;
  detail: string;
  sensitivityWeight: number;
}

export interface EvidenceGraphEdge {
  from: string;
  to: string;
  mechanism: string;
}

export interface EvidenceGraph {
  id: string;
  title: string;
  bodyId: string;
  nodes: EvidenceGraphNode[];
  edges: EvidenceGraphEdge[];
}

export interface GraphImpactTrace {
  focusNodeId: string;
  upstreamNodeIds: string[];
  downstreamNodeIds: string[];
  criticalPathIds: string[];
  sensitivitySummary: string;
}

export const MISSION_EVIDENCE_GRAPHS: readonly EvidenceGraph[] = [
  {
    id: 'graph-mars-ice-isru',
    title: 'Mars Buried Water-Ice Uncertainty -> Return Propellant Architecture',
    bodyId: 'mars',
    nodes: [
      {
        id: 'obs-sharad-mons',
        label: 'SHARAD + MONS Observations',
        kind: 'observation',
        bodyId: 'mars',
        detail: 'MONS senses <=1 m at 500 km; SHARAD senses >15 m depth.',
        sensitivityWeight: 0.9,
      },
      {
        id: 'unc-overburden-depth',
        label: '1-15 m Overburden Depth Uncertainty',
        kind: 'uncertainty',
        bodyId: 'mars',
        detail: 'Exact depth-to-ice in top 1-15 m blind zone is unmeasured across landing zones.',
        sensitivityWeight: 0.95,
      },
      {
        id: 'nbo-hf-gpr',
        label: 'NBO: High-Freq (100-300 MHz) GPR',
        kind: 'candidate_observation',
        bodyId: 'mars',
        detail: 'Resolves 1-15 m overburden depth to <= 1 m.',
        sensitivityWeight: 0.9,
      },
      {
        id: 'eng-extraction-energy',
        label: 'Thermal Extraction & Drill Energy',
        kind: 'engineering_constraint',
        bodyId: 'mars',
        detail: 'Drilling + melting power scales from ~8 kWe (1 m depth) to >30 kWe (12 m depth).',
        sensitivityWeight: 0.85,
      },
      {
        id: 'res-sabatier-h2o',
        label: 'Sabatier CH4/O2 Water Feedstock',
        kind: 'resource_requirement',
        bodyId: 'mars',
        detail: 'Requires ~30 t clean water per crewed Mars Ascent Vehicle.',
        sensitivityWeight: 0.88,
      },
      {
        id: 'mis-earth-imleo',
        label: 'Earth-Departure Mass (IMLEO)',
        kind: 'mission_assumption',
        bodyId: 'mars',
        detail: 'In-situ propellant vs Earth-carried ascent propellant changes IMLEO by >100 t.',
        sensitivityWeight: 0.92,
      },
      {
        id: 'obj-mars-return',
        label: 'Sustainable Crewed Mars Return',
        kind: 'exploration_objective',
        bodyId: 'mars',
        detail: 'NASA Moon to Mars ISRU objective.',
        sensitivityWeight: 1.0,
      },
    ],
    edges: [
      {
        from: 'obs-sharad-mons',
        to: 'unc-overburden-depth',
        mechanism: '1-15 m blind zone leaves overburden depth unconstrained',
      },
      {
        from: 'nbo-hf-gpr',
        to: 'unc-overburden-depth',
        mechanism: 'Targeted observation reduces overburden uncertainty',
      },
      {
        from: 'unc-overburden-depth',
        to: 'eng-extraction-energy',
        mechanism: 'Deeper overburden raises drill mass and conductive thermal loss',
      },
      {
        from: 'eng-extraction-energy',
        to: 'res-sabatier-h2o',
        mechanism: 'Determines viable water production rate (kg/sol)',
      },
      {
        from: 'res-sabatier-h2o',
        to: 'mis-earth-imleo',
        mechanism: 'Dictates whether ascent propellant is made on Mars or launched from Earth',
      },
      {
        from: 'mis-earth-imleo',
        to: 'obj-mars-return',
        mechanism: 'Drives heavy-lift launch cadence and crew return margin',
      },
    ],
  },
  {
    id: 'graph-moon-psr-ice',
    title: 'Lunar South Polar PSR Ice Heterogeneity -> Cryogenic Mobility',
    bodyId: 'moon',
    nodes: [
      {
        id: 'obs-lro-lend-minirf',
        label: 'LEND + Diviner + Mini-RF',
        kind: 'observation',
        bodyId: 'moon',
        detail: 'LEND 10 km footprint vs Mini-RF CPR roughness ambiguity.',
        sensitivityWeight: 0.88,
      },
      {
        id: 'unc-psr-purity',
        label: 'Crater-Scale Ice Purity & Depth',
        kind: 'uncertainty',
        bodyId: 'moon',
        detail: 'Sub-kilometre lateral heterogeneity and H2O vs OH speciation unresolved.',
        sensitivityWeight: 0.93,
      },
      {
        id: 'nbo-rover-drill',
        label: 'NBO: In-Situ Rover Neutron/NIR Drill',
        kind: 'candidate_observation',
        bodyId: 'moon',
        detail: 'Direct 0-1 m core assay inside <110 K PSR.',
        sensitivityWeight: 0.92,
      },
      {
        id: 'eng-cryo-excavation',
        label: '40 K Abrasive Regolith Excavation',
        kind: 'engineering_constraint',
        bodyId: 'moon',
        detail: 'Ice-cemented regolith hardness increases cutting power by >3x.',
        sensitivityWeight: 0.84,
      },
      {
        id: 'res-lunar-lox-lh2',
        label: 'Lunar Polar Water/Propellant',
        kind: 'resource_requirement',
        bodyId: 'moon',
        detail: 'Feedstock for cislunar hydrolox depots.',
        sensitivityWeight: 0.8,
      },
      {
        id: 'obj-artemis-sustained',
        label: 'Sustained Lunar South Pole Presence',
        kind: 'exploration_objective',
        bodyId: 'moon',
        detail: 'Artemis sustained science & propellant infrastructure.',
        sensitivityWeight: 1.0,
      },
    ],
    edges: [
      {
        from: 'obs-lro-lend-minirf',
        to: 'unc-psr-purity',
        mechanism: '10 km averaging & CPR roughness degeneracy leave sub-km distribution uncertain',
      },
      {
        from: 'nbo-rover-drill',
        to: 'unc-psr-purity',
        mechanism: 'In-situ prospecting calibrates orbital neutron/radar signatures',
      },
      {
        from: 'unc-psr-purity',
        to: 'eng-cryo-excavation',
        mechanism: 'Ice-to-regolith cohesion controls mechanical excavator torque & power',
      },
      {
        from: 'eng-cryo-excavation',
        to: 'res-lunar-lox-lh2',
        mechanism: 'Controls net kg/hr water yield inside cold traps',
      },
      {
        from: 'res-lunar-lox-lh2',
        to: 'obj-artemis-sustained',
        mechanism: 'Enables reusable lunar lander refuelling',
      },
    ],
  },
];

export type EvidenceGraphStatus =
  | { status: 'available'; graph: EvidenceGraph }
  | { status: 'unavailable'; bodyId: string; reason: string };

/**
 * Returns body-specific Mission Evidence Graph, or null if no curated graph exists
 * (never substitutes Mars's graph onto another planet).
 */
export function getMissionEvidenceGraph(bodyId: string): EvidenceGraph | null {
  return MISSION_EVIDENCE_GRAPHS.find((g) => g.bodyId === bodyId.toLowerCase()) ?? null;
}

export function getMissionEvidenceGraphStatus(bodyId: string): EvidenceGraphStatus {
  const norm = bodyId.toLowerCase();
  const found = getMissionEvidenceGraph(norm);
  if (found) {
    return { status: 'available', graph: found };
  }
  return {
    status: 'unavailable',
    bodyId: norm,
    reason: `No curated Mission Evidence Graph yet exists for "${norm}" (currently available for: ${MISSION_EVIDENCE_GRAPHS.map((g) => g.bodyId).join(', ')}).`,
  };
}

/**
 * Deterministic BFS upstream/downstream dependency traversal (§23).
 */
export function traceEvidenceGraphImpact(
  graph: EvidenceGraph,
  focusNodeId: string,
): GraphImpactTrace {
  const upstream = new Set<string>();
  const downstream = new Set<string>();

  const upQueue = [focusNodeId];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const edge of graph.edges) {
      if (edge.to === cur && !upstream.has(edge.from)) {
        upstream.add(edge.from);
        upQueue.push(edge.from);
      }
    }
  }

  const downQueue = [focusNodeId];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const edge of graph.edges) {
      if (edge.from === cur && !downstream.has(edge.to)) {
        downstream.add(edge.to);
        downQueue.push(edge.to);
      }
    }
  }

  const focusNode = graph.nodes.find((n) => n.id === focusNodeId);
  const criticalPathIds = [...Array.from(upstream), focusNodeId, ...Array.from(downstream)];

  return {
    focusNodeId,
    upstreamNodeIds: Array.from(upstream),
    downstreamNodeIds: Array.from(downstream),
    criticalPathIds,
    sensitivitySummary: focusNode
      ? `"${focusNode.label}" traces ${upstream.size} upstream driver(s) to ${downstream.size} downstream mission constraint(s) (${criticalPathIds.length} nodes in path).`
      : 'Node not found in evidence graph.',
  };
}

/**
 * Educational overburden-depth scaling model for Mars ISRU extraction power.
 * Rejects invalid non-finite or out-of-range inputs explicitly instead of clamping silently.
 */
export function computeMarsIceOverburdenSensitivity(overburdenDepthM: number): {
  overburdenDepthM: number;
  estimatedExtractionPowerKwe: number;
  requiredSolarArrayAreaM2: number;
  modelClassification: 'educational_conceptual_model';
  isIndependentlyValidated: false;
  disclosure: string;
} {
  if (!Number.isFinite(overburdenDepthM) || overburdenDepthM < 0.2 || overburdenDepthM > 25) {
    throw new Error(
      `Invalid overburdenDepthM (${overburdenDepthM}): expected finite value within [0.2, 25] m.`,
    );
  }
  // Educational conceptual scaling: 6 kWe process base + 2.2 kWe/m thermal/drilling overhead
  const estimatedExtractionPowerKwe = 6 + overburdenDepthM * 2.2;
  // Mars ~586 W/m^2 TOA * 0.45 dust/diurnal factor * 0.25 cell efficiency = ~66 W/m^2 avg
  const requiredSolarArrayAreaM2 = (estimatedExtractionPowerKwe * 1000) / 66;
  return {
    overburdenDepthM,
    estimatedExtractionPowerKwe,
    requiredSolarArrayAreaM2,
    modelClassification: 'educational_conceptual_model',
    isIndependentlyValidated: false,
    disclosure:
      'Educational scaling model only (not independently validated regolith thermal-conductivity mechanics).',
  };
}
