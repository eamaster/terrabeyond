import rawComponents from '../../../../scientific-data/spacecraft-components.json' with { type: 'json' };
import rawCredibility from '../../../../scientific-data/model-credibility.json' with { type: 'json' };
import rawTechnologies from '../../../../scientific-data/spacecraft-technologies.json' with { type: 'json' };
import {
  CATALOG_VERSION,
  ComponentDefinitionSchema,
  type ComponentDefinition,
  ModelCredibilityRecordSchema,
  type ModelCredibilityRecord,
  type MissionScenario,
  type PropulsionRegime,
  requireCelestialBody,
  type SpacecraftConfiguration,
  type SpacecraftSubsystem,
  type SpacecraftSubsystemCategory,
  TechnologyDefinitionSchema,
  type TechnologyDefinition,
} from '@terrabeyond/domain';
import { getContextualDefaultDepartureDate } from '../trajectories.js';

function loadValidatedCatalog(): {
  technologies: readonly TechnologyDefinition[];
  components: readonly ComponentDefinition[];
  credibility: readonly ModelCredibilityRecord[];
} {
  const technologies = TechnologyDefinitionSchema.array().parse(rawTechnologies);
  const components = ComponentDefinitionSchema.array().parse(rawComponents);
  const credibility = ModelCredibilityRecordSchema.array().parse(rawCredibility);

  const techIds = new Set(technologies.map((t) => t.id));
  for (const component of components) {
    if (!techIds.has(component.technologyId)) {
      throw new Error(
        `Spacecraft catalog integrity error: component "${component.id}" references unknown technologyId "${component.technologyId}".`,
      );
    }
  }

  return { technologies, components, credibility };
}

const VALIDATED = loadValidatedCatalog();

export const SPACECRAFT_TECHNOLOGIES: readonly TechnologyDefinition[] = VALIDATED.technologies;
export const SPACECRAFT_COMPONENTS: readonly ComponentDefinition[] = VALIDATED.components;
export const MODEL_CREDIBILITY_RECORDS: readonly ModelCredibilityRecord[] = VALIDATED.credibility;

const TECH_MAP = new Map(SPACECRAFT_TECHNOLOGIES.map((t) => [t.id, t]));
const COMP_MAP = new Map(SPACECRAFT_COMPONENTS.map((c) => [c.id, c]));

/** Look up a spacecraft technology definition by ID, or null if absent. */
export function getTechnologyById(id: string): TechnologyDefinition | null {
  return TECH_MAP.get(id) ?? null;
}

/** Look up a spacecraft component definition by ID, or null if absent. */
export function getComponentById(id: string): ComponentDefinition | null {
  return COMP_MAP.get(id) ?? null;
}

/** List all catalog components belonging to a subsystem category. */
export function getComponentsByCategory(
  category: SpacecraftSubsystemCategory,
): ComponentDefinition[] {
  return SPACECRAFT_COMPONENTS.filter((c) => c.category === category);
}

export interface SpacecraftAggregateOverrides {
  propulsionRegimeOverride?: PropulsionRegime;
  ispSecondsOverride?: number;
  pointingCosineFactor?: number;
  systemLossFactor?: number;
  degradationPerYearPct?: number;
  radiatorEmissivity?: number;
  radiatorTempK?: number;
  solarAbsorptance?: number;
  waterRecyclingEfficiency?: number;
  oxygenRecyclingEfficiency?: number;
  sparePartsAllowancePct?: number;
  navigationType?: 'dsn_radiometric_optical' | 'autonomous_optical_research_concept';
  dryMassMarginPct?: number;
  reservePropellantPct?: number;
}

/**
 * Derive a canonical `SpacecraftConfiguration` deterministically from selected modular components
 * without double-counting mass, power, storage, thermal, or payload allocations.
 */
