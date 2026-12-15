import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { lciActions } from "../server/src/lci";
import type { z } from "zod";

const root = resolve(import.meta.dir, "..");

test("LCI preserves observed lineage and adoption, supports retry and turns off new capture", async () => {
  const app = await createApplication(root, testDir("lci-test"), false);
  try {
    const project = (await app.call("createProject", { name: "LCI fixture", goal: "test", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id })).data as { id: number };
    await app.call("claimRun", { id: run.id, claimed_by: "fixture" });
    await app.call("startRun", { id: run.id });
    const at = "2026-11-19T00:00:00.000Z";
    const parent = { id: "input", ref: "deliverables/input.json", sha256: "a".repeat(64), parents: [] };
    const child = { id: "output", ref: "deliverables/output.mp4", sha256: "b".repeat(64), parents: [parent.id] };
    const tool = (attempt: string, name: string) => ({ schema_version: 1, run_id: run.id, attempt_id: attempt, at,
      kind: "tool_started", tool: name, version: "1.0.0", task_type: "motion-composition", environment: "cpu", timing: "adapter", source: "live" });
    const finish = (attempt: string, artifacts: object[], duration_ms: number | null = null) => ({
      schema_version: 1, run_id: run.id, attempt_id: attempt, at, kind: "tool_finished", duration_ms, result: "success", artifacts,
    });
    const record = async (...events: object[]) => (await app.call("recordLciEvents", { events })).data;
    const read = async () => (await app.call("getLciDiagnostics", { run_id: run.id })).data as z.output<typeof lciActions.getLciDiagnostics.response>;
    const pair = [tool("make", "three.js"), finish("make", [parent], 1200), tool("assemble", "remotion"), finish("assemble", [child])];
    expect(await record(...pair)).toEqual({ enabled: true, inserted: 4 });
    expect(await record(...pair)).toEqual({ enabled: true, inserted: 0 });
    await expect(record(finish("make", [], 500))).rejects.toThrow("身份冲突");
    const batch = (await app.call("addRunBatch", { run_id: run.id, outputs: [{ label: "test", ref: child.ref }] })).data as { batch_id: string };
    const initial = await read();
    expect(initial.pairs[0]).toMatchObject({ from: "three.js", to: "remotion", links: 1, runs: [run.id] });
    expect(initial.artifacts.find(item => item.artifact_id === "input")).toMatchObject({ consumed: true, delivered: false, accepted: false });
    expect(initial.artifacts.find(item => item.artifact_id === "output")).toMatchObject({ delivered: true, accepted: false });
    expect(initial.rows.find(item => item.tool === "remotion")).toMatchObject({ mean_ms: null, input_tokens: null, smoothed_rate: 2 / 3, reason: "small_sample" });
    await app.call("acceptRunBatch", { run_id: run.id, batch_id: batch.batch_id });
    expect((await read()).artifacts.every(item => item.accepted)).toBe(true);
    await record(tool("in-flight", "67js"));
    await app.call("updatePreferences", { patch: { lci_capture: false } });
    expect(await record(tool("disabled", "67js"), finish("disabled", []))).toEqual({ enabled: false, inserted: 0 });
    expect(await record(finish("in-flight", [], 0))).toEqual({ enabled: false, inserted: 1 });
    expect((await read()).rows.find(item => item.tool === "67js")).toMatchObject({ successful: 1, mean_ms: 0 });
    const snapshot = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    const previous = await read();
    await app.call("importAll", snapshot);
    expect(await read()).toEqual(previous);
  } finally { app.raw.close(); }
});
