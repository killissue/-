import { z } from "zod";
import { filmTypeSchema } from "./film-types";
import { STYLE_FAMILIES, STYLE_GRADES } from "./style-tree";
import { styleDnaSchema } from "./style-dna";

// 设计系统综合体：设计系统与单元的清单格式（docs/设计系统综合体方案.md §2–3）。
// - 上游设计系统（OpenDesign、官方、底座）只读，登记在 library/design-systems/registry.json；
// - core、用户自建、派生的设计系统在各自目录写 system.json；
// - 单元（技能、工具、模板、算法、数据……）在所属设计系统目录下写 unit.json。
export const UNIT_SCHEMA = "director-unit/v1" as const;
export const SYSTEM_SCHEMA = "director-design-system/v1" as const;
export const VENDORED_INDEX_SCHEMA = "director-design-system-index/v1" as const;

export const unitKindSchema = z.enum(["skill", "tool", "template", "algorithm", "dataset", "guide", "recipe", "lesson", "standard", "style"]);
export const unitStatusSchema = z.enum(["candidate", "verified", "deprecated"]);
export const systemOriginSchema = z.enum(["vendored", "core", "user", "fork"]);
export const systemBadgeSchema = z.enum(["official", "base", ""]);
// 由现有资料目录投影出的单元来源（第 2 期）：不复制文件，扫描时按目录生成单元。
// 旧清单可能仍声明 openmotion；仅保留读取旧清单的 schema 兼容，已无目录投影。
export const catalogSourceSchema = z.enum(["guides", "openmotion", "design-assets"]);

export const systemIdSchema = z.string().max(80).regex(/^[a-z0-9][a-z0-9._-]*$/, "只能使用小写字母、数字、点、下划线和连字符");
export const unitIdSchema = z.string().max(160).regex(/^[a-z]+\/[a-z0-9][a-z0-9._-]*$/, "单元 id 形如 <类型复数>/<名称>，例如 algorithms/music-beats");
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "版本号格式为 x.y.z");
const relPathSchema = z.string().min(1).max(300).refine(
  path => !path.startsWith("/") && !path.startsWith("\\") && !/^[A-Za-z]:/.test(path) && !path.split(/[\\/]/).includes(".."),
  "只能是相对路径，不能越出所在目录",
);
const label = (max: number) => z.string().trim().min(1).max(max);

export const sourceSchema = z.object({
  origin: z.string().max(200).default(""),
  url: z.string().max(500).default(""),
  license: z.string().max(200).default(""),
  attribution: z.string().max(500).default(""),
});