export function buildSpacecraftFromModules(
  id: string,
  name: string,
  modules: SpacecraftSubsystem[],
  overrides: SpacecraftAggregateOverrides = {},
): SpacecraftConfiguration {
  const enabledModules = modules.filter((m) => m.enabled && m.quantity > 0);

  let primaryRegime: PropulsionRegime = overrides.propulsionRegimeOverride ?? 'chemical_impulsive';
  const activeRegimes = new Set<PropulsionRegime>();
  let weightedIspSum = 0;
  let propUnitCount = 0;
  let propulsionLabel = 'Conceptual Chemical Propulsion';

  let solarAreaM2 = 0;
  let weightedEffSum = 0;
  let solarWeightSum = 0;
  let auxNuclearW = 0;

  let storageWh = 0;
  let radiatorAreaM2 = 0;
  let hasHabitat = false;
  let hasStormShelter = false;
  let shieldingGcm2 = 0;
  let hasEclss = false;
  let commsBand: 'S' | 'X' | 'Ka' = 'Ka';
  let antennaDiameterM = 1.5;
  let commsPowerW = 120;
  let payloadMassKg = 0;
  let payloadPowerW = 0;
  const payloadNames: string[] = [];

  for (const mod of enabledModules) {
    const def = getComponentById(mod.componentId);
    if (!def) continue;

    if (def.category === 'propulsion') {
      if (def.propulsionRegime) {
        activeRegimes.add(def.propulsionRegime);
        if (!overrides.propulsionRegimeOverride) {
          primaryRegime = def.propulsionRegime;
        }
      }
      if (def.specificImpulseS) {
        weightedIspSum += def.specificImpulseS * mod.quantity;
        propUnitCount += mod.quantity;
      }
      propulsionLabel = def.name;
    }

    if (def.category === 'power_generation') {
      if (def.solarArrayAreaM2 && def.solarArrayAreaM2 > 0) {
        const area = def.solarArrayAreaM2 * mod.quantity;
        solarAreaM2 += area;
        weightedEffSum += (def.solarCellEfficiency ?? 0.28) * area;
        solarWeightSum += area;
      } else {
        auxNuclearW += def.powerGeneration1AuW * mod.quantity;
      }
    }

    if (def.category === 'energy_storage') {
      storageWh += def.energyCapacityWh * mod.quantity;
    }

    if (def.category === 'thermal_management') {
      radiatorAreaM2 += (def.radiatorAreaM2 ?? 0) * mod.quantity;
    }

    if (def.category === 'crew_habitat') {
      hasHabitat = true;
    }

    if (def.category === 'radiation_protection') {
      hasStormShelter = true;
      shieldingGcm2 += (def.radiationShieldingGcm2 ?? 15) * mod.quantity;
    }

    if (def.category === 'life_support') {
      hasEclss = true;
    }

    if (def.category === 'communications') {
      commsBand = def.communicationsBand ?? commsBand;
      antennaDiameterM = Math.max(antennaDiameterM, def.antennaDiameterM ?? antennaDiameterM);
      commsPowerW = Math.max(commsPowerW, def.powerDemandW * mod.quantity);
    }

    if (def.category === 'scientific_payload' || def.category === 'cargo_logistics') {
      payloadMassKg += def.dryMassKg * mod.quantity;
      payloadPowerW += def.powerDemandW * mod.quantity;
      payloadNames.push(def.name);
    }
  }

  const hasNonImpulsiveProp = Array.from(activeRegimes).some(
    (r) => r !== 'chemical_impulsive' && r !== 'nuclear_thermal_conceptual',
  );
  const ispSeconds =
    overrides.ispSecondsOverride ??
    (propUnitCount > 0 ? Math.round(weightedIspSum / propUnitCount) : 318);
  const solarCellEfficiency = solarWeightSum > 0 ? weightedEffSum / solarWeightSum : 0.29;
  const navType = overrides.navigationType ?? 'dsn_radiometric_optical';

  return {
    id,
    name,
    catalogVersion: CATALOG_VERSION,
    modules,
    propulsion: {
      regime: hasNonImpulsiveProp
        ? (Array.from(activeRegimes).find(
            (r) => r !== 'chemical_impulsive' && r !== 'nuclear_thermal_conceptual',
          ) ?? primaryRegime)
        : primaryRegime,
      ispSeconds,
      propellantTypeLabel: propulsionLabel,
      supportsImpulsiveHohmannLambert:
        !hasNonImpulsiveProp &&
        activeRegimes.size <= 1 &&
        (primaryRegime === 'chemical_impulsive' || primaryRegime === 'nuclear_thermal_conceptual'),
    },
    power: {
      solarArrayAreaM2: solarAreaM2,
      solarCellEfficiency,
      pointingCosineFactor: overrides.pointingCosineFactor ?? 0.95,
      systemLossFactor: overrides.systemLossFactor ?? 0.9,
      degradationPerYearPct: overrides.degradationPerYearPct ?? 1.5,
      auxiliaryNuclearPowerW: auxNuclearW,
    },
    energyStorage: {
      totalCapacityWh: storageWh,
      chargeEfficiency: 0.92,
      dischargeEfficiency: 0.9,
      minReserveSocFraction: 0.2,
    },
    thermal: {
      radiatorAreaM2: radiatorAreaM2,
      emissivity: overrides.radiatorEmissivity ?? 0.88,
      radiatorTempK: overrides.radiatorTempK ?? 280,
      solarAbsorptance: overrides.solarAbsorptance ?? 0.16,
    },
    habitat: {
      crewCapacity: hasHabitat ? 4 : 0,
      shieldingGcm2: hasHabitat ? Math.max(5, shieldingGcm2) : shieldingGcm2,
      hasStormShelter,
    },
    lifeSupport: {
      waterRecyclingEfficiency: overrides.waterRecyclingEfficiency ?? (hasEclss ? 0.94 : 0),
      oxygenRecyclingEfficiency: overrides.oxygenRecyclingEfficiency ?? (hasEclss ? 0.85 : 0),
      sparePartsAllowancePct: overrides.sparePartsAllowancePct ?? (hasEclss ? 12 : 0),
    },
    communications: {
      band: commsBand,
      transmitPowerW: commsPowerW,
      antennaDiameterM,
      requiresRelaysAtTarget: false,
    },
    navigation: {
      type: navType,
      ephemerisFrame: 'ICRF / J2000 Ecliptic',
      limitationNote:
        navType === 'dsn_radiometric_optical'
          ? 'DSN tracking assumed available outside solar conjunction; approach optical nav conceptual.'
          : 'Autonomous optical navigation shown as unverified research concept in v3.0.',
    },
    scientificPayload: {
      instrumentSummary:
        payloadNames.length > 0 ? payloadNames.join(' + ') : 'Engineering bus telemetry only',
      allocatedMassKg: payloadMassKg,
      allocatedPowerW: payloadPowerW,
    },
    isCrewed: hasHabitat,
    dryMassMarginPct: overrides.dryMassMarginPct ?? 15,
    reservePropellantPct: overrides.reservePropellantPct ?? 5,
  };
}

