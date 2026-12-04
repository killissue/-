import { eq } from "drizzle-orm";
import type { Ctx } from "../../../../runtime/actions";
import { favoriteFirst } from "../../../../shared/library-ranking.mjs";
import { customTransitionsSchema, transitionRegistryKey, transitionResources, transitionStatsKey, transitionStatsSchema } from "../../../../shared/script-transitions";
import { settings } from "../../schema";
import type { z } from "zod";

export function customTransitions(ctx: Ctx) {
  const row = ctx.db().select().from(settings).where(eq(settings.key, transitionRegistryKey)).get();
  return customTransitionsSchema.parse(JSON.parse(row?.value ?? "[]"));
}

export function readTransitionStats(ctx: Ctx) {
  const row = ctx.db().select().from(settings).where(eq(settings.key, transitionStatsKey)).get();
  return new Map(transitionStatsSchema.parse(JSON.parse(row?.value ?? "[]")).map(item => [item.id, item]));
}

export function saveTransitionStats(db: Pick<ReturnType<Ctx["db"]>, "insert">, values: Iterable<z.infer<typeof transitionStatsSchema>[number]>) {
  const value = JSON.stringify(transitionStatsSchema.parse([...values]));
  db.insert(settings).values({ key: transitionStatsKey, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function transitionPickerResources(ctx: Ctx) {
  const stats = readTransitionStats(ctx);
  return favoriteFirst([...transitionResources, ...customTransitions(ctx)].map(resource => ({
    ...resource, favorite: stats.get(resource.id)?.favorite ?? false, uses: stats.get(resource.id)?.uses ?? 0,
  })), row => row.favorite, (a, b) => b.uses - a.uses);
}
