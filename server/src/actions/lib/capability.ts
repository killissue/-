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

export function capOut(row: typeof schema.capabilities.$inferSelect) {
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
    contracts: parseCapabilityContracts(row.contractsJson),
    notes: row.notes,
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
  status: z.enum(["registered-manual", "wired"]),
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
// A separately registered tool using this same slug with a different repository remains available.
export function isRetiredStudioCapability(row: { slug: string; repoUrl: string }) {
  return row.slug === "viz3d" && /^https:\/\/github\.com\/codepawl\/viz3d(?:\.git)?\/?$/i.test(row.repoUrl.trim());
}
