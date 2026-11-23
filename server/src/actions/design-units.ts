// 设计系统综合体第 2 期：单元只读查询。来源有三类——
// manifest（目录里的 unit.json）、catalog（由资料目录投影）、capability（能力表，查询时并入 core）。
import { createHash } from "node:crypto";
import { asc } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { unitKindSchema, unitStatusSchema } from "../../../shared/design-unit";
import { getDesignRegistry, type RegistryUnit } from "../design-registry";
import * as schema from "../schema";
import { parseInterfaces } from "./lib/capability";
import { parseStringArray } from "./lib/parse";

const unitSummarySchema = z.object({
  id: z.string(), kind: unitKindSchema, name: z.string(), version: z.string(), system_id: z.string(),
  origin: z.enum(["manifest", "catalog", "capability"]), status: unitStatusSchema,
  tags: z.array(z.string()), triggers: z.array(z.string()), content_hash: z.string(), ref: z.string(),
});
const unitDetailSchema = unitSummarySchema.extend({
  description: z.string(),
  source: z.object({ origin: z.string(), url: z.string(), license: z.string(), attribution: z.string() }),
  checks: z.array(z.string()),
  relations: z.object({ uses: z.array(z.string()), conflicts: z.array(z.string()), supersedes: z.array(z.string()) }),
  body: z.record(z.string(), z.unknown()),
});
type UnitDetail = z.infer<typeof unitDetailSchema>;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "");

function fromRegistry(unit: RegistryUnit): UnitDetail {
  const m = unit.manifest;
  return {
    id: m.id, kind: m.kind, name: m.name, version: m.version, system_id: unit.system_id, origin: unit.origin,
    status: m.status, tags: m.tags, triggers: m.triggers, content_hash: unit.content_hash, ref: unit.ref,
    description: m.description, source: m.source, checks: m.checks, relations: m.relations,
    body: { ...(m.body ?? {}), ...(m.runtime ? { runtime: m.runtime } : {}), ...(m.io ? { io: m.io } : {}) },
  };
}

async function capabilityUnits(ctx: Ctx): Promise<UnitDetail[]> {
  const rows = await ctx.db<typeof schema>().select().from(schema.capabilities).orderBy(asc(schema.capabilities.id));
  return rows.map(row => {
    const body = {
      catalog: "capabilities", slug: row.slug, capability_kind: row.kind, capability_status: row.status,
      interfaces: parseInterfaces(row.interfacesJson), inputs: row.inputs, outputs: row.outputs, notes: row.notes,
    };
    const checks = parseStringArray(row.checksJson);
    const triggers = parseStringArray(row.triggersJson);
    const source = { origin: "capability-table", url: row.repoUrl, license: row.license, attribution: row.attribution };
    return {
      id: `tools/capability.${slug(row.slug)}`, kind: "tool" as const, name: row.name, version: row.version || "0.0.0+db",
      system_id: "core", origin: "capability" as const, status: row.status === "wired" ? "verified" as const : "candidate" as const,
      tags: row.kind ? [row.kind] : [], triggers, ref: `db:capabilities/${row.slug}`,
      content_hash: sha256(JSON.stringify({ name: row.name, description: row.description, version: row.version, source, checks, triggers, body })),
      description: row.description, source, checks, relations: { uses: [], conflicts: [], supersedes: [] }, body,
    };
  });
}

async function allUnits(ctx: Ctx, refresh: boolean, systemId?: string) {
  const registry = getDesignRegistry(refresh);
  if (systemId && !registry.systems.some(system => system.id === systemId)) throw new Error(`设计系统「${systemId}」不存在`);
  let units = registry.units.map(fromRegistry);
  if (!systemId || systemId === "core") units = units.concat(await capabilityUnits(ctx));
  if (systemId) units = units.filter(unit => unit.system_id === systemId);
  return { registry, units };
}

export const designUnitActions = {
  listDesignUnits: defineAction({
    description: "检索设计系统里的单元（技能、工具、模板、算法、数据、指南、配方）。可按设计系统、类型、状态和关键词筛选，关键词须全部出现在 id、名称、描述、标签或触发词中。来源包括 unit.json、由指南和 OpenMotion 等资料目录投影的单元，以及能力表（作为 core 的工具单元）。附带扫描发现的问题。只读。",
    request: z.object({
      system_id: z.string().trim().min(1).max(80).optional(),
      kind: unitKindSchema.optional(),
      status: unitStatusSchema.optional(),
      query: z.string().trim().max(200).default(""),
      limit: z.number().int().min(1).max(200).default(50),
      offset: z.number().int().nonnegative().default(0),
      refresh: z.boolean().default(false),
    }),
    response: z.object({ total: z.number().int().nonnegative(), issues: z.array(z.string()), units: z.array(unitSummarySchema) }),
    async handler(ctx, args) {
      const { registry, units } = await allUnits(ctx, args.refresh, args.system_id);
      const words = args.query.normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
      const matched = units.filter(unit => {
        if (args.kind && unit.kind !== args.kind) return false;
        if (args.status && unit.status !== args.status) return false;
        if (!words.length) return true;
        const haystack = [unit.id, unit.name, unit.description, ...unit.tags, ...unit.triggers].join(" ").normalize("NFKC").toLowerCase();
        return words.every(word => haystack.includes(word));
      });
      return { total: matched.length, issues: registry.issues, units: matched.slice(args.offset, args.offset + args.limit) };
    },
  }),

  getDesignUnit: defineAction({
    description: "按 id 读取一个设计单元的完整描述：来源与许可、检查项、关系、内容哈希、主文件位置及类型相关信息。同一 id 出现在多个设计系统时需指定 system_id。只读。",
    request: z.object({ id: z.string().trim().min(1).max(200), system_id: z.string().trim().min(1).max(80).optional() }),
    response: z.object({ unit: unitDetailSchema }),
    async handler(ctx, args) {
      const { units } = await allUnits(ctx, false, args.system_id);
      const found = units.filter(unit => unit.id === args.id);
      if (!found.length) throw new Error(`设计单元「${args.id}」不存在`);
      if (found.length > 1) throw new Error(`设计单元「${args.id}」出现在 ${found.map(unit => unit.system_id).join("、")}，请指定 system_id`);
      return { unit: found[0]! };
    },
  }),
} satisfies ActionsModule;
