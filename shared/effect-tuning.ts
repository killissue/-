import { z } from "zod";

export const effectRecipePath = /^deliverables\/(?:[a-z0-9_-]+\/)+[a-z0-9_-]+\.fx\.json$/i;
const segmentId = z.string().regex(/^[a-z0-9_-]{1,80}$/i);
export const effectValuesSchema = z.strictObject({
  rebound: z.number().min(.45).max(1.6),
  particles: z.number().int().min(0).max(360),
  bloom: z.number().min(0).max(1.7),
});
export const effectRecipeSchema = z.strictObject({
  format:z.literal("director-desk/amber-fx@1"),
  title:z.string().trim().min(1).max(100),
  segment_id:segmentId,
  fps:z.number().int().min(1).max(60),
  frames:z.number().int().min(24).max(360),
  burst_frame:z.number().int().min(6),
  values:effectValuesSchema,
}).refine(recipe=>recipe.burst_frame<recipe.frames-6,"粒子释放点须落在镜头内");
export const effectTuningSchema = z.object({
  run_id:z.number().int().positive(),batch_id:z.string().min(1).max(160),
  ref:z.string().regex(effectRecipePath),values:effectValuesSchema,
});
export type EffectValues = z.infer<typeof effectValuesSchema>;
export type EffectRecipe = z.infer<typeof effectRecipeSchema>;
