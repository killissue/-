import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { RunStep } from "../shared/execution";
import type { RunPool } from "../shared/design-pools";
import type { workflowCapabilityActions } from "../server/src/actions/workflow-capabilities";
import type { z } from "zod";

const root = resolve(import.meta.dir, "..");
test("AI goals advance individually, reject conflicting active goals, and survive restart and backups", async () => {
  const directory = mkdtempSync(resolve(root, "work/goal-tests-"));
  let app = await createApplication(root, directory, false);
  const restored = await createApplication(root, mkdtempSync(resolve(root, "work/goal-restored-")), false);
  try {
    const project = (await app.call("createProject", { name: "目标验收", goal: "验证逐项执行", script: "5 秒动画" })).data as { id: number };
    const run = (await app.call("createRun", { project_id: project.id })).data as { id: number };
    await expect(app.call("planRunSteps", { run_id: run.id, steps: [{ key: "a", parent_key: "b", title: "a" }, { key: "b", parent_key: "a", title: "b" }] })).rejects.toThrow("循环");
    await app.call("planRunSteps", { run_id: run.id, steps: [{ key: "film", title: "影片制作" }, { key: "draw", parent_key: "film", title: "绘制角色", tool: "SVG" }, { key: "animate", parent_key: "film", title: "动画", tool: "Remotion" }] });
    await expect(app.call("planRunSteps", { run_id: run.id, steps: [{ key: "replace", title: "覆盖结果" }] })).rejects.toThrow("不能覆盖");
    const update = (key: string, status: string, note = "真实操作说明") => app.call("updateRunStep", { run_id: run.id, key, status, note });
    await expect(update("draw", "running")).rejects.toThrow("领取");
    await app.call("claimRun", { id: run.id, claimed_by: "Codex" });
    await app.call("startRun", { id: run.id });
    await update("draw", "running");
    const used = { run_id: run.id, key: "draw", status: "running", note: "实际使用" };
    await expect(app.call("updateRunStep", { ...used, usage: [{ slug: "missing-skill", kind: "skill" }] })).rejects.toThrow("未登记");
    const fixtures = [
      { slug: "fixture-skill", name: "图解 Skill", kind: "skill" },
      { slug: "fixture-cli", name: "图形工具", kind: "cli" },
    ];
    for (const item of fixtures) await app.call("upsertCapability", {
      ...item, status: "registered-manual", version: "v1", description: "", repo_url: "", license: "", attribution: "",
      interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], notes: "",
    });
    const usage = [{ slug: "fixture-skill", kind: "skill" }, { slug: "fixture-cli", kind: "capability" }];
    await expect(app.call("updateRunStep", { ...used, status: "pending", usage })).rejects.toThrow("待开始");
    await expect(app.call("updateRunStep", { ...used, usage: [{ slug: "fixture-cli", kind: "skill" }] })).rejects.toThrow("Skill");
    await app.call("updateRunStep", { ...used, usage });
    await app.call("updateRunStep", { ...used, usage });
    await expect(update("animate", "running")).rejects.toThrow("同一时间");
    await expect(update("film", "completed")).rejects.toThrow("子目标");
    await expect(app.call("completeRun", { id: run.id, summary: "提前完成", outputs: [{ label: "预览", ref: "deliverables/test.html" }], check_results: [] })).rejects.toThrow("小目标未完成");
    await app.call("updateRunStep", { run_id: run.id, key: "draw", status: "completed", note: "角色文件已保存", evidence: "deliverables/rabbit.svg" });
    await update("animate", "running", "调用 Remotion 生成时间轴");
    await update("animate", "waiting", "等待预览检查");
    app.raw.close();
    app = await createApplication(root, directory, false);
    const getSteps = async (target: typeof app) => ((await target.call("listRuns", {})).data as { runs: { steps: RunStep[] }[] }).runs[0]!.steps;
    const steps = await getSteps(app);
    expect(steps[1]!.status).toBe("completed");
    expect(steps[0]!.usage).toBeUndefined();
    expect(steps[2]!.usage).toBeUndefined();
    expect(steps[1]!.usage?.map(({ name, kind, version }) => [name, kind, version])).toEqual([
      ["图解 Skill", "skill", "v1"], ["图形工具", "capability", "v1"],
    ]);
    expect(steps[1]!.evidence).toBe("deliverables/rabbit.svg");
    expect(steps[2]!.status).toBe("waiting");
    expect(steps[2]!.updates.map(update => update.status)).toEqual(["running", "waiting"]);
    const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    await restored.call("importAll", { json: exported.json });
    expect(await getSteps(restored)).toEqual(steps);
    const malformed = JSON.parse(exported.json);
    malformed.runs[0].steps[1].parent_key = "missing";
    malformed.projects[0].name = "不能写入";
    await expect(restored.call("importAll", { json: JSON.stringify(malformed) })).rejects.toThrow("父目标不存在");
    expect(await getSteps(restored)).toEqual(steps);
    await update("animate", "running", "继续检查");
    await update("animate", "completed", "已完成动画与预览检查");
    await app.call("completeRun", { id: run.id, summary: "完成制作", outputs: [{ label: "预览", ref: "deliverables/test.html" }], check_results: [] });
    await expect(update("animate", "running")).rejects.toThrow("终态");
  } finally { app.raw.close(); restored.raw.close(); }
});

