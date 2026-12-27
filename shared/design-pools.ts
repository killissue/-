import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
export const poolKindSchema = z.enum(["imagination", "review"]);
export const poolElementSchema = z.object({
  id: text(60),
  title: text(80),
  question: text(260),
  matches: z.array(text(40)).min(1).max(12),
});
export const poolActivationSchema = z.object({
  pool: poolKindSchema,
  registry_version: z.union([z.literal(1),z.literal(2)]),
  task: text(500),
  scene_id: text(160).optional(),
  at: z.iso.datetime(),
  prompt_budget_chars: z.number().int().min(200).max(1600),
  prompt_chars: z.number().int().min(0).max(1600),
  elements: z.array(poolElementSchema).max(4),
  // 与 resource_push 共用同一套经验召回（DU-003）；also_pushed 表示推送也推了同一条。
  lesson_reference: z.object({
    eligible: z.number().int().min(0),
    excluded: z.object({ format: z.number().int().min(0), failed: z.number().int().min(0) }),
    items: z.array(z.object({
      id: z.number().int().positive(), rule: text(300),
      matchedBy: z.array(text(60)).max(5), also_pushed: z.boolean().optional(),
    })).max(5),
  }).optional(),
  batch: z.object({ id: text(160), outputs: z.array(z.object({ label: text(200), ref: text(2000) })).min(1) }).optional(),
});

// Registry ids contain only lower-case letters, digits and hyphens.
export const FREE_HYPOTHESIS_ID = "@free";
const hypothesisSchema = z.object({
  element_id: text(60),
  proposition: text(300),
  mechanism: text(400),
  expected_effect: text(300),
  verify: text(400),
  tradeoff: text(300),
});
export const findingCategorySchema = z.enum([
  "predicted_risk", "hard_error", "evidence_defect", "opportunity", "aesthetic_difference",
]);
const findingSchema = z.object({
  element_id: text(60),
  category: findingCategorySchema,
  claim: text(400),
  action: text(400),
  evidence: z.object({ ref: text(2000), location: text(160), observation: text(400) }).optional(),
});
export const poolResultSchema = z.discriminatedUnion("pool", [
  z.object({ pool: z.literal("imagination"), hypotheses: z.array(hypothesisSchema).max(8), conclusion: text(500) }),
  z.object({ pool: z.literal("review"), findings: z.array(findingSchema).max(8), conclusion: text(500) }),
]);
export const runPoolSchema = z.object({
  activation: poolActivationSchema,
  result: poolResultSchema.optional(),
  reported_at: z.iso.datetime().optional(),
}).superRefine(({ activation, result, reported_at }, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (activation.prompt_chars > activation.prompt_budget_chars) issue("召回内容超过预算");
  if (activation.pool === "imagination" && activation.batch) issue("想象池不能绑定审查批次");
  if (!result) {
    if (reported_at) issue("双池结果缺失");
    return;
  }
  if (activation.pool !== result.pool || !reported_at) issue("双池结果与激活记录不匹配");
  const ids = new Set(activation.elements.map(element => element.id));
  if (result.pool === "imagination") ids.add(FREE_HYPOTHESIS_ID);
  const items = result.pool === "imagination" ? result.hypotheses : result.findings;
  if (items.some(item => !ids.has(item.element_id))) issue(ids.size
    ? `结果必须引用本次召回的要素，可用 element_id 为 ${[...ids].join("、")}`
    : "审查池未命中，请调整任务重试或提交空 findings 和如实说明的 conclusion");
  if (result.pool === "review") {
    const refs = new Set(activation.batch?.outputs.map(output => output.ref));
    for (const finding of result.findings) {
      if (finding.category !== "predicted_risk" && !finding.evidence) issue("实证审查结论需要批次产物与定位");
      if (finding.evidence && !refs.has(finding.evidence.ref)) issue("审查证据必须属于本次绑定的批次");
    }
  }
});

export type RunPool = z.infer<typeof runPoolSchema>;

export const poolLabels = { imagination: "想象池", review: "审查池" } as const;
export const findingLabels = {
  predicted_risk: "预测风险", hard_error: "硬约束错误", evidence_defect: "有证据的缺陷",
  opportunity: "探索机会", aesthetic_difference: "审美分歧",
} as const;

export const runPoolsSchema = z.object({
  imagination: runPoolSchema.optional(),
  review: runPoolSchema.optional(),
}).superRefine((records, ctx) => {
  for (const kind of poolKindSchema.options)
    if (records[kind] && records[kind].activation.pool !== kind)
      ctx.addIssue({ code: "custom", path: [kind], message: "双池记录与槽位不匹配" });
});

type PoolSlots = { design_pool?: RunPool; design_pools?: z.infer<typeof runPoolsSchema> };

export function stepPools(step: PoolSlots): RunPool[] {
  return poolKindSchema.options.flatMap(kind => {
    const record = step.design_pools?.[kind] ?? (step.design_pool?.activation.pool === kind ? step.design_pool : undefined);
    return record ? [record] : [];
  });
}

export function putStepPool(step: PoolSlots, record: RunPool) {
  const records = Object.fromEntries(stepPools(step).map(item => [item.activation.pool, item]));
  step.design_pools = { ...records, [record.activation.pool]: record };
  // Keep the first pool visible to older consumers of the singular field.
  if (!step.design_pool || step.design_pool.activation.pool === record.activation.pool) step.design_pool = record;
}
