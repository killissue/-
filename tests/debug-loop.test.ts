import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Compare = {
  files: { path: string; status: string; added_lines: number; removed_lines: number; restorable: boolean }[];
  change_keys_touched: string[]; other_controls_touched: { key: string; file: string }[];
  unreported_files: string[]; claimed_unchanged: string[]; reverted: { note: string } | null;
};
type Plan = {
  mode: string; units: { usable: { id: string; note: string }[]; blocked: { id: string; reason: string }[] };
  baseline_checks: { unit_id: string }[]; changed_scenes: { id: string; kind: string }[];
  steps: { step_key: string; consecutive_failures: number; escalate: boolean }[]; notes: string[];
};

const root = resolve(import.meta.dir, "..");
let app: App;
let motion = "";
let extra = "";
const original = "export const colorDelay = 120;\nexport const pressDepth = 4;\n";
const compare = async (id: number) => (await app.call("compareChange", { id })).data as Compare;
const updatedAt = async (id: number) =>
  ((await app.call("listChangeRequests", {})).data as { changes: { id: number; updated_at: string }[] }).changes.find(item => item.id === id)!.updated_at;

beforeAll(async () => {
  app = await createApplication(root, mkdtempSync(resolve(root, "work/debug-loop-")), false);
  const dir = relative(root, mkdtempSync(resolve(root, "work/debug-loop-files-"))).replaceAll("\\", "/");
  motion = `${dir}/button-motion.ts`;
  extra = `${dir}/button-extra.ts`;
  writeFileSync(resolve(root, motion), original);
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("the debug loop compares a change against its snapshot, flags other parameters and unreported files, and reverts", async () => {
  const projectId = ((await app.call("createProject", { name: "陶瓷按钮", goal: "阻尼感", script: "" })).data as { id: number }).id;
  const runId = ((await app.call("createRun", { project_id: projectId })).data as { id: number }).id;
  const intentId = ((await app.call("draftIntentContract", { project_id: projectId, target: "ceramic-button", purpose: "阻尼感的陶瓷按钮",
    invariants: [{ id: "colorLagsPress", text: "颜色变化滞后于按压位移" }],
    adjustable: [{ key: "colorDelay", value: "120" }, { key: "pressDepth", value: "4" }],
    index: { files: [{ role: "motion", path: motion }], controls: ["colorDelay", "pressDepth"] } })).data as { id: number }).id;
  const { contract } = (await app.call("getIntentContract", { id: intentId })).data as { contract: { updated_at: string } };
  await app.call("confirmIntentContract", { id: intentId, expected_updated_at: contract.updated_at, decision: "confirm" });

  const plan = (await app.call("planChange", { run_id: runId, intent_id: intentId, target: "ceramic-button", change: { colorDelay: "180" },
    allowed_files: [motion, extra], verification: ["build"] })).data as { id: number; updated_at: string };
  expect((await compare(plan.id)).files.map(file => file.status)).toEqual(["unchanged", "unchanged"]);

  writeFileSync(resolve(root, motion), "export const colorDelay = 180;\nexport const pressDepth = 6;\n");
  writeFileSync(resolve(root, extra), "export const glow = true;\n");
  let diff = await compare(plan.id);
  expect(diff.files.map(file => [file.path, file.status, file.added_lines, file.removed_lines])).toEqual([[motion, "modified", 2, 2], [extra, "created", 2, 0]]);
  expect(diff.change_keys_touched).toEqual(["colorDelay"]);
  expect(diff.other_controls_touched).toEqual([expect.objectContaining({ key: "pressDepth", file: motion })]);

  const result = (await app.call("recordChangeResult", { id: plan.id, expected_updated_at: plan.updated_at, files_changed: [motion],
    preserve_results: [{ item: "colorLagsPress", status: "broken", evidence: "时间轴采样：颜色先于位移变化" }],
    verification_results: [{ check: "build", result: "pass", evidence: "bun run build 通过" }], summary: "颜色延迟改为 180" })).data as { status: string };
  expect(result.status).toBe("failed");
  diff = await compare(plan.id);
  expect([diff.unreported_files, diff.claimed_unchanged]).toEqual([[extra], []]);

  await expect(app.call("revertChange", { id: plan.id, expected_updated_at: plan.updated_at, note: "回到修改前" })).rejects.toThrow("已被更新");
  const reverted = (await app.call("revertChange", { id: plan.id, expected_updated_at: await updatedAt(plan.id), note: "保留关系被破坏" })).data as { status: string; restored: string[]; deleted: string[] };
  expect(reverted).toMatchObject({ status: "failed", restored: [motion], deleted: [extra] });
  expect(readFileSync(resolve(root, motion), "utf8")).toBe(original);
  expect(existsSync(resolve(root, extra))).toBe(false);
  expect((await compare(plan.id)).reverted).toMatchObject({ note: "保留关系被破坏" });
  await expect(app.call("revertChange", { id: plan.id, expected_updated_at: await updatedAt(plan.id), note: "再来一次" })).rejects.toThrow("回退过");

  const second = (await app.call("planChange", { run_id: runId, intent_id: intentId, target: "ceramic-button", change: { colorDelay: "150" },
    allowed_files: [motion], verification: ["build"] })).data as { id: number; updated_at: string };
  await app.call("recordChangeResult", { id: second.id, expected_updated_at: second.updated_at, files_changed: [],
    preserve_results: [{ item: "colorLagsPress", status: "kept", evidence: "时间轴采样" }],
    verification_results: [{ check: "build", result: "pass", evidence: "构建通过" }], summary: "未改动" });
  await expect(app.call("revertChange", { id: second.id, expected_updated_at: await updatedAt(second.id), note: "撤销" })).rejects.toThrow("已通过");
});

test("the production loop blocks unverified units, keeps baseline checks, shows the incremental scope and escalates repeated failures", async () => {
  const projectId = ((await app.call("createProject", { name: "卡点短片", goal: "节拍卡点短片", script: "" })).data as { id: number }).id;
  await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { entries: [] } });
  await app.call("updatePreferences", { patch: { default_run_intent: "pretrain" } });
  const runId = ((await app.call("createRun", { project_id: projectId })).data as { id: number }).id;
  await app.call("resetPreferences", {});
  const plan = async () => (await app.call("getRunExecutionPlan", { run_id: runId })).data as Plan;

  let current = await plan();
  expect(current.mode).toBe("debug");
  expect(current.units.usable).toContainEqual(expect.objectContaining({ id: "algorithms/music-beats", note: "未验证，使用时标注风险" }));
  expect(current.baseline_checks.map(item => item.unit_id)).toEqual([
    "standards/review.constraints", "standards/review.continuity", "standards/review.deliverable", "standards/review.legibility", "standards/review.no-invented-facts",
  ]);
  expect(current.changed_scenes).toEqual([]);
  await app.call("upsertScene", { project_id: projectId, title: "片头", slug: "intro", dur_frames: 90, intent: "节拍落点", style: "", camera: "", motion: "",
    material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] });
  expect((await plan()).changed_scenes).toEqual([{ id: "intro", kind: "added" }]);

  await app.call("switchRunMode", { run_id: runId, mode: "production", checkpoint_id: null, reason: "直接交付" });
  current = await plan();
  expect(current.units.blocked).toContainEqual(expect.objectContaining({ id: "algorithms/music-beats" }));
  expect(current.units.usable.some(unit => unit.id === "algorithms/music-beats")).toBe(false);
  expect(current.notes.some(note => note.includes("本模式不引用"))).toBe(true);

  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  await app.call("planRunSteps", { run_id: runId, steps: [{ key: "render", title: "渲染" }] });
  const attempt = async (result: "success" | "fail") =>
    (await app.call("recordRunAttempt", { run_id: runId, step_key: "render", result, note: result === "fail" ? "导出失败" : "导出成功" })).data as
      { consecutive_failures: number; retries_left: number; escalate: boolean; suggestion: string };
  expect(await attempt("fail")).toMatchObject({ consecutive_failures: 1, retries_left: 2, escalate: false });
  expect(await attempt("fail")).toMatchObject({ consecutive_failures: 2, retries_left: 1, escalate: false });
  const third = await attempt("fail");
  expect(third).toMatchObject({ consecutive_failures: 3, retries_left: 0, escalate: true });
  expect(third.suggestion).toContain("切换到试制与复测");
  current = await plan();
  expect(current.steps).toEqual([expect.objectContaining({ step_key: "render", consecutive_failures: 3, escalate: true })]);
  expect(current.notes.some(note => note.includes("试制与复测"))).toBe(true);
  expect(await attempt("success")).toMatchObject({ consecutive_failures: 0, escalate: false });
  await expect(app.call("recordRunAttempt", { run_id: runId, step_key: "nope", result: "fail", note: "x" })).rejects.toThrow("没有小目标");
  const mode = (await app.call("getRunMode", { run_id: runId })).data as { record: { attempts: { result: string }[] } };
  expect(mode.record.attempts.map(item => item.result)).toEqual(["fail", "fail", "fail", "success"]);
});

