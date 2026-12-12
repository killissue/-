import { z } from "zod";

export const styleStageSchema = z.enum(["script", "visual", "direction", "production"]);
export const styleStageNames = { script: "文稿", visual: "视觉规划", direction: "编导", production: "制作" } as const;
const ids = z.array(z.number().int().positive()).max(4);
export const stageStyleSelectionSchema = z.strictObject({
  script: ids.optional(), visual: ids.optional(), direction: ids.optional(), production: ids.optional(),
}).superRefine((selection, ctx) => {
  const all = Object.values(selection).flatMap(items => items ?? []);
  if (new Set(all).size !== all.length) ctx.addIssue({ code: "custom", message: "同一经验只放在一个负责阶段，不重复登记" });
});
export type StageStyleSelection = z.output<typeof stageStyleSelectionSchema>;
export const stageStyleDigestsSchema=z.record(z.string().regex(/^[1-9][0-9]*$/),z.string().regex(/^[0-9a-f]{64}$/));
export const projectStageStyleRecordSchema = z.object({
  version:z.number().int().nonnegative(), stages:stageStyleSelectionSchema, digests:stageStyleDigestsSchema.optional(),
});
export const stageStyleRuleSchema = z.object({
  id: z.number().int().positive(), rule: z.string(), check: z.string(), revision: z.iso.datetime(),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  reverse_case_id:z.number().int().positive().optional(),
});
export const stageStyleSnapshotSchema = z.partialRecord(styleStageSchema, z.array(stageStyleRuleSchema).max(4));
const scene = z.string().trim().min(1).max(120);
const batch = z.string().trim().min(1).max(160);
export const stageStyleTrialSchema = z.strictObject({
  stage: styleStageSchema,
  rule: z.string().trim().min(1).max(320),
  check: z.string().trim().min(1).max(240),
  scene_id: scene, transfer_scene_id: scene,
  baseline_batch_id: batch, accepted_batch_id: batch, transfer_batch_id: batch,
}).superRefine((trial, ctx) => {
  if (trial.scene_id === trial.transfer_scene_id) ctx.addIssue({ code:"custom", message:"迁移必须换一个镜头" });
  if (new Set([trial.baseline_batch_id, trial.accepted_batch_id, trial.transfer_batch_id]).size !== 3)
    ctx.addIssue({ code:"custom", message:"基线、候选和迁移必须使用不同批次" });
});
export const stageStyleSuggestionSchema = stageStyleRuleSchema.extend({
  source: z.string(), matched_terms: z.array(z.string()),
});
export const stageStyleRecommendationSchema = z.object({
  stage:styleStageSchema, query:z.string(), suggestions:z.array(stageStyleSuggestionSchema).max(3),
});
export const stageStyleDraftSchema = z.object({
  stage: styleStageSchema,
  lesson: z.object({ rule:z.string(), why:z.string(), check_text:z.string(), triggers:z.array(z.string()),
    source_project:z.string(), style_stage:styleStageSchema, reverse_case_id:z.number().int().positive().optional(), status:z.literal("candidate") }),
});

export const reverseStyleInputSchema = stageStyleTrialSchema.safeExtend({
  transfer_baseline_batch_id: batch,
  source_mark_name: z.string().trim().min(1).max(120),
  variable: z.string().trim().min(1).max(300),
  held_constant: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
  original_subject: z.string().trim().min(1).max(200),
  transfer_subject: z.string().trim().min(1).max(200),
}).refine(trial=> ![trial.baseline_batch_id,trial.accepted_batch_id,trial.transfer_batch_id].includes(trial.transfer_baseline_batch_id)
  && trial.original_subject.normalize("NFKC").toLowerCase()!==trial.transfer_subject.normalize("NFKC").toLowerCase(),
  "异题迁移需声明不同主体和独立基线");
