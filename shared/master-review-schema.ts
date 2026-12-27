import { z } from "zod";
import { fixedRegionSchema } from "./style-observation";

export const masterReviewSchema = z.object({
  skill: z.literal("the-master-prompt"), version: z.union([z.literal(1), z.literal(2)]), goal: z.string(),
  phase: z.enum(["intent", "sample", "verify", "retest", "closed"]), next: z.string(),
  reusable: z.number().int().nonnegative(), batch_id: z.string().nullable(),
  pending: z.array(z.string()), pending_count: z.number().int().nonnegative(), failed: z.array(z.string()),
  fixed_region: fixedRegionSchema.optional(),
});
