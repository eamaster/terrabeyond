import type {
  ComponentDefinition,
  EngineeringConstraint,
  MissionScenario,
  SpacecraftSubsystemCategory,
} from '@terrabeyond/domain';
import { validateMissionCapability } from '../trajectories.js';
import { getComponentById, getTechnologyById } from './catalog.js';

const CORE_REQUIRED_CATEGORIES: readonly SpacecraftSubsystemCategory[] = [
  'command_navigation',
  'structural_mass',
  'communications',
  'propulsion',
  'power_generation',
  'thermal_management',
];

/**
 * Evaluate modular dependencies, incompatibility rules, propulsion regime compatibility,
 * and mission capability boundaries for a `MissionScenario`.
 */
export function validateSpacecraftDependencies(scenario: MissionScenario): EngineeringConstraint[] {
  const constraints: EngineeringConstraint[] = [];
  const enabledModules = scenario.spacecraft.modules.filter((m) => m.enabled && m.quantity > 0);
  const presentCategories = new Set<SpacecraftSubsystemCategory>();
  const resolvedComponents: Array<{ def: ComponentDefinition; quantity: number }> = [];
  const enabledTechIds = new Set<string>();

  for (const mod of enabledModules) {
    const def = getComponentById(mod.componentId);
    if (!def) {
      constraints.push({
        id: `dep-unknown-${mod.componentId}`,
        category: 'dependency',
        label: `Unknown Component (${mod.componentId})`,
        state: 'unsatisfied',
        marginDescription: 'Referenced component ID does not exist in validated catalog.',
        remediationHint: 'Select a valid component from the modular spacecraft catalog.',
        supportingDatasetIds: [],
      });
      continue;
    }
    resolvedComponents.push({ def, quantity: mod.quantity });
    presentCategories.add(def.category);
    enabledTechIds.add(def.technologyId);

    if (mod.quantity < def.minCount || mod.quantity > def.maxCount) {
      constraints.push({
        id: `dep-count-${def.id}`,
        category: 'dependency',
        label: `${def.name} Quantity Bounds`,
        state: 'unsatisfied',
        marginDescription: `Selected quantity ${mod.quantity} outside catalog bounds [${def.minCount}, ${def.maxCount}].`,
        remediationHint: `Adjust quantity within ${def.minCount}-${def.maxCount}.`,
        supportingDatasetIds: [],
      });
    }
  }

  for (const requiredCat of CORE_REQUIRED_CATEGORIES) {
    if (!presentCategories.has(requiredCat)) {
      constraints.push({
        id: `dep-core-${requiredCat}`,
        category: 'dependency',
        label: `Core Subsystem Required: ${requiredCat.replace('_', ' ')}`,
        state: 'unsatisfied',
        marginDescription: `No enabled component supplies mandatory category "${requiredCat}".`,
        remediationHint: `Add at least one component from category "${requiredCat}".`,
        supportingDatasetIds: [],
      });
    }
  }

  // Verify inter-module dependency requirements and mutual incompatibilities.
  for (const { def } of resolvedComponents) {
    for (const reqCat of def.requiresCategories) {
      if (!presentCategories.has(reqCat)) {
        constraints.push({
          id: `dep-req-${def.id}-${reqCat}`,
          category: 'dependency',
          label: `${def.name} Requires ${reqCat.replace('_', ' ')}`,
          state: 'unsatisfied',
          marginDescription: `${def.name} depends on an enabled "${reqCat}" module.`,
          remediationHint: `Enable a module in "${reqCat}" or replace ${def.name}.`,
          supportingDatasetIds: [],
        });
      }
    }

    for (const incompatibleTech of def.incompatibleTechnologyIds) {
      if (enabledTechIds.has(incompatibleTech)) {
        constraints.push({
          id: `dep-incompat-${def.id}-${incompatibleTech}`,
          category: 'dependency',
          label: `Incompatible Technologies (${def.id})`,
          state: 'unsatisfied',
          marginDescription: `${def.name} is incompatible with technology "${incompatibleTech}".`,
          remediationHint: 'Remove or disable one of the conflicting propulsion/subsystem modules.',
          supportingDatasetIds: [],
        });
      }
    }
  }

  // Crewed mission integrity checks.
  const isCrewed = scenario.crewSize > 0 || scenario.missionClass === 'crewed_surface';
  if (isCrewed) {
    for (const crewCat of ['crew_habitat', 'life_support', 'radiation_protection'] as const) {
      if (!presentCategories.has(crewCat)) {
        constraints.push({
          id: `dep-crewed-${crewCat}`,
          category: 'life_support',
          label: `Crewed Mission Requires ${crewCat.replace('_', ' ')}`,
          state: 'unsatisfied',
          marginDescription: `Crewed mission (crewSize=${scenario.crewSize}) cannot operate without ${crewCat}.`,
          remediationHint: `Enable a ${crewCat} module before running crewed mission simulation.`,
          supportingDatasetIds: [],
        });
      }
    }

    if (scenario.spacecraft.habitat.crewCapacity < scenario.crewSize) {
      constraints.push({
        id: 'dep-crew-capacity',
        category: 'life_support',
        label: 'Crew Habitat Capacity Exceeded',
        state: 'unsatisfied',
        marginDescription: `Crew size (${scenario.crewSize}) exceeds habitat nominal capacity (${scenario.spacecraft.habitat.crewCapacity}).`,
        remediationHint: 'Reduce crew size or increase pressurized habitat capability.',
        supportingDatasetIds: [],
      });
    }
  }

  // Solar Electric Propulsion high-power requirement.
  const propRegime = scenario.spacecraft.propulsion.regime;
  const total1AuSolarW = resolvedComponents
    .filter((c) => c.def.category === 'power_generation')
    .reduce((acc, c) => acc + c.def.powerGeneration1AuW * c.quantity, 0);

  if (propRegime === 'solar_electric_low_thrust' && total1AuSolarW < 5000) {
    constraints.push({
      id: 'dep-sep-power',
      category: 'power',
      label: 'Solar Electric Propulsion High-Power Bus Check',
      state: 'unsatisfied',
      marginDescription: `SEP requires >= 5,000 W BOL at 1 AU; configured generation is ${total1AuSolarW.toFixed(0)} W.`,
      remediationHint: 'Add GaAs solar array wing(s) to supply thruster PPU demand.',
      supportingDatasetIds: [],
    });
  }

  const distinctPropRegimes = new Set(
    resolvedComponents
      .filter((c) => c.def.category === 'propulsion' && c.def.propulsionRegime)
      .map((c) => c.def.propulsionRegime!),
  );
  if (distinctPropRegimes.size > 1) {
    constraints.push({
      id: 'dep-mixed-propulsion-regimes',
      category: 'dependency',
      label: 'Mixed Incompatible Propulsion Regimes',
      state: 'unsatisfied',
      marginDescription: `Simultaneous incompatible propulsion regimes selected (${Array.from(distinctPropRegimes).join(', ')}).`,
      remediationHint: 'Select a single cohesive primary propulsion regime.',
      supportingDatasetIds: [],
    });
  }

  // Trajectory compatibility check for propulsion regime & maturity.
  if (!scenario.spacecraft.propulsion.supportsImpulsiveHohmannLambert) {
    constraints.push({
      id: 'prop-non-impulsive-unsupported',
      category: 'propulsion',
      label: `Propulsion Regime Compatibility (${propRegime})`,
      state: 'unsupported',
      marginDescription:
        'TerraBeyond v3.0 uses impulsive Hohmann/Lambert solvers; continuous low-thrust SEP, solar sails, and theoretical propulsion concepts cannot use impulsive delta-v or Tsiolkovsky propellant closure.',
      remediationHint:
        'Select chemical impulsive propulsion for quantitative solver closure, or treat as conceptual architecture study.',
      supportingDatasetIds: [],
    });
  } else {
    const propModules = resolvedComponents.filter((c) => c.def.category === 'propulsion');
    const propTech = propModules[0] ? getTechnologyById(propModules[0].def.technologyId) : null;
    constraints.push({
      id: 'prop-regime-compatible',
      category: 'propulsion',
      label: 'Propulsion & Solver Regime Alignment',
      state: 'satisfied_within_model',
      marginDescription: `Impulsive Isp ${scenario.spacecraft.propulsion.ispSeconds} s (${propTech?.maturity.trlRange ?? 'conceptual'}) aligned with patched-conic solver within two-body assumptions.`,
      remediationHint:
        'Finite-burn losses and cryogenic boiloff remain outside idealized impulse model.',
      supportingDatasetIds: [],
    });
  }

  // Mission destination & class physical capability check.
  const capability = validateMissionCapability(scenario.destinationBodyId, scenario.missionClass);
  if (!capability.valid) {
    constraints.push({
      id: 'mission-capability-unsupported',
      category: 'dependency',
      label: `Target Capability (${scenario.destinationBodyId} / ${scenario.missionClass})`,
      state: 'unsupported',
      marginDescription: capability.reason ?? 'Mission class unsupported for selected target.',
      remediationHint:
        'Switch mission class to flyby or orbiter for gas giants or hostile surfaces.',
      supportingDatasetIds: [],
    });
  }

  return constraints;
}
