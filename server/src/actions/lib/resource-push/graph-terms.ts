import { desc, eq } from "drizzle-orm";
import type { Ctx } from "../../../../../runtime/actions";
import * as schema from "../../../schema";
import { terms } from "./terms";

// Optional recall enrichment from the saved script relation graph. Object labels only:
// beat nodes are long sentences and would dilute the current shot.
const MAX_OBJECT_LABELS = 24;

export function graphObjectLabels(ctx: Ctx, projectId: number): string[] {
  try {
    const [row] = ctx.db<typeof schema>().select({ stateJson: schema.designRevisions.stateJson })
      .from(schema.designRevisions).where(eq(schema.designRevisions.projectId, projectId))
      .orderBy(desc(schema.designRevisions.revision)).limit(1).all();
    if (!row) return [];
    const nodes = (JSON.parse(row.stateJson) as { script_relation_graph?: { nodes?: unknown } }).script_relation_graph?.nodes;
    if (!Array.isArray(nodes)) return [];
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const item = node as { kind?: unknown; label?: unknown };
      if (item.kind !== "object" || typeof item.label !== "string") continue;
      const label = item.label.trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      labels.push(label);
      if (labels.length >= MAX_OBJECT_LABELS) break;
    }
    return labels;
  } catch {
    // A missing or unreadable design revision must not change resource push.
    return [];
  }
}

/** Merge tokenized object labels into the general term set. Never touches rawGoal or the shot task terms. */
export function addGraphObjectTerms(general: Set<string>, ctx: Ctx, projectId: number) {
  for (const label of graphObjectLabels(ctx, projectId)) {
    for (const term of terms(label)) general.add(term);
  }
}