test("JSON import never binds an imported change to a same-number local snapshot", async () => {
  const originalApp = await createApplication(root, mkdtempSync(resolve(root, "work/snapshot-original-")), false);
  const importedApp = await createApplication(root, mkdtempSync(resolve(root, "work/snapshot-import-")), false);
  try {
    const plan = async (targetApp: App, name: string, path: string) => {
      const { id: project_id } = (await targetApp.call("createProject", { name, goal: "快照测试", script: "" })).data as { id: number };
      return (await targetApp.call("planChange", { project_id, target: name, change: { colorDelay: "20" },
        allowed_files: [path], verification: ["对照"] })).data as { id: number; updated_at: string };
    };
    const local = await plan(originalApp, "原本机记录", motion);
    const other = await plan(importedApp, "来自其他备份", extra);
    expect(local.id).toBe(other.id);
    expect((await originalApp.call("compareChange", { id: local.id })).data).toMatchObject({ files: [{ path: motion }] });
    const { json } = (await importedApp.call("exportAll", { include_logs: false })).data as { json: string };
    expect(json).not.toContain("snapshot_key");
    await originalApp.call("importAll", { json });
    await expect(originalApp.call("compareChange", { id: other.id })).rejects.toThrow("没有可用的本机文件快照");
    await expect(originalApp.call("revertChange", { id: other.id, expected_updated_at: other.updated_at, note: "验证不执行错误回退" }))
      .rejects.toThrow("没有可用的本机文件快照");
    expect(readFileSync(resolve(root, motion), "utf8")).toBe(original);
  } finally {
    originalApp.reader.raw.close(); originalApp.raw.close();
    importedApp.reader.raw.close(); importedApp.raw.close();
  }
});

