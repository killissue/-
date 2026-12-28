import { and, desc, eq, inArray } from "drizzle-orm";
import { z, defineAction, type Ctx } from "../../runtime/actions";
import { lciEventId, lciEventSchema } from "../../shared/lci-event.mjs";
import { parsePreferences } from "../../shared/preferences";
import * as schema from "./schema";

type Event = z.infer<typeof lciEventSchema>;
type Started = Extract<Event, { kind: "tool_started" }>;
type Finished = Extract<Event, { kind: "tool_finished" }>;
type Trace = { start: Started; finish?: Finished };
const atMost = 5000;
const statsVersion = "lci/1 (Beta 1,1 · EWMA 0.2)";

function readArray<T>(raw: string): T[] {
  try { const result = JSON.parse(raw); return Array.isArray(result) ? result : []; }
  catch { return []; }
}

export function lciStoredEvent(event: Event) {
  const at = new Date(event.at).toISOString();
  return { id: lciEventId(event), runId: event.run_id, at, kind: event.kind, payloadJson: JSON.stringify({ ...event, at }) };
}

async function captureEnabled(ctx: Ctx) {
  const [row] = await ctx.db<typeof schema>().select({ value: schema.settings.value })
    .from(schema.settings).where(eq(schema.settings.key, "app_preferences"));
  return parsePreferences(row?.value).lci_capture;
}

export function materializeLciTraces(events: Event[]) {
  const endings = new Map(events.filter((event): event is Finished => event.kind === "tool_finished")
    .map(event => [`${event.run_id}:${event.attempt_id}`, event]));
  return events.filter((event): event is Started => event.kind === "tool_started")
    .map(start => ({ start, finish: endings.get(`${start.run_id}:${start.attempt_id}`) }));
}

const numberOrMissing = z.number().nullable();
const summarySchema = z.object({
  tool: z.string(), version: z.string().nullable(), task_type: z.string(), environment: z.string(), timing: z.string(), source: z.string(),
  seen: z.number(), completed: z.number(), successful: z.number(), failures: z.number(), observed_rate: numberOrMissing,
  smoothed_rate: numberOrMissing, measured_durations: z.number(), mean_ms: numberOrMissing, ewma_ms: numberOrMissing,
  input_tokens: numberOrMissing, output_tokens: numberOrMissing, token_samples: z.number(),
  produced: z.number(), consumed: z.number(), delivered: z.number(), accepted: z.number(),
  reason: z.enum(["small_sample", "inspect_failures", "observed"]), evidence_runs: z.array(z.number()),
});
const lineageSchema = z.object({ run_id: z.number(), artifact_id: z.string(), ref: z.string(), sha256: z.string(),
  producer: z.string(), parents: z.array(z.string()), consumed: z.boolean(), delivered: z.boolean(), accepted: z.boolean() });
type Lineage = z.infer<typeof lineageSchema>;
const pairSchema = z.object({ from: z.string(), to: z.string(), task_type: z.string(), environment: z.string(), links: z.number(), runs: z.array(z.number()) });

function unrollLineage(traces: Trace[], runs: Pick<typeof schema.runs.$inferSelect, "id" | "batchesJson">[]) {
  const batchByRun = new Map(runs.map(run => [run.id, readArray<{ reviewed_at?: string; outputs?: { ref: string }[] }>(run.batchesJson)]));
  const byId = new Map<string, Lineage>();
  for (const { start, finish } of traces) {
    const batches = batchByRun.get(start.run_id) ?? [];
    for (const artifact of finish?.artifacts ?? []) {
      const included = batches.filter(batch => batch.outputs?.some(item => item.ref === artifact.ref));
      const key = `${start.run_id}:${artifact.id}`;
      byId.set(key, { run_id: start.run_id, artifact_id: artifact.id, ref: artifact.ref, sha256: artifact.sha256,
        producer: start.tool, parents: artifact.parents, consumed: false, delivered: included.length > 0, accepted: included.some(batch => !!batch.reviewed_at) });
    }
  }
  const artifacts = [...byId.values()];
  for (const child of artifacts) {
    for (const parentId of child.parents) {
      const parent = byId.get(`${child.run_id}:${parentId}`);
      if (parent) parent.consumed = true;
    }
  }
  const acceptance = artifacts.filter(item => item.accepted);
  for (const child of acceptance) {
    for (const parentId of child.parents) {
      const parent = byId.get(`${child.run_id}:${parentId}`);
      if (parent && !parent.accepted) { parent.accepted = true; acceptance.push(parent); }
    }
  }
  return byId;
}

