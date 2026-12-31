import { z } from "zod";
import { STYLE_FAMILIES } from "./style-tree";

// Controlled outcome IDs, not trigger words. Only the planning agent reads the brief.
export const capabilityEffects = [
  "spatial-geometry", "spatial-material", "spatial-shot", "planar-graphics", "caption-overlay",
  "contact-motion", "persistent-deformation", "dust-emission", "spark-emission",
  "audio-synthesis", "heat-appearance", "custom",
] as const;
const token = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const extensionEffect = z.string().regex(/^ext:[a-z][a-z0-9-]{0,47}$/);
const builtInEffect = z.enum(capabilityEffects);
const effect = z.union([builtInEffect, extensionEffect]).describe(
  "受控结果：spatial-geometry 三维模型 / spatial-material 三维材质 / spatial-shot 三维镜头 / planar-graphics 平面图形 / caption-overlay 平面字幕 / contact-motion 接触与运动 / persistent-deformation 永久形变 / dust-emission 扬尘 / spark-emission 火星 / audio-synthesis 音效 / heat-appearance 热感 / custom 尚无分类，扩展类型须使用稳定的 ext:slug。",
);
const dimension = z.enum(["2d", "3d", "audio", "any"]);
const mode = z.enum(["authored", "simulation"]).describe("authored=可见效果；simulation=明确要求物理求解");
const formats = z.array(token).max(12);
const note = z.string().trim().min(1).max(300);
const key = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const provider = z.string().trim().min(1).max(120);
export const capabilityContractSchema = z.strictObject({
  id: key, effect: z.union([builtInEffect.exclude(["custom"]), extensionEffect]), dimension, mode,
  accepts: formats, produces: formats.min(1),
  gives: note, applies_when: note, boundary: note, check: note,
  // Reference-only suggestions. Never used as a compatibility gate or style lock.
  style_hints: z.object({
    families:z.array(z.enum(STYLE_FAMILIES)).min(1).max(8),
    examples:z.array(z.object({
      name:z.string().trim().min(1).max(80),
      fit:z.enum(["demonstrated","potential"]),
      note,
      resource_ids:z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]*$/)).max(8).default([]),
      style_refs:z.array(z.object({system_id:token,id:z.string().regex(/^styles\/[a-z0-9][a-z0-9._-]*$/)})).max(6).default([]),
    })).min(1).max(12),
  }).optional(),
});
export const capabilityContractsSchema = z.array(capabilityContractSchema).max(20)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, "同一工具的契约 id 不能重复");
export const capabilityNeedSchema = z.strictObject({
  key, subject: z.string().trim().min(1).max(120),
  effect, dimension, mode, outcome: note,
  output: token.optional(),
  inputs: formats.default([]).describe("这个对象当前已有的输入格式，不填尚未产生的产物"),
  inputs_from: z.array(z.strictObject({need:key, format:token})).max(6).optional()
    .describe("尚未生成的上游产物。填写同一小目标内的能力 need key 及其声明的 output，不当作已经可用。"),
  priority: z.enum(["required", "optional"]).default("required"),
});
export const capabilityMatchInput = z.strictObject({
  needs: z.array(capabilityNeedSchema).min(1).max(12),
  exclude: z.array(provider).max(30).default([]),
}).superRefine(({ needs }, ctx) => {
  if (new Set(needs.map(item => item.key)).size !== needs.length)
    ctx.addIssue({ code: "custom", message: "能力需求 key 不能重复" });
  const prior = new Map<string, z.output<typeof capabilityNeedSchema>>();
  for (const need of needs) {
    const used = new Set<string>();
    for (const link of need.inputs_from ?? []) {
      const source = prior.get(link.need);
      if (!source || source.output !== link.format || used.has(link.format) || need.inputs.includes(link.format))
        ctx.addIssue({code:"custom",message:need.key+" 的上游必须在前、输出类型必须相同且不得与已有输入重复："+link.need});
      used.add(link.format);
    }
    prior.set(need.key,need);
  }
});

