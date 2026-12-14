// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { z } from "../../../../runtime/actions";
import { shotSchema } from "./parse";
import { momentResolutionSchema } from "./scene";

export const reviewOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  project_name: z.string(),
  run_id: z.number().nullable(),
  run_title: z.string().nullable(),
  scene_label: z.string(),
  next_scene_id: z.number().nullable().optional(),
  moment: z.string(),
  moment_resolved: momentResolutionSchema.nullable(),
  criterion: z.string(),
  shots: z.array(shotSchema),
  score_visual: z.number(),
  score_expression: z.number(),
  score_engineering: z.number(),
  problem: z.string(),
  change_needed: z.string(),
  keep: z.string(),
  created_at: z.string(),
});