test("capability suggestions use frozen scenes and choices are distinct from actual usage", async () => {
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/step-capabilities-")), false);
  try {
    const { id: project_id } = (await app.call("createProject", { name: "能力验收", goal: "测试", script: "" })).data as { id: number };
    const blank = { project_id, dur_frames: 60, style: "", camera: "", motion: "", material: "", sound: "",
      keep: "", avoid: "", layers: [], marks: [], cues: [] };
    const { id: scene_id } = (await app.call("upsertScene", { ...blank, slug: "model", title: "物体", intent: "三维建模" })).data as { id: number };
    await app.call("upsertScene", { ...blank, slug: "math", title: "公式", intent: "公式推导" });
    const register = (slug: string, triggers: string[]) => app.call("upsertCapability", {
      slug, name: slug, version: "v1", kind: "cli", status: "registered-manual", triggers,
      description: "", repo_url: "", license: "", attribution: "", inputs: "", outputs: "", interfaces: [], checks: [], notes: "",
    });
    await register("viz3d", ["三维建模"]);
    await register("formula-tool", ["公式推导"]);
    const { id: run_id } = (await app.call("createRun", { project_id })).data as { id: number };
    const target = { run_id, key: "scene" };
    await app.call("planRunSteps", { run_id, steps: [{ key: target.key, title: "制作镜头" }] });
    await app.call("upsertScene", { ...blank, id: scene_id, slug: "model", title: "物体", intent: "新的规划" });
    const read = async () => (await app.call("getRunStepCapabilities", { ...target, scene_id: "model" })).data as
      z.output<typeof workflowCapabilityActions.getRunStepCapabilities.response>;
    const stats = async (slug: string) => ((await app.call("getCapabilityUsage", {})).data as
      z.output<typeof workflowCapabilityActions.getCapabilityUsage.response>).rows.find(row => row.slug === slug);
    const change = (slug: string, change: { kind: "choose"; selected: boolean } | { kind: "use"; evidence: string }) =>
      app.call("recordRunStepCapability", { ...target, slug, change });
    const options = (await read()).options;
    expect(options.find(item => item.slug === "viz3d")?.matched).toEqual(["三维建模"]);
    expect(options.find(item => item.slug === "formula-tool")?.matched).toEqual([]);
    await change("formula-tool", { kind: "choose", selected: true });
    expect((await read()).options.find(item => item.slug === "formula-tool")).toMatchObject({ chosen: true, used: false });
    expect(await stats("formula-tool")).toMatchObject({ finished: 0, goals: 0 });
    const use = { kind: "use", evidence: "已采用公式推导顺序" } as const;
    await expect(change("formula-tool", use)).rejects.toThrow("尚未开始");
    await app.call("claimRun", { id: run_id, claimed_by: "fixture" });
    await app.call("startRun", { id: run_id });
    await app.call("updateRunStep", { ...target, status: "running", note: "已开始制作" });
    await change("formula-tool", use);
    await change("formula-tool", use);
    await change("formula-tool", { kind: "choose", selected: false });
    expect((await read()).options.find(item => item.slug === "formula-tool")).toMatchObject({ chosen: false, used: true });
    expect(await stats("formula-tool")).toMatchObject({ finished: 0, goals: 1 });

    const identity = { run_id, attempt_id: "preview", at: new Date().toISOString(), schema_version: 1 };
    const start = { ...identity, kind: "tool_started", tool: "67js", version: "0.19.0", task_type: "3d-preview",
      environment: "cpu", timing: "adapter", source: "live" };
    const finish = { ...identity, kind: "tool_finished", result: "success", duration_ms: 100 };
    await app.call("recordLciEvents", { events: [start, { ...start, attempt_id: "incomplete" }] });
    expect(await stats("viz3d")).toMatchObject({ finished: 0, goals: 0 });
    await app.call("recordLciEvents", { events: [finish] });
    expect(await stats("viz3d")).toMatchObject({ finished: 1, successful: 1, failed: 0, goals: 0 });
  } finally { app.raw.close(); }
});