export const capabilityChoice = z.strictObject({
  need: key, slug: provider, route: key, version: z.string().max(240), reason: note,
});
const candidateSchema = z.object({
  slug: provider, name: z.string(), version: z.string(),
  integration: z.enum(["wired", "registered-manual"]),
  contract: capabilityContractSchema, missing_inputs: formats,
  readiness: z.enum(["needs-input", "waiting-upstream", "check-local", "check-install"]),
  upstream_inputs: formats.optional(),
});
export const capabilityMatchResult = z.object({
  results: z.array(z.object({
    need: capabilityNeedSchema,
    candidates: z.array(candidateSchema).max(6),
    omitted: z.number().int().nonnegative(),
    gap: z.enum(["no-contract", "incompatible", "excluded", "needs-input"]).nullable(),
  })),
});
export const capabilityPlanSchema = z.strictObject({
  scene_id: z.string().trim().min(1).max(160).optional(),
  query: capabilityMatchInput,
  choices: z.array(capabilityChoice).max(12).default([]),
});
export const frozenCapabilityMatchSchema = z.object({
  ...capabilityMatchResult.shape,
  recorded_at: z.iso.datetime(),
  evidence_gate: z.literal(1).optional(),
});
export type CapabilityContract = z.output<typeof capabilityContractSchema>;
export type CapabilityQuery = z.output<typeof capabilityMatchInput>;
export type CapabilityProvider = {
  // Internal only. Missing/sparse evidence is neutral and never blocks a route.
  routeScores?: ReadonlyMap<string, number>;
  slug: string; name: string; version: string; status: "wired" | "registered-manual"; contracts: CapabilityContract[];
};

export function matchCapabilityNeeds(query: CapabilityQuery, providers: CapabilityProvider[]): z.output<typeof capabilityMatchResult> {
  const excluded = new Set(query.exclude);
  const scores = new Map(providers.map(p => [p.slug,p.routeScores] as const));
  return { results: query.needs.map(need => {
    const routes = providers.flatMap(row => row.contracts.filter(contract => contract.effect === need.effect)
      .map(contract => ({ row, contract })));
    const compatible = routes.filter(({ contract }) =>
      (contract.dimension === "any" || contract.dimension === need.dimension) &&
      (need.mode === "authored" || contract.mode === "simulation") &&
      (!need.output || contract.produces.includes(need.output)) &&
      (need.inputs_from ?? []).every(link => contract.accepts.includes(link.format)));
    const matches = compatible.filter(({ row }) => !excluded.has(row.slug)).map(({ row, contract }) => {
      const planned = (need.inputs_from ?? []).map(link => link.format);
      const missing_inputs = contract.accepts.filter(input => !need.inputs.includes(input) && !planned.includes(input));
      const readiness = missing_inputs.length ? "needs-input" : planned.length ? "waiting-upstream" : row.status === "wired" ? "check-local" : "check-install";
      return { slug: row.slug, name: row.name, version: row.version, integration: row.status, contract, missing_inputs, readiness, ...(planned.length && {upstream_inputs:planned}) } as const;
    }).sort((a, b) => a.missing_inputs.length - b.missing_inputs.length ||
      Number(b.integration === "wired") - Number(a.integration === "wired") ||
      (scores.get(b.slug)?.get(b.contract.id) ?? 0.5) - (scores.get(a.slug)?.get(a.contract.id) ?? 0.5) ||
      a.slug.localeCompare(b.slug) || a.contract.id.localeCompare(b.contract.id));
    return { need, candidates: matches.slice(0, 6), omitted: Math.max(0, matches.length - 6),
      gap: !routes.length ? "no-contract" : !compatible.length ? "incompatible" : !matches.length ? "excluded"
        : matches.every(match => match.missing_inputs.length > 0) ? "needs-input" : null };
  }) };
}

export const capabilityStepViewSchema = z.object({
  key: z.string(), scene_id: z.string().optional(), recorded_at: z.iso.datetime(),
  results: capabilityMatchResult.shape.results,
  evidence_required: z.array(z.string()).optional(),
  choices: z.array(capabilityChoice.extend({ usage: z.object({
    slug: provider, name: z.string(), version: z.string(), at: z.iso.datetime(),
    evidence: z.string().optional(), kind: z.enum(["skill", "capability"]),
  }).nullable() })),
});


const artifactRef = z.string().trim().min(1).max(500);
export const capabilityEvidenceInput = z.strictObject({
  goal_key: z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/i),
  need: key, ref: artifactRef, note,
  inputs: z.array(artifactRef).max(6).default([]),
  render_receipt: artifactRef.optional(),
});
export const capabilityEvidenceInputs = z.array(capabilityEvidenceInput).max(32)
  .refine(rows=>new Set(rows.map(row=>JSON.stringify([row.goal_key,row.need]))).size===rows.length,"同一能力需求只接受一份验收证据");
const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const capabilityEvidenceSchema = z.array(capabilityEvidenceInput.extend({
  digest:sha, receipt_digest:sha.optional(), kind:z.enum(["mesh-cache","visual-review","artifact"]),
})).max(32);
