import { expect, test } from "bun:test";
import { selectPoolGoal } from "../server/src/actions/lib/run";
import { activationResponse, existingActivation } from "../server/src/design-pools";
import { putStepPool, runPoolSchema, stepPools, type RunPool } from "../shared/design-pools";
import { runStepsSchema } from "../shared/execution";

const at = "2026-05-01T00:00:00.000Z";
const empty: RunPool["activation"] = { pool: "imagination", task: "试样", registry_version: 2,
  at, prompt_budget_chars: 700, prompt_chars: 0, elements: [] };
const hit = { ...empty, prompt_chars: 20, elements: [{ id: "focus", title: "焦点", matches: ["焦点"], question: "先看到什么？" }] };
const hypothesis = { element_id: "@free", proposition: "延迟字幕", mechanism: "减少竞争",
  expected_effect: "先看到动作", verify: "比较两版首个注视点", tradeoff: "阅读时间变短" };

test("双池区分领取、拆分、分组和未开始，提示当前叶目标 key", () => {
  const run = { id: 7, status: "claimed" } as const;
  const steps = runStepsSchema.parse([{ key: "group", title: "组" }, { key: "test", parent_key: "group", title: "试样" }]);
  expect(() => selectPoolGoal({ ...run, status: "pending" }, steps, "test")).toThrow(/claimRun/);
  expect(() => selectPoolGoal(run, [], "test")).toThrow(/planRunSteps/);
  expect(() => selectPoolGoal(run, steps, "group")).toThrow(/分组.*updateRunStep.*test/);
  expect(() => selectPoolGoal(run, steps, "test")).toThrow(/updateRunStep/);
  const leaf = steps[1]!;
  leaf.status = "running";
  expect(() => selectPoolGoal(run, steps, "unknown")).toThrow(/不存在.*key=test/);
  expect(selectPoolGoal(run, steps, "test")).toBe(leaf);
  expect(selectPoolGoal({ ...run, status: "running" }, steps, "test")).toBe(leaf);
  expect(() => selectPoolGoal({ ...run, status: "done" }, steps, "test")).toThrow(/只读/);
});

test("同参重放，只有未提交的空召回能调整，不能换批次或覆盖已有结果", () => {
  const retry = { ...empty, task: "试验焦点" };
  expect(existingActivation({ activation: empty }, empty)?.hint).toContain("@free");
  expect(existingActivation({ activation: empty }, retry)).toBeUndefined();
  expect(existingActivation({ activation: hit }, empty)?.activation).toBe(hit);
  expect(() => existingActivation({ activation: hit }, retry)).toThrow(/已命中/);
  const reported = runPoolSchema.parse({ activation: empty, reported_at: at,
    result: { pool: "imagination", hypotheses: [], conclusion: "没有假设" } });
  expect(existingActivation(reported, empty)?.hint).toContain("已提交");
  expect(() => existingActivation(reported, retry)).toThrow(/已提交/);
  const review = { ...empty, pool: "review" as const, batch: { id: "b", outputs: [{ label: "样片", ref: "a.mp4" }] } };
  expect(() => existingActivation({ activation: review }, { ...review, batch_id: "c" })).toThrow(/批次/);
  expect(existingActivation({ activation: review }, { ...review, batch_id: "b", task: "焦点" })).toBeUndefined();
});

test("有无命中均可自由假设，保留验证方法、取舍及历史单池记录", () => {
  const record = { activation: empty, reported_at: at,
    result: { pool: "imagination", hypotheses: [hypothesis], conclusion: "待验证" } };
  const saved = runPoolSchema.parse(record);
  for (const change of [{ verify: " " }, { tradeoff: "" }, { element_id: "fake" }])
    expect(runPoolSchema.safeParse({ ...record, result: { ...record.result, hypotheses: [{ ...hypothesis, ...change }] } }).success).toBe(false);
  expect(runPoolSchema.safeParse({ ...record, activation: hit }).success).toBe(true);
  const step = { design_pool: runPoolSchema.parse({ activation: { ...empty, registry_version: 1, pool: "review" } }) };
  putStepPool(step, saved);
  expect(stepPools(step)).toEqual([saved, step.design_pool]);
  expect(step.design_pool.activation.pool).toBe("review");
});

test("空审查能如实提交空发现，有发现仍需命中并遵守证据约束", () => {
  const activation = { ...empty, pool: "review" as const };
  expect(activationResponse(activation).hint).toContain("findings=[]");
  const result = { pool: "review", conclusion: "未发现问题", findings: [] };
  expect(runPoolSchema.safeParse({ activation, result, reported_at: at }).success).toBe(true);
  const finding = { element_id: "@free", category: "predicted_risk", claim: "焦点不清", action: "延迟字幕" };
  expect(runPoolSchema.safeParse({ activation, result: { ...result, findings: [finding] }, reported_at: at }).success).toBe(false);
  const review = { ...hit, pool: "review", batch: { id: "b", outputs: [{ label: "样片", ref: "a.mp4" }] } };
  const observed = (ref?: string) => runPoolSchema.safeParse({ activation: review, reported_at: at, result: { ...result,
    findings: [{ ...finding, category: "hard_error", element_id: "focus",
      evidence: ref ? { ref, location: "0:02", observation: "字幕遮挡主体" } : undefined }] } }).success;
  expect(observed()).toBe(false);
  expect(observed("other.mp4")).toBe(false);
  expect(observed("a.mp4")).toBe(true);
});