function diagnose(traces: Trace[], byId: Map<string, Lineage>) {
  const groups = new Map<string, Trace[]>();
  const pairs = new Map<string, z.infer<typeof pairSchema>>();
  for (const trace of traces) {
    const { start, finish } = trace;
    const group = [start.tool, start.version, start.task_type, start.environment, start.timing, start.source].join("|");
    const list = groups.get(group) ?? [];
    list.push(trace);
    groups.set(group, list);
    for (const artifact of finish?.artifacts ?? []) for (const parentId of new Set(artifact.parents)) {
      const parent = byId.get(`${start.run_id}:${parentId}`);
      if (!parent || parent.producer === start.tool) continue;
      const key = [parent.producer, start.tool, start.task_type, start.environment].join("|");
      const pair = pairs.get(key) ?? { from: parent.producer, to: start.tool, task_type: start.task_type, environment: start.environment, links: 0, runs: [] };
      pair.links++;
      if (!pair.runs.includes(start.run_id)) pair.runs.push(start.run_id);
      pairs.set(key, pair);
    }
  }
  const rows = [...groups.values()].map(group => {
    const start = group[0]!.start;
    const finished = group.flatMap(item => item.finish ? [item.finish] : []).sort((a, b) => a.at.localeCompare(b.at) || a.attempt_id.localeCompare(b.attempt_id));
    const success = finished.filter(item => item.result === "success");
    const durations = success.flatMap(item => item.duration_ms === null ? [] : [item.duration_ms]);
    const measuredTokens = finished.filter(item => item.input_tokens != null && item.output_tokens != null);
    const artifacts = finished.flatMap(item => item.artifacts.flatMap(artifact => {
      const row = byId.get(`${item.run_id}:${artifact.id}`);
      return row ? [row] : [];
    }));
    return summarySchema.parse({ tool: start.tool, version: start.version, task_type: start.task_type, environment: start.environment,
      timing: start.timing, source: start.source, seen: group.length, completed: finished.length, successful: success.length, failures: finished.length - success.length,
      observed_rate: finished.length ? success.length / finished.length : null, smoothed_rate: finished.length ? (success.length + 1) / (finished.length + 2) : null,
      measured_durations: durations.length, mean_ms: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
      ewma_ms: durations.reduce<number | null>((average, duration) => average === null ? duration : .2 * duration + .8 * average, null),
      input_tokens: measuredTokens.length ? measuredTokens.reduce((total, item) => total + (item.input_tokens ?? 0), 0) : null,
      output_tokens: measuredTokens.length ? measuredTokens.reduce((total, item) => total + (item.output_tokens ?? 0), 0) : null,
      token_samples: measuredTokens.length, produced: artifacts.length, consumed: artifacts.filter(item => item.consumed).length,
      delivered: artifacts.filter(item => item.delivered).length, accepted: artifacts.filter(item => item.accepted).length,
      reason: finished.length < 10 ? "small_sample" : success.length < finished.length ? "inspect_failures" : "observed",
      evidence_runs: [...new Set(group.map(item => item.start.run_id))].slice(0, 8),
    });
  }).sort((a, b) => a.tool.localeCompare(b.tool) || a.task_type.localeCompare(b.task_type));
  return { rows, pairs: [...pairs.values()] };
}

