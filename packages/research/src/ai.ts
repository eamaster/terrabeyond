import { z } from 'zod';

export const AiExplainRequestSchema = z.object({
  question: z.string().min(3).max(600),
  bodyId: z.string().min(1).max(40),
  deterministicSummary: z.string().min(1).max(2000),
  suppliedDatasetIds: z.array(z.string().min(1).max(160)).max(20),
});
export type AiExplainRequest = z.infer<typeof AiExplainRequestSchema>;

export const AiExplanationResponseSchema = z.object({
  mode: z.enum(['deterministic_template', 'workers_ai_verified']),
  explanation: z.string().min(1),
  keyUncertainties: z.array(z.string().min(1)),
  citedDatasetIds: z.array(z.string().min(1)),
  limitationsDisclosure: z.string().min(1),
});
export type AiExplanationResponse = z.infer<typeof AiExplanationResponseSchema>;

/**
 * Strips prompt-injection patterns and control characters from untrusted external text (§24, §41).
 */
export function sanitizeUntrustedScientificText(raw: string): string {
  let noControls = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    noControls += code < 32 || code === 127 ? ' ' : raw[i];
  }
  return noControls
    .replace(
      /(ignore previous instructions|system:|assistant:|<\/?system>|<\/?tool>)/gi,
      '[redacted]',
    )
    .trim()
    .slice(0, 1500);
}

/**
 * Validates that an AI-generated response does not fabricate dataset citations
 * outside the supplied evidence set.
 */
export function validateAiCitationsAgainstEvidence(
  candidate: AiExplanationResponse,
  suppliedDatasetIds: readonly string[],
): AiExplanationResponse {
  const allowed = new Set(suppliedDatasetIds);
  const verifiedCitations = candidate.citedDatasetIds.filter((id) => allowed.has(id));
  return {
    ...candidate,
    citedDatasetIds: verifiedCitations,
  };
}

/**
 * Guaranteed non-AI deterministic explanation template (§24).
 */
export function generateDeterministicExplanation(req: AiExplainRequest): AiExplanationResponse {
  const cleanQuestion = sanitizeUntrustedScientificText(req.question);
  const cleanSummary = sanitizeUntrustedScientificText(req.deterministicSummary);

  return AiExplanationResponseSchema.parse({
    mode: 'deterministic_template',
    explanation: `Deterministic evidence synthesis for ${req.bodyId}: For question "${cleanQuestion}", current validated records indicate: ${cleanSummary}`,
    keyUncertainties: [
      'Deterministic assessment only (Workers AI disabled or bypassed); heuristic ranking weights are user-configurable and not statistical probabilities.',
      'Missing archive matches must not be interpreted as proof of zero physical observations globally.',
    ],
    citedDatasetIds: req.suppliedDatasetIds.slice(0, 6),
    limitationsDisclosure:
      'Generated strictly from deterministic local calculations and verified catalog metadata; no generative AI model was required.',
  });
}
