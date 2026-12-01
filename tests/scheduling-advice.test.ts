import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { schedulingAdviceActions } from "../server/src/actions/scheduling-advice";
import type { z } from "zod";

const root = resolve(import.meta.dir, "..");
test("tool advice is optional, scoped, measured and never changes the plan", async () => {
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/tool-advice-")), false);
  try {
    const { id } = (await app.call("createProject", { name: "advice", goal: "test", script: "" })).data as { id: number };
    const runs: number[] = [];
    for (let i = 0; i < 3; i++) runs.push(((await app.call("createRun", { project_id: id })).data as { id: number }).id);
    const at = "2026-11-20T10:00:00.000Z";
    const scope = { task_type: "3d-render", environment: "linux-cpu-fixture", timing: "adapter" };
    const candidates = [{ tool: "slow", version: "1" }, { tool: "steady", version: "1" }, { tool: "steady", version: "2" }, { tool: "missing", version: "1" }];
    const read = async (patch = {}) => {
      const result = await app.call("recommendRunTools", { ...scope, candidates, ...patch });
      expect(result.invalidated).toBe(false);
      return result.data as z.output<typeof schedulingAdviceActions.recommendRunTools.response>;
    };
    expect(await read()).toEqual({ advice: [], unassessed: candidates, basis: "insufficient" });
    const record = async (tool: string, n: number, extra: Record<string, unknown> = {}, oneRun = false) => {
      for (let i = 0; i < n; i++) {
        const identity = { schema_version: 1, at, run_id: runs[oneRun ? 0 : i % runs.length], attempt_id: `${tool}-${i}-${JSON.stringify(extra).length}` };
        await app.call("recordLciEvents", { events: [
          { ...identity, ...scope, tool, version: "1", source: "live", kind: "tool_started", ...extra },
          { ...identity, kind: "tool_finished", result: tool === "slow" && i < 4 ? "failed" : "success",
            duration_ms: i === 0 && tool === "slow" ? null : 100 + i * 10, artifacts: [] },
        ] });
      }
    };
    await record("steady", 10);
    await record("slow", 10);
    await record("missing", 10, {}, true);
    await record("steady", 10, { version: "2", source: "receipt" });
    await record("steady", 9, { version: "2", environment: "other-env" });
    await record("steady", 9, { version: "2", timing: "engine" });
    await record("steady", 9, { version: "2", task_type: "3d-preview" });
    const result = await read();
    expect(result.basis).toBe("observations");
    expect(result.advice.map(item => item.tool)).toEqual(["steady", "slow"]);
    expect(result.advice[0]).toMatchObject({ attempts: 10, runs: 3, observed_rate: 1, typical_ms: { p25: 120, p50: 140, p75: 170, samples: 10 } });
    expect(result.advice[1]).toMatchObject({ attempts: 10, successes: 6, observed_rate: 0.6 });
    expect(result.advice[1]?.typical_ms).toBeUndefined();
    expect(result.unassessed).toEqual(candidates.slice(2));
    expect((await read({ environment: "other-env" })).basis).toBe("insufficient");
    await app.call("planRunSteps", { run_id: runs[0], steps: [{ key: "manual", title: "按原流程" }] });
    const planned = (await app.call("listRuns", { run_id: runs[0] })).data as { runs: { steps: { tool: string; capability_choices?: string[] }[] }[] };
    expect(planned.runs[0]?.steps[0]).toMatchObject({ key: "manual", tool: "Codex" });
    expect(planned.runs[0]?.steps[0]?.capability_choices).toBeUndefined();
  } finally { app.raw.close(); }
});