test("rollback rejects damaged snapshot bytes before restoring any file", async () => {
  const data = mkdtempSync(resolve(root, "work/snapshot-damage-"));
  const fixture = await createApplication(root, data, false);
  const originalExtra = "export const extra = 1;\n";
  writeFileSync(resolve(root, extra), originalExtra);
  try {
    const { id: project_id } = (await fixture.call("createProject", { name: "损坏快照", goal: "验证回退", script: "" })).data as { id: number };
    const plan = (await fixture.call("planChange", { project_id, target: "motion", change: { colorDelay: "20" },
      allowed_files: [motion, extra], verification: ["对照"] })).data as { id: number; updated_at: string };
    const row = fixture.raw.query("SELECT record_json AS json FROM change_requests WHERE id=?").get(plan.id) as {json:string};
    const key = JSON.parse(row.json).snapshot_key as string;
    const edited = "export const colorDelay = 20;\n";
    writeFileSync(resolve(root, motion), edited);
    writeFileSync(resolve(data, "change-snapshots", String(plan.id), key, "1.bin"), "damaged");
    await expect(fixture.call("revertChange", { id: plan.id, expected_updated_at: plan.updated_at, note: "验证预检" }))
      .rejects.toThrow("快照文件校验失败");
    expect(readFileSync(resolve(root, motion), "utf8")).toBe(edited);
    expect(readFileSync(resolve(root, extra), "utf8")).toBe(originalExtra);
  } finally {
    writeFileSync(resolve(root, motion), original);
    fixture.reader.raw.close(); fixture.raw.close();
  }
});
