import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { describeActions } from "../runtime/action-catalog";
import { Actions } from "../server/src/actions";
import { parseBackup } from "../shared/backup-format";
import { collectBoundaryEdges, collectCycles, forbiddenEdges } from "./architecture-boundaries";

const root = resolve(import.meta.dir, "..");

test("unrecognized or malformed backup envelopes cannot clear existing business data", async () => {
  const app = await createApplication(root, testDir("import-envelope"), false);
  try {
    const project = (await app.call("createProject", { name: "保留项目", goal: "保留目标", script: "保留版本" })).data as { id: number };
    await app.call("updatePreferences", { patch: { theme: "dark" } });
    const backup = JSON.parse(((await app.call("exportAll", { include_logs: false })).data as { json: string }).json);
    for (const value of [{}, [], { unrelated: true }, { ...backup, format: "other/export@1" }, { ...backup, projects: null }, { ...backup, scenes: [42] }, { ...backup, runs: {} }]) {
      await expect(app.call("importAll", { json: JSON.stringify(value) })).rejects.toThrow("导入失败");
      expect((await app.call("getProject", { id: project.id })).data).toMatchObject({ project: { name: "保留项目" } });
      expect((await app.call("getPreferences", {})).data).toMatchObject({ preferences: { theme: "dark" } });
    }
  } finally { app.raw.close(); }
});

test("backup format keeps synthetic legacy envelopes compatible and accepts explicit empty tables", () => {
  expect(parseBackup(readFileSync(resolve(root, "tests/fixtures/synthetic-legacy-export.json"), "utf8"))["projects"]).toBeArray();
  const empty = { format: "creative-harness/export@1", projects: [], versions: [], scenes: [], capabilities: [], reviews: [], lessons: [] };
  expect(parseBackup(JSON.stringify(empty))).toEqual(empty);
  const { versions: _unused, ...missing } = empty;
  expect(() => parseBackup(JSON.stringify(missing))).toThrow("versions");
});

test("AI action discovery exposes strict request and response contracts and supports one action", () => {
  const entries = describeActions(Actions, true, "updateRunStep");
  expect(entries).toHaveLength(1);
  expect(entries[0]!["name"]).toBe("updateRunStep");
  const request = entries[0]!["request"] as { required: string[]; properties: Record<string, unknown> };
  expect(request.required).toContain("run_id");
  expect(request.required).toContain("status");
  expect(request.required).toContain("note");
  expect(request).not.toHaveProperty("anyOf");
  expect(request.properties).toHaveProperty("tool");
  expect(entries[0]!["response"]).toMatchObject({ type: "object", properties: { ok: { type: "boolean", const: true } } });
  expect(() => describeActions(Actions, true, "notAnAction")).toThrow("未知动作");
  expect(describeActions(Actions, false, "getProject")[0]).not.toHaveProperty("request");
  expect(describeActions(Actions, true, "createRun")[0]!["request"]).toMatchObject({ required: ["project_id"], properties: { title: { default: "" } } });
});

test("legacy cross-layer edges remain explicitly ratcheted for Stage 2", () => {
  const baseline = JSON.parse(readFileSync(resolve(root, "tests/fixtures/architecture-baseline.json"), "utf8")) as { forbidden: string[]; cycles: string[] };
  expect(baseline.forbidden).toContain("runtime/server.ts -> scripts/lib/production-tools");
  expect(baseline.forbidden).toContain("server/src/frame-preview.tsx -> client/src/gsap-sketch");
  expect(baseline.forbidden.some(edge => edge.startsWith("client/") && edge.includes("runtime/"))).toBe(true);
  expect(forbiddenEdges(collectBoundaryEdges(root)).every(edge => baseline.forbidden.includes(edge))).toBe(true);
  expect(collectCycles(root).every(cycle => baseline.cycles.includes(cycle))).toBe(true);
});

test("malformed scalar and array arguments are rejected once and leave an audit trail", async () => {
  const app = await createApplication(root, testDir("param-audit"), false);
  try {
    const project = (await app.call("createProject", { name: "参数审计", goal: "", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id })).data as { id: number };
    const logs = () => (app.raw.query("SELECT count(*) AS n FROM op_logs WHERE result='rejected'").get() as { n: number }).n;
    for (const args of [null, [], 42, "text", { id: run.id }]) {
      const before = logs();
      await expect(app.call("claimRun", args)).rejects.toThrow("参数校验拒绝");
      expect(logs()).toBe(before + 1);
      expect((await app.call("listRuns", { run_id: run.id })).data).toMatchObject({ runs: [{ status: "pending" }] });
    }
  } finally { app.raw.close(); }
});
