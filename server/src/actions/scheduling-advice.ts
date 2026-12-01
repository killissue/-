import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { defineAction, z } from "../../../runtime/actions";
import { lciEventSchema, lciTool } from "../../../shared/lci-event.mjs";
import * as schema from "../schema";

const candidate = lciTool.pick({ tool: true, version: true }).required().extend({ version: lciTool.shape.version.unwrap() });
const scope = lciTool.pick({ task_type: true, environment: true, timing: true });
const row = candidate.extend({
  attempts: z.number(), runs: z.number(), successes: z.number(), observed_rate: z.number(),
  typical_ms: z.object({ p25: z.number(), p50: z.number(), p75: z.number(), samples: z.number() }).optional(),
});
const minimum = 10;
const minimumRuns = 3;
const limit = 5000;

function event(raw: string) {
  try {
    const parsed = lciEventSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}

export const schedulingAdviceActions = {
  recommendRunTools: defineAction({
    description: "规划或选工具前，只在指定任务、环境、计时口径及工具版本存在足量真实执行时提供参考。无证据返回空；不选工具、不改计划、不运行。",
    request: z.strictObject({ ...scope.shape, candidates: z.array(candidate).min(1).max(12) }),
    response: z.object({
      advice: z.array(row), unassessed: z.array(candidate),
      basis: z.enum(["observations", "insufficient", "unavailable"]),
    }),
    async handler(ctx, args) {
      const key = (item: z.infer<typeof candidate>) => JSON.stringify([item.tool, item.version]);
      const candidates = [...new Map(args.candidates.map(item => [key(item), item])).values()];
      const empty = (basis: "insufficient" | "unavailable") => ({ advice: [], unassessed: candidates, basis });
      const start = schema.lciEvents;
      const finish = alias(start, "finished");
      let traces;
      try {
        const jsonField = (name: string) => sql<string>`CASE WHEN json_valid(${start.payloadJson}) THEN json_extract(${start.payloadJson}, ${"$." + name}) END`;
        traces = await ctx.db<typeof schema>().select({ start: start.payloadJson, finish: finish.payloadJson }).from(start)
          .innerJoin(finish, eq(finish.id, sql`substr(${start.id}, 1, length(${start.id}) - length(${start.kind})) || 'tool_finished'`))
          .where(and(eq(start.kind, "tool_started"), eq(jsonField("source"), "live"),
            eq(jsonField("task_type"), args.task_type), eq(jsonField("environment"), args.environment), eq(jsonField("timing"), args.timing),
            inArray(jsonField("tool"), [...new Set(candidates.map(item => item.tool))]),
            inArray(jsonField("version"), [...new Set(candidates.map(item => item.version))])))
          .orderBy(desc(finish.at), desc(finish.id)).limit(limit + 1);
      } catch {
        // History is optional: a read error must not prevent planning.
        return empty("unavailable");
      }
      if (traces.length > limit) return empty("unavailable");
      const groups = new Map(candidates.map(item => [key(item), { attempts: 0, successes: 0, runs: new Set<number>(), durations: [] as number[] }]));
      for (const trace of traces) {
        const a = event(trace.start), b = event(trace.finish);
        if (a?.kind !== "tool_started" || b?.kind !== "tool_finished" || !a.version || a.run_id !== b.run_id ||
          a.attempt_id !== b.attempt_id || Date.parse(a.at) > Date.parse(b.at)) continue;
        const group = groups.get(key({ tool: a.tool, version: a.version }));
        if (!group) continue;
        group.attempts++;
        group.runs.add(a.run_id);
        if (b.result === "success") {
          group.successes++;
          if (b.duration_ms !== null) group.durations.push(b.duration_ms);
        }
      }
      const advice: z.infer<typeof row>[] = [];
      const unassessed = [];
      for (const item of candidates) {
        const { attempts, successes, runs, durations } = groups.get(key(item))!;
        if (attempts < minimum || runs.size < minimumRuns) { unassessed.push(item); continue; }
        durations.sort((a, b) => a - b);
        const quantile = (q: number) => durations[Math.ceil(q * durations.length) - 1]!;
        advice.push({ ...item, attempts, successes, runs: runs.size, observed_rate: successes / attempts,
          ...(durations.length >= minimum ? { typical_ms: { p25: quantile(.25), p50: quantile(.5), p75: quantile(.75), samples: durations.length } } : {}) });
      }
      advice.sort((a, b) => (b.successes + 1) / (b.attempts + 2) - (a.successes + 1) / (a.attempts + 2));
      return { advice, unassessed, basis: advice.length ? "observations" as const : "insufficient" as const };
    },
  }),
};
