import rawResources from '../../../scientific-data/resource-intelligence.json' with { type: 'json' };
import { z } from 'zod';
import { ScientificClassificationSchema, SourceProvenanceSchema } from '@terrabeyond/domain';

export const ResourceIntelligenceEntrySchema = z.object({
  id: z.string().min(1),
  bodyId: z.string().min(1),
  resourceName: z.string().min(1),
  category: z.enum(['water_ice', 'atmospheric_resource', 'minerals', 'solar_energy']),
  evidenceStage: z.enum([
    'demonstrated_in_situ',
    'detected_in_situ_localized',
    'detected_returned_samples',
    'remotely_inferred_and_scarps_observed',
    'remotely_detected',
  ]),
  concentrationEstimate: z.string().min(1),
  accessibilitySummary: z.string().min(1),
  extractionEnergyNote: z.string().min(1),
  trlEstimate: z.number().int().min(1).max(9),
  planetaryProtectionNote: z.string().min(1),
  missionImplication: z.string().min(1),
  supportingDatasetIds: z.array(z.string().min(1)),
  classification: ScientificClassificationSchema,
  provenance: SourceProvenanceSchema,
});

export type ResourceIntelligenceEntry = z.infer<typeof ResourceIntelligenceEntrySchema>;

export const PLANETARY_RESOURCES: readonly ResourceIntelligenceEntry[] =
  ResourceIntelligenceEntrySchema.array().parse(rawResources);

export function getResourcesForBody(bodyId: string): ResourceIntelligenceEntry[] {
  return PLANETARY_RESOURCES.filter((r) => r.bodyId === bodyId.toLowerCase());
}