/** Build a physically coherent preset spacecraft configuration for a destination & mission class. */
export function createPresetSpacecraftConfiguration(
  destinationBodyId: string,
  missionClass: MissionScenario['missionClass'],
): SpacecraftConfiguration {
  const body = requireCelestialBody(destinationBodyId);
  const semiMajorAu =
    body.orbital.semiMajorAxisAu.status === 'available' ? body.orbital.semiMajorAxisAu.value : 1.0;
  const isOuterSystem = semiMajorAu >= 4.0;
  const isCrewed = missionClass === 'crewed_surface';

  if (isCrewed) {
    const modules: SpacecraftSubsystem[] = [
      { componentId: 'comp-cmd-avionics', quantity: 1, enabled: true },
      { componentId: 'comp-struct-truss', quantity: 2, enabled: true },
      { componentId: 'comp-comms-xka-hga', quantity: 1, enabled: true },
      { componentId: 'comp-prop-methalox', quantity: 1, enabled: true },
      { componentId: 'comp-tanks-cryo', quantity: 1, enabled: true },
      {
        componentId: 'comp-pwr-solar-rosa',
        quantity: isOuterSystem ? 6 : 2,
        enabled: true,
      },
      { componentId: 'comp-batt-liion', quantity: 3, enabled: true },
      { componentId: 'comp-therm-radiators', quantity: 2, enabled: true },
      { componentId: 'comp-hab-deep-space', quantity: 1, enabled: true },
      { componentId: 'comp-eclss-closedloop', quantity: 1, enabled: true },
      { componentId: 'comp-rad-water-wall', quantity: 1, enabled: true },
      { componentId: 'comp-payload-recon-suite', quantity: 1, enabled: true },
      { componentId: 'comp-cargo-logistics', quantity: 1, enabled: true },
    ];
    return buildSpacecraftFromModules(
      `preset-crewed-${destinationBodyId}`,
      `${body.name} Crewed Reference Vehicle`,
      modules,
    );
  }

  const modules: SpacecraftSubsystem[] = [
    { componentId: 'comp-cmd-avionics', quantity: 1, enabled: true },
    { componentId: 'comp-struct-truss', quantity: 1, enabled: true },
    { componentId: 'comp-comms-xka-hga', quantity: 1, enabled: true },
    { componentId: 'comp-prop-hypergolic', quantity: 1, enabled: true },
    { componentId: 'comp-tanks-storable', quantity: 1, enabled: true },
    {
      componentId: 'comp-pwr-solar-rosa',
      quantity: isOuterSystem ? 3 : 1,
      enabled: true,
    },
    ...(isOuterSystem ? [{ componentId: 'comp-pwr-mmrtg', quantity: 1, enabled: true }] : []),
    { componentId: 'comp-batt-liion', quantity: 1, enabled: true },
    { componentId: 'comp-therm-radiators', quantity: isOuterSystem ? 2 : 1, enabled: true },
    { componentId: 'comp-payload-recon-suite', quantity: 1, enabled: true },
  ];

  return buildSpacecraftFromModules(
    `preset-robotic-${destinationBodyId}-${missionClass}`,
    `${body.name} Reconnaissance ${missionClass === 'flyby' ? 'Flyby Probe' : 'Orbiter'}`,
    modules,
  );
}