// 判断标准（kind = standard，路线图阶段 E，《AI 设计判断与意图控制内核》§3）：
// - baseline 底线：engineering 工程硬约束（失败原则上阻止交付）或 design-default 设计默认约束（可为明确的艺术意图设例外）；
// - goal 目标：按任务意图检查的具体关系；
// - exploration 探索：发现设计机会，默认不自动覆盖现有作品。
// 触发词写在单元的 triggers；pool 表示由想象池或审查池按触发词召回（element_id 为召回记录里的要素 id，order 决定同分时的顺序）。
// reflex 惯性：模型容易落入的默认套路（借鉴 Nutlope/hallmark 的 Reflex gates），有理由就可以推翻，但必须留记录；
// finish 收尾：工艺细节，只提示，从不阻止交付。
export const standardClassSchema = z.enum(["baseline", "goal", "exploration", "reflex", "finish"]);
export const standardBodySchema = z.object({
  class: standardClassSchema,
  baseline_type: z.enum(["engineering", "design-default"]).optional(),
  question: label(260),
  applies_when: z.array(label(200)).min(1).max(12),
  evidence: z.array(label(60)).min(1).max(12),
  failure: label(300),
  severity: z.enum(["low", "medium", "high"]),
  override_policy: z.enum(["none", "explainable", "user-approved"]),
  suggested_actions: z.array(label(80)).max(12).default([]),
  pool: z.object({
    kind: z.enum(["imagination", "review"]),
    element_id: z.string().min(1).max(60).regex(/^[a-z0-9][a-z0-9-]*$/, "要素 id 只能使用小写字母、数字和连字符"),
    order: z.number().int().min(1).max(999),
  }).optional(),
}).superRefine((body, ctx) => {
  if (body.class === "baseline" && !body.baseline_type) ctx.addIssue({ code: "custom", path: ["baseline_type"], message: "底线标准需要写明 engineering 或 design-default" });
  if (body.class !== "baseline" && body.baseline_type) ctx.addIssue({ code: "custom", path: ["baseline_type"], message: "只有底线标准才有 baseline_type" });
  if (body.baseline_type === "engineering" && body.override_policy !== "none") ctx.addIssue({ code: "custom", path: ["override_policy"], message: "工程硬约束不允许例外（override_policy 应为 none）" });
  if (body.class === "reflex" && body.override_policy === "none") ctx.addIssue({ code: "custom", path: ["override_policy"], message: "惯性标准有理由就可以推翻（override_policy 不能为 none）" });
  if (body.class === "finish" && (body.severity !== "low" || body.override_policy === "none")) ctx.addIssue({ code: "custom", path: ["severity"], message: "收尾检查只提示不拦截（severity 应为 low，且可推翻）" });
});
// 影片风格（kind = style，id 形如 styles/<名称>；借鉴 lemomo-ai/lemo-opuscar 的 STYLE.md 分工）：
// 只写画面看起来、听起来什么样和招牌动作，不写内容和顺序——故事来自项目。
// 改风格时分三档：essence 本质（不能改，改了就是另一种风格）、adjustable 可放心改、character 会改变性格（需要用户确认）。
const styleKeySchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "键名只能使用小写字母、数字和连字符，以字母开头");
const styleKnobSchema = z.object({ key: styleKeySchema, label: label(60), description: z.string().trim().max(300).default(""), options: z.array(label(80)).max(10).default([]) });
export const filmStyleBodySchema = z.object({
  category: label(40),
  look: z.object({
    palette: label(400),
    typography: z.string().trim().max(400).default(""),
    materials: z.string().trim().max(400).default(""),
    rendering: label(600),
  }),
  camera: z.string().trim().max(600).default(""),
  rhythm: z.string().trim().max(400).default(""),
  sound: label(600),
  signature_moves: z.array(label(200)).min(1).max(12),
  suits: z.array(label(80)).min(1).max(20),
  avoid_for: z.array(label(80)).max(20).default([]),
  essence: z.array(label(300)).min(1).max(10),
  adjustable: z.array(styleKnobSchema).min(1).max(20),
  character: z.array(styleKnobSchema).max(20).default([]),
  // 语义风格树挂位（shared/style-tree.ts）：大类 family、中类即本单元、小类 techniques 手法标签。
  // grade 是供给可信度，与 status 的批次证据门分开；measure_targets 是量尺/审查按 ref 联动的核对项。
  semantic: z.object({
    family: z.enum(STYLE_FAMILIES),
    techniques: z.array(label(40)).min(1).max(16),
    grade: z.enum(STYLE_GRADES).default("candidate"),
    measure_targets: z.array(label(200)).max(12).default([]),
    evidence_projects: z.array(z.number().int().positive()).max(20).default([]),
    resource_ids: z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/)).max(20).optional(),
  }).optional(),
  // 风格 DNA（逆向登记）：tokens/定性/效果三维全填+motion 时序，见 shared/style-dna.ts
  dna: styleDnaSchema.optional(),
  frame: z.object({ width: z.number().int().min(16).max(7680), height: z.number().int().min(16).max(7680), fps: z.number().min(1).max(120) }).optional(),
  // 样片与剧照（相对单元目录）；扫描时检查文件存在，并计入内容哈希
  demo: z.object({ film: relPathSchema.optional(), stills: z.array(relPathSchema).max(12).default([]), note: z.string().trim().max(300).default("") }).optional(),
}).superRefine((body, ctx) => {
  const keys = [...body.adjustable, ...body.character].map(item => item.key);
  const dup = keys.find((key, index) => keys.indexOf(key) !== index);
  if (dup) ctx.addIssue({ code: "custom", path: ["adjustable"], message: `「${dup}」不能同时出现两次，也不能既可放心改又会改变性格` });
});
export type FilmStyleBody = z.output<typeof filmStyleBodySchema>;

