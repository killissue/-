import { capabilityContractsSchema } from "../../../../shared/capability-match";
// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { type Ctx, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { parseJsonArray, parseStringArray } from "./parse";

export function parseInterfaces(raw: string): { face: string; note: string }[] {
  return parseJsonArray(raw).flatMap((v) => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return [
        {
          face: typeof o.face === "string" ? o.face : "",
          note: typeof o.note === "string" ? o.note : "",
        },
      ];
    }
    return [];
  });
}

export const ifaceSchema = z.object({ face: z.string(), note: z.string() });

export function parseCapabilityContracts(raw: string | null) {
  if (raw === null) return undefined;
  try { return capabilityContractsSchema.parse(JSON.parse(raw)); }
  catch { return []; } // Malformed stored override never enables bundled contracts.
}

// wired 证据门（DU-026）：升为已接通须附证据，证据以标记行存入 notes，
// 读取时解析为结构化字段且不回显标记本身。存量 wired 无证据不追溯降级，
// 但 wired_unverified=true，搜索与推送须标注「自报接通、未核验」。
export const wiredEvidenceSchema = z.object({
  kind: z.enum(["probe", "batch", "user"]),
  ref: z.string().trim().min(1).max(500).regex(/^[^\[\]\n]+$/, "证据引用不能含方括号或换行"),
});
export type WiredEvidence = z.infer<typeof wiredEvidenceSchema>;
const wiredMarker = /\n?\[wired-evidence:(probe|batch|user):([^\[\]\n]+)\]/;
export function wiredEvidenceOf(notes: string): WiredEvidence | undefined {
  const match = notes.match(wiredMarker);
  return match ? { kind: match[1] as WiredEvidence["kind"], ref: match[2]!.trim() } : undefined;
}
export function stripWiredEvidence(notes: string): string {
  return notes.replace(wiredMarker, "").trimEnd();
}
export function withWiredEvidence(notes: string, evidence: WiredEvidence | undefined): string {
  const base = stripWiredEvidence(notes);
  return evidence ? `${base}${base ? "\n" : ""}[wired-evidence:${evidence.kind}:${evidence.ref}]` : base;
}
export const isWiredUnverified = (row: { status: string; notes: string }) =>
  row.status === "wired" && !wiredEvidenceOf(row.notes);

export function capOut(row: typeof schema.capabilities.$inferSelect) {
  const wired_evidence = wiredEvidenceOf(row.notes);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    version: row.version,
    repo_url: row.repoUrl,
    license: row.license,
    attribution: row.attribution,
    kind: row.kind,
    interfaces: parseInterfaces(row.interfacesJson),
    inputs: row.inputs,
    outputs: row.outputs,
    checks: parseStringArray(row.checksJson),
    triggers: parseStringArray(row.triggersJson),
    status: row.status,
    ...(wired_evidence ? { wired_evidence } : {}),
    ...(isWiredUnverified(row) ? { wired_unverified: true } : {}),
    contracts: parseCapabilityContracts(row.contractsJson),
    notes: stripWiredEvidence(row.notes),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const capabilityOut = z.object({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  repo_url: z.string(),
  license: z.string(),
  attribution: z.string(),
  kind: z.string(),
  interfaces: z.array(ifaceSchema),
  inputs: z.string(),
  outputs: z.string(),
  checks: z.array(z.string()),
  triggers: z.array(z.string()),
  status: z.enum(["registered-manual", "wired"]),
  wired_evidence: wiredEvidenceSchema.optional(),
  wired_unverified: z.boolean().optional(),
  notes: z.string(),
  contracts: capabilityContractsSchema.optional(),
  updated_at: z.string(),
});

export const capabilityInput = z.object({
  id: z.number().int().positive().optional(),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  version: z.string(),
  repo_url: z.string(),
  license: z.string(),
  attribution: z.string(),
  kind: z.string(),
  interfaces: z.array(ifaceSchema),
  inputs: z.string(),
  outputs: z.string(),
  checks: z.array(z.string()),
  triggers: z.array(z.string()),
  // 新登记默认仅登记；升 wired 须附 wired_evidence（探针/批次/用户确认）。
  status: z.enum(["registered-manual", "wired"]).default("registered-manual"),
  wired_evidence: wiredEvidenceSchema.optional(),
  notes: z.string(),
  contracts: capabilityContractsSchema.optional(),
});

/** 能力 slug → 名称映射（批注着重技能展示名用） */
export async function capabilityNameBySlug(
  ctx: Ctx,
): Promise<Map<string, string>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.capabilities);
  return new Map(rows.map((c) => [c.slug, c.name]));
}


// Keep the old built-in integration record for backups/evidence, but never offer it as a current capability.
// A separately registered viz3d tool with a different repository remains available.
// Core review is a native protocol, not an independent selectable tool. Retain raw historical rows.
export const isCoreReviewSlug = (slug:string) => slug === "the-master-prompt";
export function isRetiredCatalogCapability(row: { slug: string; repoUrl: string }) {
  return isCoreReviewSlug(row.slug) || row.slug === "viz3d" && /^https:\/\/github\.com\/codepawl\/viz3d(?:\.git)?\/?$/i.test(row.repoUrl.trim());
}

// Shared with startup/restore reconciliation. Retired preset records remain
// addressable until the existing backup-backed cleanup; they must not reserve
// the identity of a newly wired, user-owned capability.
export function isRetiredPresetCapability(c:{slug:string;version:string;name:string;description:string;status:string;notes:string}) {
  return c.slug === "material-color-utilities"
    || (c.slug === "piper-voice" && (c.name.includes("小雅") || c.notes.includes("zh_CN-xiao_ya-medium")))
    || (c.slug === "open-design-design-systems" && c.version === "59e4f2a" && c.description.includes("152 套"))
    || (c.slug === "open-design" && c.version === "59e4f2a" && c.status === "registered-manual"
      && c.notes.includes("V0.1 仅登记，执行由 Muse 在任务中手动完成"));
}
