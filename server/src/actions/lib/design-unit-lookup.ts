// 设计单元查询（由 design-units.ts 迁出，供单元查询与审查池案件共用）：
// 来源有三类——manifest（目录里的 unit.json）、catalog（由资料目录投影）、capability（能力表，查询时并入 core）。
// V0.2：每个单元附带"待复核"警告——引用它且未结案（办理中、待确认）的审查池案件。警告不改变单元状态。
import { createHash } from "node:crypto";
import { asc, inArray } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import {
  filmStyleBodySchema, parseUnitUseRef, unitConstraintSchema, unitKindSchema, unitLevelSchema,
  unitParameterDetailFields, unitParameterSchema, unitReferenceSchema, unitRelationsSchema, unitSemanticSchema, unitStatusSchema,
  type UnitManifest,
} from "../../../../shared/design-unit";
import { designResourceKindSchema } from "../../../../shared/design-resource-kind";
import { isBuiltInUnitKind } from "../../../../shared/skill-kind";
import { reviewCaseRecordSchema } from "../../../../shared/review-case";
import { getDesignRegistry, loadArchivedUnits, type DesignRegistry, type RegistryUnit } from "../../design-registry";
import { resolve } from "node:path";
import * as schema from "../../schema";
import { BusinessError } from "./audit";
import { isRetiredCatalogCapability, parseInterfaces } from "./capability";
import { parseStringArray } from "./parse";

export const reviewWarningSchema = z.object({ case_id: z.number().int().positive(), kind: z.string(), status: z.string(), title: z.string() });
const unrecordedSchema = z.object({ status: z.literal("未补录"), fields: z.array(z.string()) }).nullable();
const parameterViewSchema = unitParameterSchema.extend({
  type: unitParameterSchema.shape.type.nullable(),
  source: z.enum(["manifest", "style_knob"]),
  label: z.string().optional(),
  options: z.array(z.string()).optional(),
  style_group: z.enum(["adjustable", "character"]).optional(),
  effective_constraint: unitConstraintSchema,
  unrecorded: unrecordedSchema,
});
export const unitSummarySchema = z.object({
  id: z.string(), kind: unitKindSchema, name: z.string(), version: z.string(), system_id: z.string(),
  origin: z.enum(["manifest", "catalog", "capability"]), status: unitStatusSchema,
  resource_kind: designResourceKindSchema.optional(),
  tags: z.array(z.string()), triggers: z.array(z.string()), film_types: z.array(z.string()), content_hash: z.string(), ref: z.string(),
  open_case_ids: z.array(z.number().int().positive()), level: unitLevelSchema.nullable(), protocol_warnings: z.array(z.string()),
});
export const unitDetailSchema = unitSummarySchema.extend({
  description: z.string(),
  source: z.object({ origin: z.string(), url: z.string(), license: z.string(), attribution: z.string() }),
  checks: z.array(z.string()),
  relations: unitRelationsSchema,
  body: z.record(z.string(), z.unknown()),
  review_warnings: z.array(reviewWarningSchema),
  semantic: unitSemanticSchema.nullable(),
  parameters: z.array(parameterViewSchema).nullable(),
  evidence: z.array(unitReferenceSchema).nullable(),
  constraint: unitConstraintSchema.nullable(),
  effective_constraint: unitConstraintSchema,
  preferred_for: z.array(z.string()).nullable(),
  unrecorded: unrecordedSchema,
});
export type UnitDetail = z.infer<typeof unitDetailSchema>;
type UnitBase = Omit<UnitDetail, "open_case_ids" | "review_warnings">;
type ReviewWarning = z.infer<typeof reviewWarningSchema>;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "");
const protocolFields = ["level", "semantic", "parameters", "evidence", "constraint", "preferred_for"] as const;
const unrecorded = (fields: string[]) => fields.length ? { status: "未补录" as const, fields } : null;
type ParameterInput = Omit<z.infer<typeof parameterViewSchema>, "unrecorded" | "effective_constraint">;

function projectParameter(parameter: ParameterInput, inheritedConstraint: UnitDetail["effective_constraint"]) {
  const missing: string[] = unitParameterDetailFields.filter(key => parameter[key] === undefined);
  if (parameter.type === null) missing.push("type");
  if (parameter.type === "number" && parameter.range === undefined) missing.push("range");
  return { ...parameter, effective_constraint: parameter.constraint ?? inheritedConstraint, unrecorded: unrecorded(missing) };
}

function projectProtocol(manifest: Partial<Pick<UnitManifest, typeof protocolFields[number] | "kind" | "body">>) {
  const effectiveConstraint = manifest.constraint ?? "optional";
  const style = manifest.kind === "style" ? filmStyleBodySchema.safeParse(manifest.body).data : undefined;
  const parameters = manifest.parameters?.map(parameter => projectParameter({ ...parameter, source: "manifest" }, effectiveConstraint))
    ?? (style ? (["adjustable", "character"] as const).flatMap(group => style[group].map(knob => projectParameter({
      name: knob.key.replaceAll("-", "_"), type: knob.options.length ? "enum" : null, source: "style_knob",
      label: knob.label, options: knob.options, style_group: group, ...(knob.description ? { meaning: knob.description } : {}),
    }, effectiveConstraint))) : null);
  return {
    level: manifest.level ?? null, semantic: manifest.semantic ?? null, parameters, evidence: manifest.evidence ?? null,
    constraint: manifest.constraint ?? null, effective_constraint: effectiveConstraint, preferred_for: manifest.preferred_for ?? null,
    unrecorded: unrecorded(protocolFields.filter(key => manifest[key] === undefined)),
    protocol_warnings: [],
  };
}

