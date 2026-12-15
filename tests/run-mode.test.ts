import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Snapshot = { intents: { id: number; version: number }[]; unit_locks: { unit_id: string; status: string; content_hash: string }[]; project_version: number; task_pack_hash: string; steps: { key: string; status: string }[] };
type State = { record: { mode: string; policy: Record<string, unknown>; checkpoints: { id: string }[]; switches: { mode_from: string; mode_to: string; checkpoint_id: string | null; risks: string[] }[] };
  current: Snapshot; latest_checkpoint: { id: string } | null; drift: string[]; blockers: string[]; can_switch: boolean };
type Checkpoint = { id: string; mode: string; snapshot: Snapshot };

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let projectId = 0;
let workRun = 0;
let freshRun = 0;
let runId = 0;
let intentId = 0;
const state = async (id = runId, on: App = app) => (await on.call("getRunMode", { run_id: id })).data as State;
const checkpoint = async (args: Record<string, unknown> = {}) =>
  ((await app.call("recordRunCheckpoint", { run_id: runId, stage: "review", ...args })).data as { checkpoint: Checkpoint }).checkpoint;
const step = (key: string, status: string, note: string) => app.call("updateRunStep", { run_id: runId, key, status, note });

beforeAll(async () => {
  app = await createApplication(root, testDir("run-mode"), false);
  projectId = ((await app.call("createProject", { name: "陶瓷按钮", goal: "阻尼感的按压反馈", script: "按下后颜色从中心扩散" })).data as { id: number }).id;
  workRun = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("updatePreferences", { patch: { default_run_intent: "pretrain" } });
  freshRun = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("resetPreferences", {});
  const { id } = (await app.call("draftIntentContract", { project_id: projectId, target: "ceramic-button", purpose: "表现具有阻尼感的陶瓷按钮",
    invariants: [{ id: "colorLagsPress", text: "颜色变化滞后于按压位移" }], adjustable: [{ key: "colorDelay", value: "120" }] })).data as { id: number };
  intentId = id;
  const { contract } = (await app.call("getIntentContract", { id })).data as { contract: { updated_at: string } };
  await app.call("confirmIntentContract", { id, expected_updated_at: contract.updated_at, decision: "confirm" });
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("work and pretraining runs keep their initial policy after preferences change and may switch before execution", async () => {
  expect((await state(workRun)).record).toMatchObject({ mode: "production", policy: { reuse: "verified_only" }, checkpoints: [], switches: [] });
  const initial = await state(freshRun);
  expect(initial.record).toMatchObject({ mode: "debug", policy: { approval: "at_checkpoints", reuse: "allow_candidate", recording: "full" }, checkpoints: [], switches: [] });
  expect(initial).toMatchObject({ latest_checkpoint: null, blockers: [], can_switch: true });
  const switched = (await app.call("switchRunMode", { run_id: freshRun, mode: "production", checkpoint_id: null, reason: "直接交付", policy: { max_auto_retries: 1 } })).data as { policy: Record<string, unknown> };
  expect(switched.policy).toEqual({ approval: "major_changes", inspection: "incremental", reuse: "verified_only", recording: "minimal", max_auto_retries: 1 });
  await expect(app.call("switchRunMode", { run_id: freshRun, mode: "production", checkpoint_id: null, reason: "再切一次" })).rejects.toThrow("已经是正式制作");
  await expect(app.call("switchRunMode", { run_id: freshRun, mode: "debug", checkpoint_id: "cp-9", reason: "回到调试" })).rejects.toThrow("cp-9 不存在");
});

test("checkpoints are only recorded at safe pause points", async () => {
  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  await app.call("planRunSteps", { run_id: runId, steps: [{ key: "build", title: "搭建按钮" }, { key: "tune", title: "调颜色延迟" }] });
  await step("build", "running", "开始搭建");
  await expect(checkpoint()).rejects.toThrow("正在执行");
  expect((await state()).can_switch).toBe(false);
  await step("build", "completed", "按钮已搭好");
  await expect(app.call("switchRunMode", { run_id: runId, mode: "production", checkpoint_id: null, reason: "直接切" })).rejects.toThrow("请先记录检查点");

  const planned = (await app.call("planChange", { run_id: runId, intent_id: intentId, target: "ceramic-button", change: { colorDelay: "180" }, allowed_files: ["work/button-motion.ts"], verification: ["build"] })).data as { id: number; updated_at: string };
  await expect(checkpoint()).rejects.toThrow(`受控修改 #${planned.id}`);
  await app.call("resolveChangeRequest", { id: planned.id, expected_updated_at: planned.updated_at, decision: "cancel", note: "先不改" });
  await expect(checkpoint({ unit_refs: [{ id: "algorithms/not-there" }] })).rejects.toThrow("不存在");
  await expect(checkpoint({ step_key: "nope" })).rejects.toThrow("没有小目标");
});

test("switching three times keeps intent, versions and resource references identical", async () => {
  const first = await checkpoint({ stage: "build", step_key: "build", unit_refs: [{ id: "algorithms/music-beats" }], note: "按钮可运行" });
  expect(first).toMatchObject({ id: "cp-1", mode: "debug" });
  expect(first.snapshot.unit_locks).toEqual([expect.objectContaining({ unit_id: "algorithms/music-beats", status: "candidate" })]);
  expect(first.snapshot.intents.map(item => [item.id, item.version])).toEqual([[intentId, 1]]);

  let previous = first;
  for (const [index, mode] of (["production", "debug", "production"] as const).entries()) {
    const point = index === 0 ? first : await checkpoint({ note: `第 ${index + 1} 次切换前` });
    expect(point.snapshot).toEqual(first.snapshot);
    const result = (await app.call("switchRunMode", { run_id: runId, mode, checkpoint_id: point.id, reason: `第 ${index + 1} 次切换` })).data as { switch: { risks: string[] } };
    expect(result.switch.risks.some(risk => risk.includes("尚未验证"))).toBe(mode === "production");
    const now = await state();
    expect(now.record.mode).toBe(mode);
    expect(now.drift).toEqual([]);
    expect(now.current.intents).toEqual(first.snapshot.intents);
    expect(now.current.unit_locks).toEqual(first.snapshot.unit_locks);
    expect([now.current.project_version, now.current.task_pack_hash]).toEqual([first.snapshot.project_version, first.snapshot.task_pack_hash]);
    previous = point;
  }
  const record = (await state()).record;
  expect(record.switches.map(item => [item.mode_from, item.mode_to, item.checkpoint_id])).toEqual([
    ["debug", "production", "cp-1"], ["production", "debug", "cp-2"], ["debug", "production", previous.id],
  ]);
  expect(record.policy).toMatchObject({ reuse: "verified_only" });
});

test("a switch is refused on an older checkpoint or after the state drifted", async () => {
  const older = await checkpoint({ note: "旧检查点" });
  const latest = await checkpoint({ note: "新检查点" });
  await expect(app.call("switchRunMode", { run_id: runId, mode: "debug", checkpoint_id: older.id, reason: "回退" })).rejects.toThrow(`最新为 ${latest.id}`);

  const { contract } = (await app.call("getIntentContract", { id: intentId })).data as { contract: { updated_at: string } };
  await app.call("adjustIntentContract", { id: intentId, expected_updated_at: contract.updated_at, values: { colorDelay: "200" } });
  const drifted = await state();
  expect(drifted.drift).toEqual(["意图契约已修订、确认或调整"]);
  expect(drifted.can_switch).toBe(false);
  await expect(app.call("switchRunMode", { run_id: runId, mode: "debug", checkpoint_id: latest.id, reason: "回到调试" })).rejects.toThrow("请重新记录检查点");

  const again = await checkpoint({ note: "调整后" });
  await app.call("switchRunMode", { run_id: runId, mode: "debug", checkpoint_id: again.id, reason: "回到调试", by: "ai" });
  await step("tune", "running", "调整颜色延迟");
  expect((await state()).blockers.join("")).toContain("tune");
});

test("run modes survive export and import, are logged, and are removed with their run", async () => {
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("run-mode-restored"), false);
  await restored.call("importAll", { json: exported.json });
  expect((await state(runId, restored)).record).toEqual((await state()).record);
  expect((await state(freshRun, restored)).record.mode).toBe("production");

  const logs = app.raw.query("SELECT action FROM op_logs WHERE module = 'runmode' AND result = 'success'").all() as { action: string }[];
  expect(logs.filter(log => log.action === "切换执行模式").length).toBe(5);
  expect(app.raw.query("SELECT count(*) AS n FROM op_logs WHERE module = 'runmode' AND result = 'rejected'").get()).toMatchObject({ n: expect.any(Number) });

  await app.call("deleteRun", { id: freshRun });
  expect(app.raw.query("SELECT count(*) AS n FROM run_modes WHERE run_id = ?").get(freshRun)).toEqual({ n: 0 });
});
