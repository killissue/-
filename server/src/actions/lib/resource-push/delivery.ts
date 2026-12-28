import { eq } from "drizzle-orm";
import type { Ctx } from "../../../../../runtime/actions";
import { parseRunSteps, type RunStep } from "../../../../../shared/execution";
import * as schema from "../../../schema";

type Item = NonNullable<RunStep["resource_push"]>[number];

export function pushLedgerKey(runId: number) {
  return "run_resource_push_" + runId;
}

export function refsFromSteps(steps: RunStep[]) {
  const refs = new Set<string>();
  for (const step of steps) for (const item of step.resource_push ?? []) refs.add(item.ref);
  return refs;
}

export function readDeliveredRefs(ctx: Ctx, runId: number, stepsJson: string) {
  const refs = refsFromSteps(parseRunSteps(stepsJson));
  const row = ctx.db<typeof schema>().select({ value: schema.settings.value }).from(schema.settings)
    .where(eq(schema.settings.key, pushLedgerKey(runId))).get();
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (Array.isArray(parsed)) for (const ref of parsed) if (typeof ref === "string") refs.add(ref);
    } catch { /* ignore a corrupt ledger and fall back to step history */ }
  }
  return refs;
}

export function writeDeliveredRefs(ctx: Ctx, runId: number, refs: Iterable<string>) {
  const value = JSON.stringify([...new Set(refs)]);
  ctx.db<typeof schema>().insert(schema.settings).values({ key: pushLedgerKey(runId), value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } }).run();
}

export function incrementalPush(matched: Item[], delivered: Set<string>) {
  return matched.filter(item => !delivered.has(item.ref)).slice(0, 3);
}

export function rememberPush(ctx: Ctx, runId: number, delivered: Set<string>, items: Item[]) {
  for (const item of items) delivered.add(item.ref);
  writeDeliveredRefs(ctx, runId, delivered);
}