export const lciActions = {
  recordLciEvents: defineAction({
    description: "记录实际工具调用的起止和经核验的产物来源。只接受结构化事实。按执行单、尝试编号及事件类型幂等。",
    request: z.strictObject({ events: z.array(lciEventSchema).min(1).max(30) }),
    response: z.object({ enabled: z.boolean(), inserted: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const enabled = await captureEnabled(ctx);
      const incoming = new Map(args.events.map(event => [lciEventId(event), lciStoredEvent(event)]));
      if (incoming.size !== args.events.length) throw new Error("同一次提交不能包含重复的诊断事件");
      const ids = [...new Set(args.events.flatMap(event => [lciEventId(event), `${event.run_id}:${event.attempt_id}:tool_started`]))];
      const known = new Map((await db.select().from(schema.lciEvents).where(inArray(schema.lciEvents.id, ids))).map(row => [row.id, row]));
      const inserts = [];
      for (const event of args.events) {
        const row = incoming.get(lciEventId(event))!;
        const existing = known.get(row.id);
        if (existing) {
          if (existing.payloadJson !== row.payloadJson) throw new Error("诊断事件身份冲突");
          continue;
        }
        if (event.kind === "tool_started" && !enabled) continue;
        if (event.kind === "tool_finished") {
          const startId = `${event.run_id}:${event.attempt_id}:tool_started`;
          const start = known.get(startId) ?? (enabled ? incoming.get(startId) : undefined);
          // Starts already committed may finish after the switch is turned off.
          if (!start && !enabled) continue;
          if (!start || Date.parse(start.at) > Date.parse(event.at)) throw new Error("工具结束事件缺少对应开始或时间无效");
          if (event.result === "failed" && event.artifacts.length) throw new Error("失败事件不能登记通过核对的产物");
        }
        inserts.push(row);
      }
      if (inserts.length) {
        await db.insert(schema.lciEvents).values(inserts);
        ctx.invalidateQueries(["lci", "lci-trace", ...(inserts.some(event => event.kind === "tool_finished") ? ["capability-usage", "step-capabilities"] : [])]);
      }
      return { enabled, inserted: inserts.length };
    },
  }),
  getLciDiagnostics: defineAction({
    readOnly: true,
    description: "读取按任务和环境统计的工具观察值、采用与协作证据。可按执行单展开事件。",
    request: z.strictObject({ run_id: z.number().int().positive().optional(), task_type: z.string().max(120).optional() }),
    response: z.object({ enabled: z.boolean(), stats_version: z.string(), truncated: z.boolean(), task_types: z.array(z.string()), rows: z.array(summarySchema),
      pairs: z.array(pairSchema), artifacts: z.array(lineageSchema), events: z.array(lciEventSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const raw = await db.select().from(schema.lciEvents).where(and(args.run_id ? eq(schema.lciEvents.runId, args.run_id) : undefined))
        .orderBy(desc(schema.lciEvents.at), desc(schema.lciEvents.id)).limit(atMost + 1);
      const events = raw.slice(0, atMost).map(row => lciEventSchema.parse(JSON.parse(row.payloadJson))).reverse();
      const traces = materializeLciTraces(events);
      const runIds = [...new Set(traces.map(item => item.start.run_id))];
      const runs = [];
      for (let offset = 0; offset < runIds.length; offset += 200) {
        runs.push(...await db.select({ id: schema.runs.id, batchesJson: schema.runs.batchesJson }).from(schema.runs).where(inArray(schema.runs.id, runIds.slice(offset, offset + 200))));
      }
      const lineage = unrollLineage(traces, runs);
      const selected = args.task_type ? traces.filter(item => item.start.task_type === args.task_type) : traces;
      return { enabled: await captureEnabled(ctx), stats_version: statsVersion, truncated: raw.length > atMost,
        task_types: [...new Set(traces.map(item => item.start.task_type))].sort(), ...diagnose(selected, lineage),
        artifacts: args.run_id ? [...lineage.values()] : [], events: args.run_id ? events : [] };
    },
  }),
};