export function fromRegistry(unit: RegistryUnit): UnitBase {
  const m = unit.manifest;
  const resourceKind = unit.origin === "catalog" && m.body?.catalog === "design-assets"
    ? designResourceKindSchema.safeParse(m.body.resource_kind).data : undefined;
  return {
    id: m.id, kind: m.kind, name: m.name, version: m.version, system_id: unit.system_id, origin: unit.origin,
    ...(resourceKind ? { resource_kind: resourceKind } : {}),
    status: m.status, tags: m.tags, triggers: m.triggers, film_types: m.film_types, content_hash: unit.content_hash, ref: unit.ref,
    description: m.description, source: m.source, checks: m.checks, relations: m.relations,
    ...projectProtocol(m),
    body: {
      ...(m.body ?? {}), ...(m.runtime ? { runtime: m.runtime } : {}), ...(m.io ? { io: m.io } : {}),
      ...(m.production_ready ? { production_ready: m.production_ready } : {}), ...(m.status_history?.length ? { status_history: m.status_history } : {}),
    },
  };
}

const capabilityPrefix="tools/capability.";
async function capabilityUnits(ctx: Ctx): Promise<UnitBase[]> {
  const rows = await ctx.db<typeof schema>().select().from(schema.capabilities).orderBy(asc(schema.capabilities.id));
  return rows.filter(row => !isRetiredCatalogCapability(row) && !isBuiltInUnitKind(row.kind)).map(row => {
    const body = {
      catalog: "capabilities", slug: row.slug, capability_kind: row.kind, capability_status: row.status,
      interfaces: parseInterfaces(row.interfacesJson), inputs: row.inputs, outputs: row.outputs, notes: row.notes,
    };
    const checks = parseStringArray(row.checksJson);
    const triggers = parseStringArray(row.triggersJson);
    const source = { origin: "capability-table", url: row.repoUrl, license: row.license, attribution: row.attribution };
    return {
      id: capabilityPrefix+slug(row.slug), kind: "tool" as const, name: row.name, version: row.version || "0.0.0+db",
      system_id: "core", origin: "capability" as const, status: row.status === "wired" ? "verified" as const : "candidate" as const,
      tags: row.kind ? [row.kind] : [], triggers, film_types: [], ref: `db:capabilities/${row.slug}`,
      content_hash: sha256(JSON.stringify({ name: row.name, description: row.description, version: row.version, source, checks, triggers, body })),
      description: row.description, source, checks, relations: unitRelationsSchema.parse({}), body,
      ...projectProtocol({}),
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

function comboWarnings(unit: UnitBase, registry: DesignRegistry, libraryDir: string): string[] {
  if (unit.level !== "combo") return [];
  if (!unit.relations.uses.length) return ["组合单元的 uses 尚未引用原子单元"];
  return unit.relations.uses.flatMap(ref => {
    const { id, version } = parseUnitUseRef(ref);
    const candidates = registry.units.filter(candidate => candidate.manifest.id === id);
    const present = candidates.some(candidate => candidate.manifest.level === "atom" && (!version || candidate.manifest.version === version));
    const archived = !present && version !== undefined && candidates.some(candidate => {
      if (candidate.origin !== "manifest") return false;
      try {
        return loadArchivedUnits(candidate, libraryDir).some(item => item.manifest.level === "atom" && item.manifest.version === version);
      } catch { return false; }
    });
    return present || archived ? [] : [`uses 引用的原子单元「${ref}」未找到`];
  });
}

function ambiguousUnit(units: UnitBase[]) {
  const first=units[0]!;
  return `设计系统「${first.system_id}」内单元「${first.id}」来源冲突：${units.map(u=>u.ref).join("、")}。请核对原始标识。`;
}

export async function loadDesignUnits(ctx: Ctx, options: { refresh?: boolean; systemId?: string | undefined } = {}) {
  const libraryDir = designSystemsDir(ctx);
  const registry = getDesignRegistry(options.refresh ?? false, libraryDir);
  const systemId = options.systemId;
  if (systemId && !registry.systems.some(system => system.id === systemId)) throw new BusinessError(`设计系统「${systemId}」不存在`);
  let units = registry.units.map(fromRegistry);
  if (!systemId || systemId === "core") units = units.concat(await capabilityUnits(ctx));
  if (systemId) units = units.filter(unit => unit.system_id === systemId);
  const warnings = await unitReviewWarnings(ctx);
  const detailed: UnitDetail[] = units.map(unit => {
    const list = warnings.get(unit.id) ?? [];
    return { ...unit, open_case_ids: list.map(item => item.case_id), review_warnings: list, protocol_warnings: comboWarnings(unit, registry, libraryDir) };
  });
  // Capabilities are projected at query time. Never add database diagnostics
  // to the cached filesystem registry shared by callers.
  const groups=new Map<string,UnitBase[]>();
  for(const unit of units){
    if(unit.system_id!=="core"||!unit.id.startsWith(capabilityPrefix))continue;
    const key=unit.id;
    const group=groups.get(key);
    if(group)group.push(unit);
    else groups.set(key,[unit]);
  }
  const issues=[...registry.issues];
  for(const group of groups.values())if(group.length>1)issues.push(ambiguousUnit(group));
  return { registry, units: detailed, issues };
}

export async function findDesignUnit(ctx: Ctx, id: string, systemId?: string): Promise<UnitDetail> {
  const { units } = await loadDesignUnits(ctx, { systemId });
  const found = units.filter(unit => unit.id === id);
  if (!found.length) throw new BusinessError(`设计单元「${id}」不存在`);
  if (found.length > 1 && found.every(u=>u.system_id===found[0]!.system_id)) throw new BusinessError(ambiguousUnit(found));
  if (found.length > 1) throw new BusinessError(`设计单元「${id}」出现在 ${found.map(unit => unit.system_id).join("、")}，请指定 system_id`);
  return found[0]!;
}
