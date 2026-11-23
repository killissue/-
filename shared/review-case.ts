import { z } from "zod";

// 审查池案件（docs/审查池系统归因与能力进化机制.md §8）：缺陷、趋势、优势三类，共用证据、实验与结案流程。
// 引用执行单、批次、批注、双池结论用 id；不复制原始证据，只记录定位。
const text = (max: number) => z.string().trim().min(1).max(max);
const positive = z.number().int().positive();

export const reviewCaseKindSchema = z.enum(["defect", "trend", "strength"]);
export const reviewCaseStatusSchema = z.enum(["open", "awaiting_approval", "confirmed", "rejected", "closed"]);
export const reviewVerdictSchema = z.enum(["verified", "suspected", "undetermined"]);
export const reviewLayerSchema = z.enum(["execution", "taskpack", "skill", "tool", "library"]);
export const causeConfidenceSchema = z.enum(["suspected", "likely", "ruled_out"]);
export const experimentOutcomeSchema = z.enum(["supports", "refutes", "inconclusive"]);
export const resolveDecisionSchema = z.enum(["confirm", "reject", "close"]);

export const observationSchema = z.object({
  ref: text(2000),
  location: z.string().trim().max(200).default(""),
  text: text(1000),
});
export const poolFindingRefSchema = z.object({ run_id: positive, key: text(120), index: z.number().int().nonnegative() });
export const storedPoolFindingSchema = poolFindingRefSchema.extend({ category: z.string(), claim: z.string() });
export const causeSchema = z.object({
  layer: reviewLayerSchema,
  description: text(1000),
  unit_id: z.string().trim().max(200).nullable().default(null),
  unit_version: z.string().trim().max(40).nullable().default(null),
  capability_slug: z.string().trim().max(120).nullable().default(null),
  supporting_evidence: z.array(text(1000)).max(20).default([]),
  contrary_evidence: z.array(text(1000)).max(20).default([]),
  confidence: causeConfidenceSchema.default("suspected"),
});
export const experimentInputSchema = z.object({
  comparison_id: positive.nullable().default(null),
  variable: text(300),
  held_constant: z.array(text(200)).min(1).max(20),
  result: text(1000),
  basis: text(1000),
  outcome: experimentOutcomeSchema,
});
export const experimentSchema = experimentInputSchema.extend({ at: z.iso.datetime() });
export const strengthProfileSchema = z.object({
  goal: text(500), conditions: text(1000), means: text(1000), failure_bounds: text(1000), evidence: text(1000),
});
export const resolutionSchema = z.object({ decision: resolveDecisionSchema, note: text(1000), by: z.literal("user"), at: z.iso.datetime() });

export const reviewCaseRecordSchema = z.object({
  id: positive,
  kind: reviewCaseKindSchema,
  title: text(160),
  fingerprint: z.string().trim().max(120),
  status: reviewCaseStatusSchema,
  verdict: reviewVerdictSchema,
  project_id: positive.nullable(),
  run_ids: z.array(positive).max(50),
  batch_ids: z.array(text(160)).max(50),
  annotation_ids: z.array(positive).max(100),
  pool_findings: z.array(storedPoolFindingSchema).max(50),
  // 执行单 id → 立案时冻结任务包的 SHA-256；单元版本接入前用它定位当时的规划依据。
  task_pack_hashes: z.record(z.string(), z.string()),
  observations: z.array(observationSchema).max(200),
  candidate_causes: z.array(causeSchema).max(30),
  experiments: z.array(experimentSchema).max(50),
  strength_profile: strengthProfileSchema.nullable(),
  lesson_ids: z.array(positive).max(50),
  notes: z.array(z.object({ at: z.iso.datetime(), text: text(1000) })).max(200),
  resolution: resolutionSchema.nullable(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});
export type ReviewCaseRecord = z.infer<typeof reviewCaseRecordSchema>;

export const terminalReviewStatuses: readonly ReviewCaseRecord["status"][] = ["rejected", "closed"];

// 硬约束：没有证据证明执行合规时，不能把技能、工具或设计库判为实锤缺陷。
export function verifiedVerdictProblem(causes: z.infer<typeof causeSchema>[]): string | null {
  const upstream = causes.filter(cause => cause.layer !== "execution" && cause.confidence === "likely");
  if (!upstream.length) return null;
  const executionCleared = causes.some(cause => cause.layer === "execution" && cause.confidence === "ruled_out"
    && cause.supporting_evidence.length + cause.contrary_evidence.length > 0);
  return executionCleared ? null : "判定为已验证前，需要先记录执行层已排除（ruled_out）及其证据，不能直接认定技能、工具或设计库有缺陷";
}

export const reviewCaseLabels = {
  kind: { defect: "缺陷", trend: "趋势", strength: "优势" },
  status: { open: "办理中", awaiting_approval: "待确认", confirmed: "已确认", rejected: "已驳回", closed: "已结案" },
  verdict: { verified: "已验证", suspected: "高度怀疑", undetermined: "未定位" },
  layer: { execution: "执行层", taskpack: "任务包层", skill: "技能层", tool: "工具层", library: "设计库层" },
} as const;