/** Build a complete default `MissionScenario` anchored to contextual departure dates and phase timings. */
export function createDefaultMissionScenario(
  destinationBodyId = 'mars',
  missionClass: MissionScenario['missionClass'] = 'crewed_surface',
): MissionScenario {
  const departureBodyId = 'earth';
  const body = requireCelestialBody(destinationBodyId);
  const semiMajorAu =
    body.orbital.semiMajorAxisAu.status === 'available' ? body.orbital.semiMajorAxisAu.value : 1.0;
  const isCislunar = destinationBodyId === 'moon';
  const isMarsCrewed = destinationBodyId === 'mars' && missionClass === 'crewed_surface';
  const isCrewed = missionClass === 'crewed_surface';

  const outboundTransitDays = isCislunar
    ? 4
    : isMarsCrewed
      ? 210
      : Math.max(90, Math.round(182.625 * Math.pow((1 + semiMajorAu) / 2, 1.5)));
  const orbitalStayDays =
    missionClass === 'flyby' ? 0 : isCislunar ? 4 : missionClass === 'crewed_surface' ? 30 : 365;
  const surfaceStayDays =
    missionClass === 'crewed_surface'
      ? isCislunar
        ? 14
        : isMarsCrewed
          ? 490
          : 400
      : missionClass === 'robotic_lander'
        ? 180
        : 0;
  const returnTransitDays = isCrewed ? (isMarsCrewed ? 210 : outboundTransitDays) : 0;

  return {
    id: `scenario-${departureBodyId}-${destinationBodyId}-${missionClass}`,
    scenarioRevision: 1,
    name: `${body.name} ${missionClass.replace('_', ' ')} study`,
    departureBodyId,
    destinationBodyId,
    missionClass,
    departureDateUtc: getContextualDefaultDepartureDate(departureBodyId, destinationBodyId),
    outboundTransitDays,
    orbitalStayDays,
    surfaceStayDays,
    returnTransitDays,
    crewSize: isCrewed ? 4 : 0,
    parkingOrbitAltitudeKm: 250,
    arrivalOrbitAltitudeKm: isCislunar ? 100 : 400,
    eclipseDurationHoursPerDay: isCislunar ? 1.0 : 1.5,
    isruWaterReductionPct: 0,
    spacecraft: createPresetSpacecraftConfiguration(destinationBodyId, missionClass),
  };
}
