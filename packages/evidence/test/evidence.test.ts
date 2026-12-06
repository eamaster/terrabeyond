import { describe, expect, it } from 'vitest';
import { CURATED_DATASETS } from '@terrabeyond/providers';
import {
  SEED_RESEARCH_QUESTIONS,
  evaluateQuestionEvidence,
  recommendNextBestObservations,
  runNboSensitivityAnalysis,
} from '../src/index.js';

describe('@terrabeyond/evidence Observation-to-Discovery and NBO engine', () => {
  it('identifies Mars shallow ice 1-15m blind zone and recommends HF GPR', () => {
    const marsQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-mars-buried-ice-isru')!;
    const assessment = evaluateQuestionEvidence(marsQ, CURATED_DATASETS);

    expect(assessment.unresolvedCount + assessment.contradictoryCount).toBeGreaterThan(0);
    const nbo = recommendNextBestObservations(assessment, new Date('2025-01-01T00:00:00Z'));
    expect(nbo.length).toBeGreaterThan(0);
    expect(nbo[0]?.feasibilityPassed).toBe(true);
    expect(nbo[0]?.recommendedModality).toBe('high_frequency_gpr_1_to_15m');
    expect(nbo[0]?.operationalSchedulingDisclaimer).toContain('does NOT command');
  });

  it('rejects physically impossible solid-surface drilling on gas giants before ranking', () => {
    const jupiterDrillQ = {
      ...SEED_RESEARCH_QUESTIONS[1]!,
      id: 'q-jupiter-drill-invalid',
      targetBodyId: 'jupiter',
      requirements: [
        {
          ...SEED_RESEARCH_QUESTIONS[1]!.requirements[2]!,
          id: 'req-jup-drill',
          targetBodyId: 'jupiter',
          spectralOrModalityRequirements: ['in_situ_nir_drill_mass_spec'],
        },
      ],
    };
    const assessment = evaluateQuestionEvidence(jupiterDrillQ, CURATED_DATASETS);
    const nbo = recommendNextBestObservations(assessment);
    expect(nbo[0]?.feasibilityPassed).toBe(false);
    expect(nbo[0]?.compositePriorityIndex).toBe(0);
  });

  it('runs sensitivity analysis across 4 weighting profiles', () => {
    const moonQ = SEED_RESEARCH_QUESTIONS.find((q) => q.id === 'q-moon-psr-water-ice')!;
    const assessment = evaluateQuestionEvidence(moonQ, CURATED_DATASETS);
    const sensitivity = runNboSensitivityAnalysis(assessment);
    expect(sensitivity.length).toBe(4);
    expect(sensitivity[0]?.topOpportunityId).toBeTruthy();
  });
});
