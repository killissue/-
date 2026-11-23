import { z } from "zod";

// 设计系统综合体：设计系统与单元的清单格式（docs/设计系统综合体方案.md §2–3）。
// - 上游设计系统（OpenDesign、官方、底座）只读，登记在 library/design-systems/registry.json；
// - core、用户自建、派生的设计系统在各自目录写 system.json；
// - 单元（技能、工具、模板、算法、数据……）在所属设计系统目录下写 unit.json。
export const UNIT_SCHEMA = "director-unit/v1" as const;
export const SYSTEM_SCHEMA = "director-design-system/v1" as const;
export const VENDORED_INDEX_SCHEMA = "director-design-system-index/v1" as const;

export const unitKindSchema = z.enum(["skill", "tool", "template", "algorithm", "dataset", "guide", "recipe", "lesson"]);
export const unitStatusSchema = z.enum(["candidate", "verified", "deprecated"]);
export const systemOriginSchema = z.enum(["vendored", "core", "user", "fork"]);
export const systemBadgeSchema = z.enum(["official", "base", ""]);
// 由现有资料目录投影出的单元来源（第 2 期）：不复制文件，扫描时按目录生成单元。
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

export const unitManifestSchema = z.object({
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
  relations: z.object({
    uses: z.array(unitIdSchema).max(40).default([]),
    conflicts: z.array(unitIdSchema).max(40).default([]),
    supersedes: z.array(unitIdSchema).max(40).default([]),
  }).default({ uses: [], conflicts: [], supersedes: [] }),
  status: unitStatusSchema.default("candidate"),
  body: z.record(z.string(), z.unknown()).optional(),
}).superRefine((unit, ctx) => {
  if (unit.id.split("/")[0] !== `${unit.kind}s`) ctx.addIssue({ code: "custom", path: ["id"], message: `${unit.kind} 单元的 id 应以 ${unit.kind}s/ 开头` });
  for (const key of ["uses", "conflicts", "supersedes"] as const) {
    if (unit.relations[key].includes(unit.id)) ctx.addIssue({ code: "custom", path: ["relations", key], message: "单元不能关联自己" });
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
