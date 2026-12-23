import { type Ctx } from "../../../../runtime/actions";
import { capabilityContractsSchema, matchCapabilityNeeds, type CapabilityQuery } from "../../../../shared/capability-match";
import { type RunStep } from "../../../../shared/execution";
import { CHAIN_CAPABILITIES } from "./presets";
import motion from "../../../../scripts/capabilities/forma-motion.json";
import forma from "../../../../scripts/capabilities/forma-3d.json";
import vork from "../../../../scripts/capabilities/vork.json";
import matter from "../../../../scripts/capabilities/matter-js.json";
import tone from "../../../../scripts/capabilities/tone-js.json";
import svg from "../../../../scripts/capabilities/forma-svg.json";
import rough from "../../../../scripts/capabilities/roughjs.json";
import * as schema from "../../schema";
import { isRetiredStudioCapability, isRetiredPresetCapability, parseCapabilityContracts } from "./capability";

const bundled = new Map([forma, vork, matter, tone, rough, svg, motion, ...CHAIN_CAPABILITIES.filter(c=>c.contracts?.length)].map(manifest => [manifest.slug, {
  ...manifest, contracts: capabilityContractsSchema.parse(manifest.contracts),
}]));

export function activeCapabilityRows(rows: (typeof schema.capabilities.$inferSelect)[]) {
  rows=rows.filter(row=>!isRetiredStudioCapability(row)&&!isRetiredPresetCapability(row));
  // Duplicate slugs from legacy imports are ambiguous; never suggest selecting one silently.
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.slug, (counts.get(row.slug) ?? 0) + 1);
  return rows.filter(row => counts.get(row.slug) === 1);
}

export function currentCapabilityContracts(row: typeof schema.capabilities.$inferSelect) {
  const manifest = bundled.get(row.slug);
  const fallback = manifest?.repo_url === row.repoUrl && manifest.version === row.version ? manifest.contracts : [];
  return parseCapabilityContracts(row.contractsJson) ?? fallback;
}

export async function currentCapabilityProviders(ctx: Ctx) {
  const rows = activeCapabilityRows(await ctx.db<typeof schema>().select().from(schema.capabilities));
  return rows.flatMap(row => {
    const contracts = currentCapabilityContracts(row);
    return contracts.length ? [{ slug: row.slug, name: row.name, version: row.version, status: row.status, contracts }] : [];
  });
}

export async function matchRegisteredCapabilities(ctx: Ctx, query: CapabilityQuery) {
  return matchCapabilityNeeds(query, await currentCapabilityProviders(ctx));
}

export function stepCapabilityContext(step: RunStep) {
  const { capability_plan: plan, capability_match: match } = step;
  if (!plan || !match) return;
  return {
    key: step.key, scene_id: plan.scene_id, recorded_at: match.recorded_at,
    results: match.results,
    ...(match.evidence_gate===1 && {evidence_required:plan.query.needs.filter(n=>n.priority==="required").map(n=>n.key)}),
    choices: plan.choices.map(choice => ({ ...choice,
      usage: step.usage?.find(item => item.slug === choice.slug && item.version === choice.version) ?? null,
    })),
  };
}
