import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import horizonsFixture from './fixtures/jpl-horizons-de441.json' with { type: 'json' };
import missionFixture from './fixtures/mission-reference-cases.json' with { type: 'json' };
import spacecraftFixture from './fixtures/spacecraft-reference-cases.json' with { type: 'json' };
import {
  AU_KM,
  GM_KM3_S2,
  PRIMARY_SOLAR_SYSTEM_IDS,
  evaluateFreshnessStatus,
  getTileMatrixDefinition,
  requireCelestialBody,
} from '../packages/domain/src/index.ts';
import {
  computeBodyOrientation,
  computeHeliocentricStateEqj,
} from '../packages/astronomy/src/index.ts';
import {
  computeBodyCoordinateTuple,
  computeFootprintAreaKm2,
  computePlanetaryGreatCircleKm,
  computeRenderSceneState,
  computeVisualRadius,
  getScaleModeMetadata,
  latLonToTileCoord,
  normalizeBodyLongitudeDeg,
  normalizeFootprintAntimeridian,
  planetocentricToPlanetographicLatDeg,
  planetographicToPlanetocentricLatDeg,
  projectEclipticAuToScene,
} from '../packages/visualisation/src/index.ts';
import {
  buildSpacecraftFromModules,
  computeCommunicationsLinkBudget,
  computeHohmannTransfer,
  computeLambertMissionTransfer,
  computePowerAndEnergyBudget,
  computeThermalBudget,
  computeTsiolkovskyMass,
  createDefaultMissionScenario,
  evaluateMissionImpactAssessment,
  integrateBatteryStep,
  runDeterministicMissionSimulation,
  validateMissionCapability,
} from '../packages/mission/src/index.ts';
import { buildSimulationManifest } from '../packages/research/src/index.ts';
import { CURATED_DATASETS } from '../packages/providers/src/index.ts';
import {
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
  runNboSensitivityAnalysis,
} from '../packages/evidence/src/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = path.resolve(__dirname, '../docs/scientific-benchmark-report.md');

function angularErrorArcmin(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  const na = Math.hypot(a.x, a.y, a.z);
  const nb = Math.hypot(b.x, b.y, b.z);
  const dot = Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (na * nb)));
  return ((Math.acos(dot) * 180) / Math.PI) * 60;
}

