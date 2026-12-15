import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { activateDesignPool } from "../server/src/design-pools";

type App = Awaited<ReturnType<typeof createApplication>>;
const root = resolve(import.meta.dir, "..");
let app: App;
let runId = 0;

beforeAll(async () => {
  app = await createApplication(root, testDir("reflex"), false);
  const projectId = ((await app.call("createProject", { name: "品牌片", goal: "发布短片", script: "" })).data as { id: number }).id;
  runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  await app.call("planRunSteps", { run_id: runId, steps: [{ key: "review", title: "批次审查" }] });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("the review pool recalls AI-tell standards by their triggers and says they can be overruled on the record", () => {
  const review = activateDesignPool({ at: new Date().toISOString(), prompt_budget_chars: 1600, pool: "review", task: "片尾 logo 定格，背景用光晕粒子" }, []);
  expect(review.elements.map(item => item.id)).toEqual(["tell-end-card", "tell-glow-fill"]);
  expect(review.elements[0]!.question).toContain("惯性门槛");
});

test("reflex and explainable standards can be overruled with a reason, hard constraints and user-approved ones cannot", async () => {
  await expect(app.call("recordStandardOverride", { run_id: runId, unit_id: "standards/review.constraints", reason: "赶时间" })).rejects.toThrow("工程硬约束");
  await expect(app.call("recordStandardOverride", { run_id: runId, unit_id: "standards/review.no-invented-facts", reason: "示意" })).rejects.toThrow("工程硬约束");
  await expect(app.call("recordStandardOverride", { run_id: runId, unit_id: "algorithms/music-beats", reason: "x" })).rejects.toThrow("不是判断标准");
  await expect(app.call("recordStandardOverride", { run_id: runId, unit_id: "standards/review.tell-end-card", step_key: "nope", reason: "x" })).rejects.toThrow("没有小目标");
  const done = (await app.call("recordStandardOverride", { run_id: runId, unit_id: "standards/review.tell-end-card", step_key: "review",
    reason: "品牌规范要求片尾标志定格 2 秒" })).data as { override: { class: string; by: string }; total: number };
  expect(done).toMatchObject({ override: { class: "reflex", by: "ai" }, total: 1 });
  await app.call("recordStandardOverride", { run_id: runId, unit_id: "standards/review.legibility", reason: "这一段刻意模糊", by: "user" });

  const plan = (await app.call("getRunExecutionPlan", { run_id: runId })).data as {
    reflex_checks: { unit_id: string; overridden: boolean }[]; finish_checks: { unit_id: string }[]; overrides: { unit_id: string; reason: string }[];
    baseline_checks: { unit_id: string }[];
  };
  expect(plan.reflex_checks.map(item => item.unit_id)).toEqual(["standards/review.tell-end-card"]);
  expect(plan.reflex_checks.find(item => item.unit_id === "standards/review.tell-end-card")?.overridden).toBe(true);
  expect(plan.reflex_checks.filter(item => item.overridden)).toHaveLength(1);
  expect(plan.finish_checks.map(item => item.unit_id)).toEqual(["standards/review.finish-detail"]);
  expect(plan.overrides.map(item => item.unit_id)).toEqual(["standards/review.tell-end-card", "standards/review.legibility"]);
  expect(plan.baseline_checks.map(item => item.unit_id)).toContain("standards/review.no-invented-facts");
  const logs = app.raw.query("SELECT count(*) AS n FROM op_logs WHERE module = 'runmode' AND action = '推翻判断标准' AND result = 'success'").get() as { n: number };
  expect(logs.n).toBe(2);
});
