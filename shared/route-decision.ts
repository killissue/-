import { z } from "zod";

export const ROUTE_IDS = [
  "pure-code-mg",
  "cel-layered-2d",
  "i2v-anchored",
  "3d-storybook",
] as const;

export const routeIdSchema = z.enum(ROUTE_IDS);
export type RouteId = z.infer<typeof routeIdSchema>;

export const readinessStatusSchema = z.enum(["ready", "degraded", "unconfigured", "disabled", "missing"]);
export type ReadinessStatus = z.infer<typeof readinessStatusSchema>;

export const costLevelSchema = z.enum(["none", "low", "medium", "high"]);
export type CostLevel = z.infer<typeof costLevelSchema>;

export const routeCostProfileSchema = z.object({
  llm_token: z.enum(["low", "medium", "high"]),
  external_media: costLevelSchema,
  note: z.string(),
});
export type RouteCostProfile = z.infer<typeof routeCostProfileSchema>;

export const routeReadinessSchema = z.object({
  status: readinessStatusSchema,
  detail: z.string(),
  missing: z.array(z.string()).optional(),
});
export type RouteReadiness = z.infer<typeof routeReadinessSchema>;

export const routeDecisionCardSchema = z.object({
  id: routeIdSchema,
  name: z.string(),
  suitability: z.string(),
  known_ceiling: z.string(),
  cost_profile: routeCostProfileSchema,
  readiness: routeReadinessSchema,
});
export type RouteDecisionCard = z.infer<typeof routeDecisionCardSchema>;

export const routeBriefSchema = z.object({
  recommended_route: routeIdSchema,
  recommendation_reason: z.string(),
  advisory_note: z.string(),
  routes: z.array(routeDecisionCardSchema),
});
export type RouteBrief = z.infer<typeof routeBriefSchema>;

export const routeBriefSummarySchema = z.object({
  recommended_route: routeIdSchema,
  recommendation_reason: z.string().optional(),
  advisory_note: z.string().optional(),
  routes: z.array(routeDecisionCardSchema).optional(),
});
export type RouteBriefSummary = z.infer<typeof routeBriefSummarySchema>;

export type ParsedAssetRef =
  | { kind: "pack"; raw: string; id: string; pack_id: string; version: string; asset: string; canonical: string }
  | { kind: "resource"; raw: string; id: string; canonical: string }
  | { kind: "guide"; raw: string; id: string; canonical: string }
  | { kind: "bare"; raw: string; id: string };

const PACK_REF_RE = /^pack:([a-z0-9._-]+)@([a-z0-9._-]+)\/(.+)$/i;

/**
 * Pure parser that normalizes guide IDs ("category/name"), design resource refs
 * ("resource:<id>" or bare "<id>"), and Stage 2A pack refs ("pack:<id>@<ver>/<asset>").
 */
export function parseAssetRef(raw: string): ParsedAssetRef {
  const trimmed = raw.trim();
  const packMatch = PACK_REF_RE.exec(trimmed);
  if (packMatch) {
    const [, pack_id, version, asset] = packMatch;
    return {
      kind: "pack",
      raw,
      id: `${pack_id}@${version}/${asset}`,
      pack_id: pack_id!,
      version: version!,
      asset: asset!,
      canonical: `pack:${pack_id}@${version}/${asset}`,
    };
  }
  if (trimmed.startsWith("resource:")) {
    const id = trimmed.slice("resource:".length).trim();
    return {
      kind: "resource",
      raw,
      id,
      canonical: `resource:${id}`,
    };
  }
  if (trimmed.includes("/")) {
    return {
      kind: "guide",
      raw,
      id: trimmed,
      canonical: trimmed,
    };
  }
  return {
    kind: "bare",
    raw,
    id: trimmed,
  };
}