export const standardClassLabels = { baseline: "底线标准", goal: "目标标准", exploration: "探索标准", reflex: "惯性标准", finish: "收尾检查" } as const;
export type StandardBody = z.output<typeof standardBodySchema>;

// 状态流转（综合体第 3 期，路线图 §4 决策 1）：candidate → verified 需要已验收的交付批次作证据；
// production_ready 只能加在 verified 单元上，并写齐适用条件、依赖版本、复现方式、最低验收和回退方式。
export const unitEvidenceSchema = z.object({ run_id: z.number().int().positive(), batch_id: z.string().min(1).max(160) });
export const productionReadySchema = z.object({
  applies_when: z.array(label(200)).min(1).max(20),
  dependencies: z.array(label(200)).max(40),
  reproduce: label(1000),
  acceptance: z.array(label(300)).min(1).max(20),
  rollback: label(1000),
  marked_at: z.iso.datetime(),
});
export const unitStatusEventSchema = z.object({
  at: z.iso.datetime(),
  kind: z.enum(["intake", "status", "production_ready", "updated", "rollback"]),
  from: unitStatusSchema.nullable(),
  to: unitStatusSchema,
  reason: z.string().max(1000),
  evidence: z.array(unitEvidenceSchema).max(20).default([]),
  version: z.string().max(60).default(""),
  skill_release_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export type ProductionReady = z.output<typeof productionReadySchema>;

// 公共协议与 kind 正交；旧单元可以按需补录。
export const unitLevelSchema = z.enum(["atom", "combo", "system", "applied"]);
export const unitConstraintSchema = z.enum(["required", "preferred", "optional", "exploratory"]);
export const unitSemanticSchema = z.object({
  observation: label(2000),
  principle: label(2000),
  intent: label(2000),
  variations: z.array(label(1000)).max(40),
});
export const unitParameterSchema = z.object({
  name: z.string().max(80).regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, "参数名须为 snake_case"),
  type: z.enum(["number", "enum", "text", "bool"]),
  unit: label(80).optional(),
  range: z.tuple([z.number(), z.number()]).optional(),
  default: z.union([z.number(), z.string(), z.boolean()]).optional(),
  meaning: label(1000).optional(),
  increase_effect: label(1000).optional(),
  decrease_effect: label(1000).optional(),
  risk: label(1000).optional(),
  constraint: unitConstraintSchema.optional(),
});
export const unitParameterDetailFields = ["unit", "default", "meaning", "increase_effect", "decrease_effect", "risk"] as const;
const parameterDefaultType = { number: "number", enum: "string", text: "string", bool: "boolean" } as const;

const referenceFields = {
  role: z.enum(["reference", "implementation", "review"]),
  locator: label(500).optional(),
  note: label(1000).optional(),
};
export const unitReferenceSchema = z.discriminatedUnion("kind", [
  z.object({ ...referenceFields, kind: z.enum(["image", "video", "file"]), ref: relPathSchema }),
  z.object({ ...referenceFields, kind: z.literal("run-batch"), ref: unitEvidenceSchema }),
  z.object({ ...referenceFields, kind: z.literal("url"), ref: z.url({ protocol: /^https?$/ }) }),
]);

export function parseUnitUseRef(ref: string) {
  const [id = "", version] = ref.split("@");
  return { id, version };
}
const unitUseRefSchema = z.union([
  unitIdSchema,
  z.string().refine(ref => {
    const { id, version } = parseUnitUseRef(ref);
    return version !== undefined && ref === `${id}@${version}` && unitIdSchema.safeParse(id).success && versionSchema.safeParse(version).success;
  }),
]).describe("依赖单元 id，或 id@版本，例如 algorithms/music-beats@1.0.0");
export const unitRelationsSchema = z.object({
  uses: z.array(unitUseRefSchema).max(40).default([]),
  conflicts: z.array(unitIdSchema).max(40).default([]),
  supersedes: z.array(unitIdSchema).max(40).default([]),
  compatible: z.array(unitIdSchema).max(40).default([]),
  implements: z.array(unitIdSchema).max(40).default([]),
});

export const unitManifestBaseSchema = z.object({
  schema: z.literal(UNIT_SCHEMA),
  id: unitIdSchema,
  kind: unitKindSchema,
  name: label(120),
  version: versionSchema,
  description: z.string().max(2000).default(""),
  source: sourceSchema,
  tags: z.array(label(40)).max(40).default([]),
  triggers: z.array(label(40)).max(40).default([]),
  io: z.object({ input: relPathSchema.optional(), output: relPathSchema.optional() }).optional(),
  runtime: z.object({
    type: z.enum(["markdown", "node", "bun", "python", "cli", "http", "mcp", "none"]),
    entry: z.string().max(300).optional(),
    requires: z.array(z.string().max(200)).max(40).default([]),
  }).optional(),
  checks: z.array(label(300)).max(40).default([]),
  relations: unitRelationsSchema.default({ uses: [], conflicts: [], supersedes: [], compatible: [], implements: [] }),
  status: unitStatusSchema.default("candidate"),
  // 适合的项目类型（shared/film-types.ts）；空表示不限
  film_types: z.array(filmTypeSchema).max(12).default([]),
  production_ready: productionReadySchema.optional(),
  status_history: z.array(unitStatusEventSchema).max(200).optional(),
  body: z.record(z.string(), z.unknown()).optional(),
  level: unitLevelSchema.optional(),
  semantic: unitSemanticSchema.optional(),
  parameters: z.array(unitParameterSchema).max(80).optional(),
  evidence: z.array(unitReferenceSchema).max(80).optional(),
  constraint: unitConstraintSchema.optional(),
  preferred_for: z.array(label(80)).max(40).optional(),
});
export const unitManifestSchema = unitManifestBaseSchema.superRefine((unit, ctx) => {
  if (unit.id.split("/")[0] !== `${unit.kind}s`) ctx.addIssue({ code: "custom", path: ["id"], message: `${unit.kind} 单元的 id 应以 ${unit.kind}s/ 开头` });
  for (const key of ["uses", "conflicts", "supersedes", "compatible", "implements"] as const) {
    if (unit.relations[key].some(ref => parseUnitUseRef(ref).id === unit.id)) ctx.addIssue({ code: "custom", path: ["relations", key], message: "单元不能关联自己" });
  }
  const requiresDetails = unit.level === "atom" || unit.level === "combo";
  for (const [index, parameter] of (unit.parameters ?? []).entries()) {
    const path = ["parameters", index];
    if (requiresDetails) {
      for (const key of unitParameterDetailFields) {
        if (parameter[key] === undefined) ctx.addIssue({ code: "custom", path: [...path, key], message: `原子和组合单元的参数必须填写 ${key}` });
      }
      if (parameter.type === "number" && !parameter.range) ctx.addIssue({ code: "custom", path: [...path, "range"], message: "原子和组合单元的数值参数必须指定范围 [最小值, 最大值]" });
    }
    if (parameter.default !== undefined && typeof parameter.default !== parameterDefaultType[parameter.type]) {
      ctx.addIssue({ code: "custom", path: [...path, "default"], message: `默认值必须符合 ${parameter.type} 参数类型` });
    }
    if (parameter.range) {
      const [min, max] = parameter.range;
      if (parameter.type !== "number" || min > max) {
        ctx.addIssue({ code: "custom", path: [...path, "range"], message: "仅数值参数可以设置范围，且最小值必须小于或等于最大值" });
      } else if (typeof parameter.default === "number" && (parameter.default < min || parameter.default > max)) {
        ctx.addIssue({ code: "custom", path: [...path, "default"], message: "默认值必须在参数范围内" });
      }
    }
  }
  for (const [index, evidence] of (unit.evidence ?? []).entries()) {
    if (evidence.role === "reference" && !evidence.locator) {
      ctx.addIssue({ code: "custom", path: ["evidence", index, "locator"], message: "来源参考必须填写定位说明" });
    }
  }
  if (unit.production_ready && unit.status !== "verified") ctx.addIssue({ code: "custom", path: ["production_ready"], message: "只有已验证（verified）的单元才能标记为生产就绪" });
  if (unit.kind === "style") {
    const body = filmStyleBodySchema.safeParse(unit.body ?? {});
    if (!body.success) for (const issue of body.error.issues) ctx.addIssue({ code: "custom", path: ["body", ...issue.path.map(String)], message: issue.message });
  }
  if (unit.kind === "standard") {
    const body = standardBodySchema.safeParse(unit.body ?? {});
    if (!body.success) for (const issue of body.error.issues) ctx.addIssue({ code: "custom", path: ["body", ...issue.path.map(String)], message: issue.message });
    if (body.success && body.data.pool && !unit.triggers.length) ctx.addIssue({ code: "custom", path: ["triggers"], message: "由双池召回的标准需要触发词" });
  }
});

export const systemDisplaySchema = z.object({
  category: z.string().max(120).default(""),
  color: z.string().max(40).default(""),
  font: z.string().max(120).default(""),
  badge: systemBadgeSchema.default(""),
});

export const systemManifestSchema = z.object({
  schema: z.literal(SYSTEM_SCHEMA),
  id: systemIdSchema,
  name: label(120),
  origin: systemOriginSchema,
  version: versionSchema,
  description: z.string().max(2000).default(""),
  extends: z.array(systemIdSchema).max(20).default([]),
  exclude: z.array(unitIdSchema).max(200).default([]),
  forked_from: z.object({ id: systemIdSchema, version: z.string().max(40).default("") }).optional(),
  foundation: z.object({ design: relPathSchema.optional(), tokens: relPathSchema.optional() }).default({}),
  units: z.array(relPathSchema).max(500).default([]),
  catalogs: z.array(catalogSourceSchema).max(10).default([]),
  source: sourceSchema,
  display: systemDisplaySchema.default({ category: "", color: "", font: "", badge: "" }),
}).superRefine((system, ctx) => {
  if (system.origin === "vendored") ctx.addIssue({ code: "custom", path: ["origin"], message: "上游设计系统登记在 registry.json，不写 system.json" });
  if (system.origin === "fork" && !system.forked_from) ctx.addIssue({ code: "custom", path: ["forked_from"], message: "派生设计系统需要写明 forked_from" });
  if (system.extends.includes(system.id)) ctx.addIssue({ code: "custom", path: ["extends"], message: "设计系统不能继承自己" });
});

export const vendoredSystemSchema = z.object({
  id: systemIdSchema,
  name: label(160),
  category: z.string(),
  color: z.string(),
  font: z.string(),
  tokensFile: z.string(),
  source: z.string(),
  official: z.boolean(),
  badge: systemBadgeSchema,
});

export const vendoredIndexSchema = z.object({
  schema: z.literal(VENDORED_INDEX_SCHEMA),
  note: z.array(z.string()).default([]),
  systems: z.array(vendoredSystemSchema),
});

export type UnitManifest = z.output<typeof unitManifestSchema>;
export type SystemManifest = z.output<typeof systemManifestSchema>;
export type VendoredSystem = z.output<typeof vendoredSystemSchema>;
export type CatalogSource = z.output<typeof catalogSourceSchema>;
