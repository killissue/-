import {z} from "zod";
export const resourceStages=["direction","script","visual","production","review"] as const;
export type ResourceStage=typeof resourceStages[number];
export const resourceStageGuidanceSchema=z.object({
  resource_id:z.string().max(80),title:z.string().max(160),stage:z.enum(resourceStages),
  via:z.string().max(80),guidance:z.string().max(400),
  resources:z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/)).max(5),
  skill_slug:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/).optional(),
});
export type ResourceStageGuidance=z.infer<typeof resourceStageGuidanceSchema>;
const id=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
export const stageMetadataSchema=z.object({
  // Targeted classification terms, not arbitrary title fragments or automatically
  // indexed guide text. Data owns the applicability and phase mapping.
  triggers:z.array(z.string().trim().min(3).max(60)).min(1).max(12),
  stages:z.partialRecord(z.enum(resourceStages),z.object({
    guidance:z.string().trim().min(1).max(400),resources:z.array(id).max(5).default([]),
    scene_triggers:z.array(z.string().trim().min(2).max(60)).max(12).optional(),
    skill_slug:id.optional(),
  })),
});
const retrievalTerm=z.string().trim().min(2).max(60);
export const resourceRetrievalSchema=z.object({
  stages:z.array(z.enum(resourceStages)).min(1).max(5).optional(),
  intent:z.array(retrievalTerm).max(16).optional(),
  exclude_when:z.array(retrievalTerm).max(16).optional(),
  film_types:z.array(z.string().trim().min(2).max(40)).max(11).optional(),
  requires_capability:z.array(z.string().trim().min(2).max(80)).max(8).optional(),
});
export type ResourceRetrieval=z.infer<typeof resourceRetrievalSchema>;