test("design pools recall task-specific elements and bind findings to one run batch", async () => {
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/pool-tests-")), false);
  try {
    const call = (name: string, args: unknown) => app.call(name, args);
    const { id: project_id } = (await call("createProject", { name: "双池验收", goal: "验证设计", script: "" })).data as { id: number };
    const { id: run_id } = (await call("createRun", { project_id })).data as { id: number };
    await call("planRunSteps", { run_id, steps: [{ key: "idea", title: "设计" }, { key: "risk", title: "前置审查" }, { key: "review", title: "批次审查" }, { key: "predict", title: "只做预测" }] });
    const idea = { run_id, key: "idea", pool: "imagination", task: "注意力与光标提示", prompt_budget_chars: 200 };
    await expect(call("activateRunPool", idea)).rejects.toThrow("领取");
    await call("claimRun", { id: run_id, claimed_by: "test" });
    await call("startRun", { id: run_id });
    const update = (key: string, status: string) => call("updateRunStep", { run_id, key, status, note: "双池测试" });
    await update("idea", "running");
    const activated = await call("activateRunPool", idea);
    const { activation } = activated.data as { activation: RunPool["activation"] };
    expect(activation.elements.map(element => element.id)).toEqual(["attention"]);
    expect(activation.prompt_chars).toBeLessThanOrEqual(200);
    expect((await call("activateRunPool", idea)).data).toEqual(activated.data);
    await expect(update("idea", "completed")).rejects.toThrow("先记录");
    const hypothesis = { element_id: "attention", proposition: "把提示放在段尾", mechanism: "沿视线加入提示",
      expected_effect: "减少找回下一行的时间", verify: "比较同机位停留帧", tradeoff: "占用一行" };
    await expect(call("recordRunPoolResult", { run_id, key: "idea", result: {
      pool: "imagination", hypotheses: [{ ...hypothesis, element_id: "sound" }], conclusion: "缺少来源",
    } })).rejects.toThrow("本次召回");
    await call("recordRunPoolResult", { run_id, key: "idea", result: { pool: "imagination", hypotheses: [hypothesis], conclusion: "保留比较方案" } });
    await update("idea", "completed");

    await update("risk", "running");
    await call("activateRunPool", { run_id, key: "risk", pool: "review", task: "检查字幕可读性" });
    const finding = { element_id: "legibility", claim: "可能停留太短", action: "测量有效帧数" };
    const risk = { run_id, key: "risk" };
    await expect(call("recordRunPoolResult", { ...risk, result: {
      pool: "review", findings: [{ ...finding, category: "evidence_defect" }], conclusion: "缺少证据",
    } })).rejects.toThrow("批次产物与定位");
    await call("recordRunPoolResult", { ...risk, result: {
      pool: "review", findings: [{ ...finding, category: "predicted_risk" }], conclusion: "待实际预览",
    } });
    await update("risk", "completed");

    const ref = "deliverables/pool-check.webm";
    const { batch_id } = (await call("addRunBatch", { run_id, outputs: [{ label: "样片", ref }] })).data as { batch_id: string };
    await update("review", "running");
    const review = { run_id, key: "review", pool: "review", task: "检查提示文字" };
    await expect(call("activateRunPool", review)).rejects.toThrow(batch_id);
    await expect(call("activateRunPool", { ...review, planning_only: true, batch_id })).rejects.toThrow("仅预测");
    await expect(call("activateRunPool", { ...review, batch_id: "unknown" })).rejects.toThrow("批次不存在");
    await call("activateRunPool", { ...review, batch_id });
    const evidence = { ref, location: "第 30 帧", observation: "完整文字只显示 10 帧" };
    const submit = (ref: string) => call("recordRunPoolResult", { run_id, key: "review", result: {
      pool: "review", findings: [{ ...finding, category: "evidence_defect", evidence: { ...evidence, ref } }], conclusion: "下一批延长停留",
    } });
    await expect(submit("deliverables/other.webm")).rejects.toThrow("属于本次绑定");
    await submit(ref);
    await update("review", "completed");
    await update("predict", "running");
    const onlyPredict = await call("activateRunPool", { ...review, key: "predict", planning_only: true });
    expect((onlyPredict.data as { activation: RunPool["activation"] }).activation.batch).toBeUndefined();
    expect((await call("activateRunPool", { ...review, key: "predict", planning_only: true })).data).toEqual(onlyPredict.data);
    const { runs } = (await call("listRuns", { run_id })).data as { runs: { steps: RunStep[] }[] };
    expect(runs[0]!.steps.map(step => step.design_pool?.result?.pool)).toEqual(["imagination", "review", "review", undefined]);
    const { design_pools } = (await call("getRunBrief", { run_id })).data as { design_pools: { basis: string; reported: boolean }[] };
    expect(design_pools.map(item => [item.basis, item.reported])).toEqual([["batch", true], ["planning", false]]);
  } finally { app.raw.close(); }
});