async function main() {
  let failures = 0;

  // 1. Astronomical Benchmark against JPL Horizons DE441 (40 samples)
  const astroRows: Array<{
    bodyId: string;
    epochUtc: string;
    angleArcmin: number;
    relDistErr: number;
    pass: boolean;
  }> = [];

  for (const rec of horizonsFixture.records) {
    const calc = computeHeliocentricStateEqj(rec.bodyId, new Date(rec.epochUtc));
    const angleArcmin = angularErrorArcmin(calc.positionAu, rec.positionEqjAu);
    const rCalc = Math.hypot(calc.positionAu.x, calc.positionAu.y, calc.positionAu.z);
    const rRef = Math.hypot(rec.positionEqjAu.x, rec.positionEqjAu.y, rec.positionEqjAu.z);
    const relDistErr = Math.abs(rCalc - rRef) / rRef;
    const pass = angleArcmin < 2.0 && relDistErr < 5e-4;
    if (!pass) failures++;
    astroRows.push({ bodyId: rec.bodyId, epochUtc: rec.epochUtc, angleArcmin, relDistErr, pass });
  }

  const maxAngle = Math.max(...astroRows.map((r) => r.angleArcmin));
  const rmsAngle = Math.sqrt(
    astroRows.reduce((s, r) => s + r.angleArcmin * r.angleArcmin, 0) / astroRows.length,
  );
  const maxRelDist = Math.max(...astroRows.map((r) => r.relDistErr));

  // 2. 3D Scientific Consistency Checks
  const epoch = new Date('2025-01-01T00:00:00Z');
  const sceneStates = computeRenderSceneState(PRIMARY_SOLAR_SYSTEM_IDS, epoch, 'overview');
  const overviewOrderOk =
    Math.hypot(
      sceneStates.find((s) => s.bodyId === 'mercury')!.renderPosition.x,
      sceneStates.find((s) => s.bodyId === 'mercury')!.renderPosition.y,
      sceneStates.find((s) => s.bodyId === 'mercury')!.renderPosition.z,
    ) <
      Math.hypot(
        sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.x,
        sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.y,
        sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.z,
      ) &&
    Math.hypot(
      sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.x,
      sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.y,
      sceneStates.find((s) => s.bodyId === 'earth')!.renderPosition.z,
    ) <
      Math.hypot(
        sceneStates.find((s) => s.bodyId === 'neptune')!.renderPosition.x,
        sceneStates.find((s) => s.bodyId === 'neptune')!.renderPosition.y,
        sceneStates.find((s) => s.bodyId === 'neptune')!.renderPosition.z,
      );

  const relRadiusRatio =
    computeVisualRadius('jupiter', 'relative_size') / computeVisualRadius('earth', 'relative_size');
  const expectedRadiusRatio =
    (
      requireCelestialBody('jupiter').physical.equatorialRadiusKm as {
        status: 'available';
        value: number;
      }
    ).value /
    (
      requireCelestialBody('earth').physical.equatorialRadiusKm as {
        status: 'available';
        value: number;
      }
    ).value;
  const relSizeOk = Math.abs(relRadiusRatio - expectedRadiusRatio) < 1e-6;

  const neptuneEph = computeHeliocentricStateEqj('neptune', epoch).positionAu;
  const floatingZero = projectEclipticAuToScene(neptuneEph, 'physical_distance', neptuneEph);
  const floatingOriginOk = Math.hypot(floatingZero.x, floatingZero.y, floatingZero.z) < 1e-12;
  const scaleLabelsOk =
    getScaleModeMetadata('overview').isVisuallyExaggerated &&
    !getScaleModeMetadata('physical_distance').isVisuallyExaggerated;
  const venusOrient = computeBodyOrientation('venus', epoch);
  const venusRetrogradeOk = (venusOrient.obliquityDeg ?? 0) > 170;

  if (!overviewOrderOk || !relSizeOk || !floatingOriginOk || !scaleLabelsOk || !venusRetrogradeOk) {
    failures++;
  }

  // 3. Mission Astrodynamics Benchmarks (Hohmann, Lambert, Mass Conservation, Capability Guards)
  const missionRows: Array<{ id: string; tofDays: number; dvKmS: number; pass: boolean }> = [];
  for (const mc of missionFixture.cases) {
    const res = computeHohmannTransfer(
      mc.departureBodyId,
      mc.destinationBodyId,
      new Date('2026-11-01T00:00:00Z'),
      { ispSeconds: 380, dryMassKg: 25000 },
    );
    const pass =
      Math.abs(res.transferTimeDays - mc.expectedTransferDays) <= mc.toleranceDays &&
      Math.abs(res.totalHeliocentricDeltaVKmS - mc.expectedTotalDvKmS) <= mc.toleranceDvKmS;
    if (!pass) failures++;
    missionRows.push({
      id: mc.id,
      tofDays: res.transferTimeDays,
      dvKmS: res.totalHeliocentricDeltaVKmS,
      pass,
    });
  }

  const lambertMars = computeLambertMissionTransfer(
    'earth',
    'mars',
    new Date('2026-11-01T00:00:00Z'),
    new Date('2027-05-30T00:00:00Z'),
    { ispSeconds: 380, dryMassKg: 25000 },
  );
  const lambertPass = lambertMars.converged && lambertMars.endpointPositionResidualAu < 1e-4;
  if (!lambertPass) failures++;

  const tsiol = computeTsiolkovskyMass(lambertMars.totalPatchedConicDeltaVKmS, 380, 25000);
  const massConservationOk =
    Math.abs(tsiol.wetMassKg - (25000 + tsiol.propellantMassKg)) < 1e-6 &&
    tsiol.propellantMassKg > 0;
  const gasGiantGuardOk =
    !validateMissionCapability('saturn', 'crewed_surface').valid &&
    !validateMissionCapability('jupiter', 'robotic_lander').valid;
  let invalidAssumptionCaught = false;
  try {
    computeTsiolkovskyMass(-1, 380, 25000);
  } catch {
    invalidAssumptionCaught = true;
  }
  if (!massConservationOk || !gasGiantGuardOk || !invalidAssumptionCaught) failures++;

  // 4. Evidence & NBO Benchmark Cases (§42)
  const moonQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-moon-psr-water-ice')!;
  const moonEval = evaluateQuestionEvidence(moonQ, CURATED_DATASETS);
  const caseSufficient =
    moonEval.records.find((r) => r.requirementId === 'req-moon-topography')?.status === 'satisfied';

  const marsQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-mars-buried-ice-isru')!;
  const marsEval = evaluateQuestionEvidence(marsQ, CURATED_DATASETS);
  const marsNbo = recommendNextBestObservations(marsEval);
  const caseContradictoryAndGap =
    marsEval.contradictoryCount > 0 &&
    marsNbo[0]?.recommendedModality === 'high_frequency_gpr_1_to_15m';

  const mercQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-mercury-south-polar-volatiles')!;
  const mercEval = evaluateQuestionEvidence(mercQ, CURATED_DATASETS);
  const caseInsufficientResolution = mercEval.gaps.some(
    (g) => g.gapType === 'insufficient_resolution',
  );

  const venusQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-venus-active-volcanism')!;
  const venusEval = evaluateQuestionEvidence(venusQ, CURATED_DATASETS);
  const caseMissingModalityOrTemporal = venusEval.gaps.length > 0;

  const uranusQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-uranus-heat-flux-oceans')!;
  const uranusEval = evaluateQuestionEvidence(uranusQ, CURATED_DATASETS);
  const caseMissingTemporal = uranusEval.records.some((r) => !r.temporalCoverageSufficient);

  const unknownQ = {
    ...marsQ,
    id: 'bench-unknown',
    targetBodyId: 'pluto',
    archiveSearchCompleteness: 'unsearched' as const,
    requirements: [
      {
        ...marsQ.requirements[0]!,
        id: 'req-pluto-unknown',
        targetBodyId: 'pluto',
        observableQuantity: 'subsurface_ocean_salinity',
      },
    ],
  };
  const caseUnknownArchive =
    evaluateQuestionEvidence(unknownQ, CURATED_DATASETS).records[0]?.status === 'unknown';

  const impossibleSaturnQ = {
    ...moonQ,
    id: 'bench-impossible-saturn',
    targetBodyId: 'saturn',
    requirements: [
      {
        ...moonQ.requirements[2]!,
        id: 'req-saturn-drill',
        targetBodyId: 'saturn',
        spectralOrModalityRequirements: ['in_situ_nir_drill_mass_spec'],
      },
    ],
  };
  const caseUnsuitableInstrument =
    recommendNextBestObservations(evaluateQuestionEvidence(impossibleSaturnQ, CURATED_DATASETS))[0]
      ?.feasibilityPassed === false;

  const sensitivityCheck = runNboSensitivityAnalysis(marsEval).length === 4;

  const evidenceChecks = [
    ['sufficient_evidence (Moon LOLA topography)', caseSufficient],
    ['contradictory_and_gap (Mars SHARAD/MONS -> HF GPR)', caseContradictoryAndGap],
    ['insufficient_resolution (Mercury south pole)', caseInsufficientResolution],
    ['missing_or_incompatible_modality (Venus SAR)', caseMissingModalityOrTemporal],
    ['missing_temporal_coverage (Uranus 1986 flyby)', caseMissingTemporal],
    ['unknown_unsearched_archive (Pluto unsearched)', caseUnknownArchive],
    ['unsuitable_instrument_rejected (Saturn drill)', caseUnsuitableInstrument],
    ['nbo_weight_sensitivity_4_profiles', sensitivityCheck],
  ] as const;

  for (const [, ok] of evidenceChecks) {
    if (!ok) failures++;
  }

  // 5. Planetary Geodesy, Tile Matrix & Freshness Invariant Benchmarks (§26)
  const marsGraphicLat = planetocentricToPlanetographicLatDeg(45, 3396.19, 3376.2);
  const marsCentricRoundTrip = planetographicToPlanetocentricLatDeg(
    marsGraphicLat,
    3396.19,
    3376.2,
  );
  const marsOblateOk =
    Math.abs(marsGraphicLat - 45) > 0.3 && Math.abs(marsCentricRoundTrip - 45) < 1e-9;

  const lonNormOk =
    Math.abs(normalizeBodyLongitudeDeg(195, 'east_180') - -165) < 1e-9 &&
    Math.abs(normalizeBodyLongitudeDeg(195, 'west_360') - 165) < 1e-9;
  const marsTupleOk =
    computeBodyCoordinateTuple('mars', 18.38, 77.58).crsCode === 'urn:ogc:def:crs:EPSG::104905';

  const antimeridianSplit = normalizeFootprintAntimeridian({
    latMinDeg: -10,
    latMaxDeg: 10,
    lonMinDeg: 170,
    lonMaxDeg: 195,
  });
  const antimeridianOk =
    antimeridianSplit.length === 2 &&
    antimeridianSplit[0]!.lonMinDeg === 170 &&
    antimeridianSplit[0]!.lonMaxDeg === 180 &&
    antimeridianSplit[1]!.lonMinDeg === -180 &&
    antimeridianSplit[1]!.lonMaxDeg === -165;

  const distMars = computePlanetaryGreatCircleKm('mars', 0, 0, 0, 10);
  const distEarth = computePlanetaryGreatCircleKm('earth', 0, 0, 0, 10);
  const radiusScalingOk = Math.abs(distMars / distEarth - 3396.19 / 6378.137) < 1e-6;
  const areaMarsKm2 = computeFootprintAreaKm2('mars', {
    latMinDeg: 0,
    latMaxDeg: 10,
    lonMinDeg: 0,
    lonMaxDeg: 10,
  });
  const areaOk = areaMarsKm2 > 300_000 && areaMarsKm2 < 400_000;

  const gibsMatrix = getTileMatrixDefinition('gibs-epsg4326-250m')!;
  const trekMatrix = getTileMatrixDefinition('trek-eq-default028mm-z7')!;
  const gibsKscTile = latLonToTileCoord(gibsMatrix, 3, 28.5729, -80.649);
  const trekJezeroTile = latLonToTileCoord(trekMatrix, 5, 18.38, 77.58);
  const trekTychoTile = latLonToTileCoord(trekMatrix, 5, -43.31, -11.36);
  const tileMatrixOk =
    gibsKscTile.zoom === 3 &&
    gibsKscTile.col === 2 &&
    gibsKscTile.row === 1 &&
    trekJezeroTile.col === 45 &&
    trekJezeroTile.row === 12 &&
    trekTychoTile.col === 29 &&
    trekTychoTile.row === 23;

  const histFreshnessOk =
    evaluateFreshnessStatus(
      {
        deliveryStatus: 'historical_observation',
        observationTimestampUtc: '1991-02-01T00:00:00Z',
        freshnessExpiresAtUtc: '2099-01-01T00:00:00Z',
      },
      Date.UTC(2026, 11, 6),
      false,
    ) === 'historical_observation' &&
    evaluateFreshnessStatus(
      {
        deliveryStatus: 'near_real_time',
        observationTimestampUtc: '2026-12-06T00:00:00Z',
        freshnessExpiresAtUtc: '2026-12-06T01:00:00Z',
      },
      Date.UTC(2026, 12, 6, 2, 0, 0),
      true,
    ) === 'stale';

  const geodesyChecks = [
    ['mars_oblate_planetocentric_planetographic_roundtrip', marsOblateOk],
    ['longitude_domain_normalization_east180_west360', lonNormOk && marsTupleOk],
    ['antimeridian_footprint_splitting', antimeridianOk],
    ['body_radius_great_circle_and_zone_area', radiusScalingOk && areaOk],
    ['wmts_control_points_gibs_512px_trek_256px', tileMatrixOk],
    ['historical_and_stale_freshness_invariants', histFreshnessOk],
  ] as const;

  for (const [, ok] of geodesyChecks) {
    if (!ok) failures++;
  }

  // 6. V3.0 Coupled Spacecraft Systems & Mission Simulation Benchmarks
  const v3Ref = spacecraftFixture.cases;
  const marsScenario = createDefaultMissionScenario('mars', 'crewed_surface');
  const pwr1Au = computePowerAndEnergyBudget(marsScenario, 1.0, 0);
  const pwrMars = computePowerAndEnergyBudget(marsScenario, v3Ref.solarFluxMarsMeanAu, 0);
  const pwrJup = computePowerAndEnergyBudget(marsScenario, v3Ref.solarFluxJupiterMeanAu, 0);
  const inverseSquareOk =
    Math.abs(pwr1Au.solarFluxWM2 - v3Ref.solarFlux1AuWM2) < 0.01 &&
    Math.abs(pwrMars.solarFluxWM2 - v3Ref.solarFluxMarsWM2) < 0.5 &&
    Math.abs(pwrJup.solarFluxWM2 - v3Ref.solarFluxJupiterWM2) < 0.5;

  const negStep = integrateBatteryStep({
    currentSocWh: 10_000,
    solarGenerationW: 500,
    auxiliaryNuclearGenerationW: 0,
    demandW: 1000,
    capacityWh: 24_000,
    reserveSocFloorWh: 4800,
    chargeEfficiency: 0.92,
    dischargeEfficiency: 0.9,
    eclipseHoursPerDay: 2,
    dtDays: 1,
  });
  const batteryEnergyOk =
    negStep.energyConservationResidualWh < 1e-6 &&
    negStep.unmetDemandWh > 0 &&
    negStep.nextSocWh === 0;

  const thermalMars = computeThermalBudget(marsScenario, 1.0);
  const stefanOk =
    Math.abs(
      thermalMars.radiativeRejectionCapacityW - v3Ref.stefanBoltzmannReference.expectedRejectionW,
    ) < 5.0;

  const kaLink = computeCommunicationsLinkBudget(
    'Ka',
    420,
    3.0,
    v3Ref.friisKaBandReference.distanceKm,
  );
  const friisOk =
    Math.abs(kaLink.freeSpacePathLossDb - v3Ref.friisKaBandReference.expectedFsplDb) < 0.1 &&
    Math.abs(kaLink.oneWayLightTimeSec - v3Ref.friisKaBandReference.expectedLightTimeSec) < 0.1 &&
    kaLink.operationalLinkFeasibility === 'unknown';

  const sim1 = runDeterministicMissionSimulation(marsScenario, { maxSteps: 60 });
  const sim2 = runDeterministicMissionSimulation(marsScenario, { maxSteps: 60 });
  const man1 = buildSimulationManifest(marsScenario, sim1, []);
  const man2 = buildSimulationManifest(marsScenario, sim2, []);
  const deterministicOk =
    sim1.lifecycle === 'completed' &&
    sim1.massBudget.isComplete &&
    sim1.manoeuvres.length === 4 &&
    (sim1.massBudget.conservationResidualKg ?? 99) < v3Ref.massConservationMaxResidualKg &&
    man1.digestAlgorithm === 'SHA-256' &&
    man1.deterministicContentHash === man2.deterministicContentHash;

  // Verify vis-viva specific mechanical energy conservation along propagated outbound Keplerian leg!
  const outboundSamples = sim1.samples.filter(
    (s) =>
      s.elapsedDays > 0 &&
      s.elapsedDays <= marsScenario.outboundTransitDays &&
      s.propagationStatus === 'propagated_keplerian',
  );
  const specificEnergies = outboundSamples.map((s) => {
    const rKm =
      Math.hypot(s.positionEclipticAu.x, s.positionEclipticAu.y, s.positionEclipticAu.z) * AU_KM;
    return (s.velocityKmS * s.velocityKmS) / 2 - GM_KM3_S2.sun / rKm;
  });
  const visVivaDrift =
    specificEnergies.length > 2
      ? Math.max(...specificEnergies) - Math.min(...specificEnergies)
      : 999;
  const visVivaRelErr =
    specificEnergies.length > 2 ? visVivaDrift / Math.abs(specificEnergies[0]!) : 999;
  const outboundVisVivaOk = visVivaRelErr < v3Ref.visVivaRelativeTolerance;

  // Verify non-Earth departure returns to departureBodyId and Lunar geocentric dynamics solve cleanly.
  const marsToVenusSim = runDeterministicMissionSimulation(
    {
      ...createDefaultMissionScenario('venus', 'orbiter'),
      departureBodyId: 'mars',
      destinationBodyId: 'venus',
      departureDateUtc: '2029-03-01',
      outboundTransitDays: 220,
      orbitalStayDays: 30,
      surfaceStayDays: 0,
      returnTransitDays: 220,
    },
    { maxSteps: 36 },
  );
  const nonEarthReturnOk =
    marsToVenusSim.lifecycle === 'completed' &&
    marsToVenusSim.samples[marsToVenusSim.samples.length - 1]!.heliocentricDistanceAu > 1.3;

  const moonSim = runDeterministicMissionSimulation(
    createDefaultMissionScenario('moon', 'crewed_surface'),
    { maxSteps: 36 },
  );
  const moonCislunarOk =
    moonSim.lifecycle === 'completed' &&
    moonSim.samples.some((s) => s.propagationStatus === 'geocentric_patched_keplerian');

  const impact = evaluateMissionImpactAssessment(marsScenario, sim1);
  const wingSweep = impact.sensitivitySweeps.find((s) => s.sweepKind === 'component_quantity')!;
  const sensitivityCouplingOk =
    Boolean(wingSweep) &&
    wingSweep.points[1]!.wetMassKg! > wingSweep.points[0]!.wetMassKg! &&
    wingSweep.points[1]!.minPowerMarginW > wingSweep.points[0]!.minPowerMarginW;

  const sepModules = marsScenario.spacecraft.modules.map((m) =>
    m.componentId === 'comp-prop-methalox'
      ? { componentId: 'comp-prop-sep-hall', quantity: 1, enabled: true }
      : m,
  );
  const sepSim = runDeterministicMissionSimulation(
    {
      ...marsScenario,
      spacecraft: buildSpacecraftFromModules('sep-bench', 'SEP Bench', sepModules),
    },
    { maxSteps: 24 },
  );
  const nonImpulsiveGuardOk =
    !sepSim.massBudget.isComplete &&
    sepSim.massBudget.propellantMassKg === null &&
    sepSim.constraints.some((c) => c.state === 'unsupported');

  const spacecraftChecks = [
    ['inverse_square_solar_flux_1au_mars_jupiter', inverseSquareOk],
    ['coupled_negative_daytime_battery_energy_conservation', batteryEnergyOk],
    ['stefan_boltzmann_radiator_rejection', stefanOk],
    ['friis_ka_band_fspl_light_time_and_unknown_comms_ops', friisOk],
    ['manoeuvre_ledger_mass_conservation_and_sha256_replay', deterministicOk],
    ['kepler_outbound_vis_viva_specific_energy_conservation', outboundVisVivaOk],
    ['non_earth_departure_independent_return_trajectory', nonEarthReturnOk],
    ['earth_moon_geocentric_cislunar_propagation', moonCislunarOk],
    ['component_quantity_mass_power_sensitivity_coupling', sensitivityCouplingOk],
    ['non_impulsive_sep_explicit_unsupported_guard', nonImpulsiveGuardOk],
  ] as const;

  for (const [, ok] of spacecraftChecks) {
    if (!ok) failures++;
  }

  const md = [
    '# TerraBeyond Scientific Benchmark Report',
    '',
    `- **Generated At (UTC):** \`${new Date().toISOString()}\``,
    `- **Overall Benchmark Status:** ${failures === 0 ? 'PASS (0 failures)' : `FAIL (${failures} failures)`}`,
    '',
    '## 1. Astronomical Ephemeris vs NASA/JPL Horizons DE441',
    '',
    `- **Sample Size:** ${astroRows.length} state vectors (10 bodies × 4 epochs: 2000, 2020, 2025, 2033)`,
    '- **Reference Frame:** ICRF / J2000 Equatorial (`FRAME`), Heliocentric (`500@10`)',
    '- **Tolerances:** Heliocentric angular error < 2.0 arcmin; relative heliocentric distance error < 5.0e-4',
    `- **Measured Max Angular Error:** ${maxAngle.toFixed(4)} arcmin (RMS: ${rmsAngle.toFixed(4)} arcmin)`,
    `- **Measured Max Relative Distance Error:** ${maxRelDist.toExponential(3)}`,
    '',
    '| Body | Epoch (UTC) | Angle Error (arcmin) | Rel Distance Error | Status |',
    '| :--- | :--- | ---: | ---: | :--- |',
    ...astroRows.map(
      (r) =>
        `| ${r.bodyId} | ${r.epochUtc} | ${r.angleArcmin.toFixed(4)} | ${r.relDistErr.toExponential(2)} | ${r.pass ? 'PASS' : 'FAIL'} |`,
    ),
    '',
    '## 2. 3D Scientific Consistency Checks',
    '',
    `- Overview radial ordering (Mercury < Earth < Neptune): **${overviewOrderOk ? 'PASS' : 'FAIL'}**`,
    `- Relative size Jupiter/Earth equatorial diameter ratio (${relRadiusRatio.toFixed(3)} vs ${expectedRadiusRatio.toFixed(3)}): **${relSizeOk ? 'PASS' : 'FAIL'}**`,
    `- Physical distance floating-origin cancellation: **${floatingOriginOk ? 'PASS' : 'FAIL'}**`,
    `- Scale-mode exaggeration disclosures: **${scaleLabelsOk ? 'PASS' : 'FAIL'}**`,
    `- Venus retrograde obliquity (${venusOrient.obliquityDeg}°): **${venusRetrogradeOk ? 'PASS' : 'FAIL'}**`,
    '',
    '## 3. Preliminary Mission Astrodynamics Benchmarks',
    '',
    '| Case | Measured TOF (days) | Measured Total Δv (km/s) | Status |',
    '| :--- | ---: | ---: | :--- |',
    ...missionRows.map(
      (m) =>
        `| ${m.id} | ${m.tofDays.toFixed(2)} | ${m.dvKmS.toFixed(3)} | ${m.pass ? 'PASS' : 'FAIL'} |`,
    ),
    `| lambert-earth-mars-210d | ${lambertMars.timeOfFlightDays.toFixed(1)} | ${lambertMars.totalPatchedConicDeltaVKmS.toFixed(3)} (residual ${lambertMars.endpointPositionResidualAu.toExponential(2)} AU) | ${lambertPass ? 'PASS' : 'FAIL'} |`,
    '',
    `- Tsiolkovsky mass conservation: **${massConservationOk ? 'PASS' : 'FAIL'}**`,
    `- Gas/ice giant landing guard & invalid negative Δv guard: **${gasGiantGuardOk && invalidAssumptionCaught ? 'PASS' : 'FAIL'}**`,
    '',
    '## 4. Evidence & Next Best Observation Benchmarks',
    '',
    ...evidenceChecks.map(([name, ok]) => `- \`${name}\`: **${ok ? 'PASS' : 'FAIL'}**`),
    '',
    '## 5. Planetary Geodesy, Tile Matrix & Freshness Invariants',
    '',
    ...geodesyChecks.map(([name, ok]) => `- \`${name}\`: **${ok ? 'PASS' : 'FAIL'}**`),
    '',
    '## 6. V3.0.0 Spacecraft Systems & Mission Simulation Benchmarks',
    '',
    ...spacecraftChecks.map(([name, ok]) => `- \`${name}\`: **${ok ? 'PASS' : 'FAIL'}**`),
    '',
  ].join('\n');

  await fs.mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await fs.writeFile(REPORT_PATH, md, 'utf8');
  console.log(
    `Scientific benchmark finished: ${failures === 0 ? 'ALL PASSED' : `${failures} FAILED`}. Max angle err=${maxAngle.toFixed(4)} arcmin, max rel dist err=${maxRelDist.toExponential(3)}`,
  );
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
