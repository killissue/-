import { z } from "zod";
import { systemIdSchema, unitKindSchema, unitStatusSchema } from "./design-unit";

// 设计系统综合体第 4 期（docs/设计系统综合体方案.md §4.1–4.3）：项目的有序设计系统栈。
// - 栈从低到高：core（可关闭）→ entries[0] → entries[1] …，排在后面的优先；每套先按 extends 展开继承链。
// - role：full 整套使用；foundation-only 只用 Token 和 DESIGN.md；units-only 只用单元，不碰视觉。
// - 钉选（pins）指定单个单元或 Token 的来源，优先于栈顺序。
// - 互斥冲突（relations.conflicts）只警告：自动保留栈顶（或钉选）一方，另一方停用并写进报告。
const positive = z.number().int().positive();

export const stackRoleSchema = z.enum(["full", "foundation-only", "units-only"]);
export const stackEntrySchema = z.object({ system_id: systemIdSchema, role: stackRoleSchema.default("full") });
export const stackPinsSchema = z.object({
  units: z.record(z.string().min(1).max(200), systemIdSchema).default({}),
  tokens: z.record(z.string().min(1).max(120), systemIdSchema).default({}),
  // 指定单元用哪个历史版本（单元 id → 版本号），用于引用已验收的旧版本或回退（双模式第四阶段）
  versions: z.record(z.string().min(1).max(200), z.string().min(1).max(60)).default({}),
});
export const designStackInputSchema = z.object({
  entries: z.array(stackEntrySchema).max(10).default([]),
  include_core: z.boolean().default(true),
  pins: stackPinsSchema.default({ units: {}, tokens: {}, versions: {} }),
}).superRefine((stack, ctx) => {
  const ids = stack.entries.map(entry => entry.system_id);
  const dup = ids.find((id, index) => ids.indexOf(id) !== index);
  if (dup) ctx.addIssue({ code: "custom", path: ["entries"], message: `设计系统「${dup}」在栈中重复` });
  if (ids.includes("core")) ctx.addIssue({ code: "custom", path: ["entries"], message: "core 总在栈底，用 include_core 开关，不要放进 entries" });
});
export type DesignStackInput = z.output<typeof designStackInputSchema>;
export const EMPTY_STACK: DesignStackInput = { entries: [], include_core: true, pins: { units: {}, tokens: {}, versions: {} } };

export const designStackRecordSchema = z.object({
  project_id: positive,
  version: positive,
  stack: designStackInputSchema,
  updated_at: z.iso.datetime(),
});
export type DesignStackRecord = z.output<typeof designStackRecordSchema>;

export const stackLayerSchema = z.object({
  system_id: z.string(), name: z.string(), origin: z.enum(["vendored", "core", "user", "fork"]), version: z.string(),
  manifest_hash: z.string(), role: stackRoleSchema,
  // 由哪一项引入（entries 里的系统 id，或 core）
  via: z.string(),
});
export const stackUnitRefSchema = z.object({
  id: z.string(), system_id: z.string(), version: z.string(), content_hash: z.string(), status: unitStatusSchema, production_ready: z.boolean(),
});
export const selectedUnitSchema = stackUnitRefSchema.extend({ kind: unitKindSchema, matched_by: z.array(z.string()) });
export const stackConflictSchema = z.object({
  kind: z.enum(["override", "exclusive", "excluded", "pin"]),
  unit_id: z.string(),
  winner: z.string().nullable(),
  loser: z.string().nullable(),
  reason: z.string(),
});
export const stackFoundationSchema = z.object({ system_id: z.string(), design: z.string().nullable(), tokens: z.string().nullable() });
export const stackResolutionSchema = z.object({
  stack: designStackInputSchema,
  layers: z.array(stackLayerSchema),
  // 栈中最上面一套提供视觉基础（Token / DESIGN.md）的设计系统；旧字段 projects.design_system_id 取其中最上面的上游系统
  primary_system_id: z.string(),
  legacy_design_system_id: z.string(),
  foundations: z.array(stackFoundationSchema),
  unit_counts: z.object({ active: z.number().int(), overridden: z.number().int(), excluded: z.number().int(), disabled: z.number().int(), deprecated: z.number().int() }),
  conflicts: z.array(stackConflictSchema),
  tokens: z.object({
    merged: z.number().int(),
    overridden: z.array(z.object({ name: z.string(), winner: z.string(), losers: z.array(z.string()), value: z.string() })),
    pinned: z.array(z.object({ name: z.string(), system_id: z.string(), value: z.string() })),
    unreadable: z.array(z.string()),
  }),
  warnings: z.array(z.string()),
  // 栈、各层清单哈希、全部生效单元的内容哈希、冲突处理和 Token 覆盖结果的指纹；规划漂移比较用它
  fingerprint: z.string(),
});
export type StackResolution = z.output<typeof stackResolutionSchema>;
export const reviewPendingSchema = z.object({ unit_id: z.string(), system_id: z.string(), case_ids: z.array(positive) });

export const stackRoleLabels = { full: "整套使用", "foundation-only": "只用 Token 和 DESIGN.md", "units-only": "只用单元" } as const;
