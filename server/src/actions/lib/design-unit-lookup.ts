// 设计单元查询（由 design-units.ts 迁出，供单元查询与审查池案件共用）：
// 来源有三类——manifest（目录里的 unit.json）、catalog（由资料目录投影）、capability（能力表，查询时并入 core）。
// V0.2：每个单元附带"待复核"警告——引用它且未结案（办理中、待确认）的审查池案件。警告不改变单元状态。
import { createHash } from "node:crypto";
import { asc, inArray } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { unitKindSchema, unitStatusSchema } from "../../../../shared/design-unit";
import { reviewCaseRecordSchema } from "../../../../shared/review-case";
import { getDesignRegistry, type RegistryUnit } from "../../design-registry";
import { resolve } from "node:path";
import * as schema from "../../schema";
import { BusinessError } from "./audit";
import { parseInterfaces } from "./capability";
import { parseStringArray } from "./parse";

export const reviewWarningSchema = z.object({ case_id: z.number().int().positive(), kind: z.string(), status: z.string(), title: z.string() });
export const unitSummarySchema = z.object({
  id: z.string(), kind: unitKindSchema, name: z.string(), version: z.string(), system_id: z.string(),
  origin: z.enum(["manifest", "catalog", "capability"]), status: unitStatusSchema,
  tags: z.array(z.string()), triggers: z.array(z.string()), film_types: z.array(z.string()), content_hash: z.string(), ref: z.string(),
  open_case_ids: z.array(z.number().int().positive()),
});
export const unitDetailSchema = unitSummarySchema.extend({
  description: z.string(),
  source: z.object({ origin: z.string(), url: z.string(), license: z.string(), attribution: z.string() }),
  checks: z.array(z.string()),
  relations: z.object({ uses: z.array(z.string()), conflicts: z.array(z.string()), supersedes: z.array(z.string()) }),
  body: z.record(z.string(), z.unknown()),
  review_warnings: z.array(reviewWarningSchema),
});
export type UnitDetail = z.infer<typeof unitDetailSchema>;
type UnitBase = Omit<UnitDetail, "open_case_ids" | "review_warnings">;
type ReviewWarning = z.infer<typeof reviewWarningSchema>;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "");

export function fromRegistry(unit: RegistryUnit): UnitBase {
  const m = unit.manifest;
  return {
    id: m.id, kind: m.kind, name: m.name, version: m.version, system_id: unit.system_id, origin: unit.origin,
    status: m.status, tags: m.tags, triggers: m.triggers, film_types: m.film_types, content_hash: unit.content_hash, ref: unit.ref,
    description: m.description, source: m.source, checks: m.checks, relations: m.relations,
    body: {
      ...(m.body ?? {}), ...(m.runtime ? { runtime: m.runtime } : {}), ...(m.io ? { io: m.io } : {}),
      ...(m.production_ready ? { production_ready: m.production_ready } : {}), ...(m.status_history?.length ? { status_history: m.status_history } : {}),
    },
  };
}

async function capabilityUnits(ctx: Ctx): Promise<UnitBase[]> {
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
      tags: row.kind ? [row.kind] : [], triggers, film_types: [], ref: `db:capabilities/${row.slug}`,
      content_hash: sha256(JSON.stringify({ name: row.name, description: row.description, version: row.version, source, checks, triggers, body })),
      description: row.description, source, checks, relations: { uses: [], conflicts: [], supersedes: [] }, body,
    };
  });
}

// 单元 id → 引用它且未结案的审查池案件（候选归因未排除，或修订提案指向它）。
export async function unitReviewWarnings(ctx: Ctx): Promise<Map<string, ReviewWarning[]>> {
  const rows = await ctx.db<typeof schema>().select().from(schema.reviewCases)
    .where(inArray(schema.reviewCases.status, ["open", "awaiting_approval"]));
  const warnings = new Map<string, ReviewWarning[]>();
  for (const row of rows) {
    const record = reviewCaseRecordSchema.parse(JSON.parse(row.recordJson));
    const ids = new Set<string>();
    for (const cause of record.candidate_causes) if (cause.unit_id && cause.confidence !== "ruled_out") ids.add(cause.unit_id);
    if (record.proposal) ids.add(record.proposal.unit_id);
    for (const id of ids) {
      const list = warnings.get(id) ?? [];
      list.push({ case_id: record.id, kind: record.kind, status: record.status, title: record.title });
      warnings.set(id, list);
    }
  }
  return warnings;
}

// 设计系统目录：默认 library/design-systems；测试可通过 createApplication 的 libraryDir 指向临时资料库。
export function designSystemsDir(ctx: Ctx): string {
  return resolve(ctx.paths.library, "design-systems");
}

export async function loadDesignUnits(ctx: Ctx, options: { refresh?: boolean; systemId?: string | undefined } = {}) {
  const registry = getDesignRegistry(options.refresh ?? false, designSystemsDir(ctx));
  const systemId = options.systemId;
  if (systemId && !registry.systems.some(system => system.id === systemId)) throw new BusinessError(`设计系统「${systemId}」不存在`);
  let units = registry.units.map(fromRegistry);
  if (!systemId || systemId === "core") units = units.concat(await capabilityUnits(ctx));
  if (systemId) units = units.filter(unit => unit.system_id === systemId);
  const warnings = await unitReviewWarnings(ctx);
  const detailed: UnitDetail[] = units.map(unit => {
    const list = warnings.get(unit.id) ?? [];
    return { ...unit, open_case_ids: list.map(item => item.case_id), review_warnings: list };
  });
  return { registry, units: detailed };
}

export async function findDesignUnit(ctx: Ctx, id: string, systemId?: string): Promise<UnitDetail> {
  const { units } = await loadDesignUnits(ctx, { systemId });
  const found = units.filter(unit => unit.id === id);
  if (!found.length) throw new BusinessError(`设计单元「${id}」不存在`);
  if (found.length > 1) throw new BusinessError(`设计单元「${id}」出现在 ${found.map(unit => unit.system_id).join("、")}，请指定 system_id`);
  return found[0]!;
}
