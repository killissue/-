import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lciEventSchema } from "../shared/lci-event.mjs";
import { controlAuthHeaders } from "./lib/control-auth.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

export async function sendLciEvents(events, endpoint = "http://127.0.0.1:18735") {
  const base = new URL(endpoint);
  if (base.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("LCI only sends events to the local Forma");
  const reply = await fetch(new URL("/actions", base), {
    method: "POST", headers: await controlAuthHeaders(base, { "Content-Type": "application/json" }),
    body: JSON.stringify({ action: "recordLciEvents", args: { events: events.map(event => lciEventSchema.parse(event)) } }),
    signal: AbortSignal.timeout(2000),
  });
  const json = await reply.json();
  if (!reply.ok || !json.ok) throw new Error(json.error || "LCI event write failed");
  return json.data;
}

export function traceLciTool(runId, tool, endpoint) {
  const attemptId = randomUUID();
  const identity = { schema_version: 1, run_id: runId, attempt_id: attemptId };
  const start = { ...identity, at: new Date().toISOString(), kind: "tool_started", source: "live", ...tool };
  const began = performance.now();
  const recording = sendLciEvents([start], endpoint).catch(() => null);
  return async (result, detail = {}) => {
    const finish = { ...identity, kind: "tool_finished", at: new Date().toISOString(), result,
      duration_ms: Math.round(performance.now() - began), ...detail };
    const outcome = await recording;
    if (outcome && !outcome.enabled) return;
    try {
      await sendLciEvents(outcome ? [finish] : [start, finish], endpoint);
    } catch (error) {
      try {
        const spool = resolve(process.env.DIRECTOR_DATA_DIR || resolve(root, "data"), "lci-pending");
        await mkdir(spool, { recursive: true });
        await writeFile(resolve(spool, `${attemptId}.json`), JSON.stringify({ events: [start, finish] }), { flag: "wx" });
        process.stderr.write(`LCI 写入待重试：${attemptId}\n`);
      } catch (spoolError) {
        process.stderr.write(`LCI 写入与暂存均失败：${error.message}；${spoolError.message}\n`);
      }
    }
  };
}
