import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import type { TaskPackObject } from "../server/src/actions/lib/task-pack";
import type { RunStep } from "../shared/execution";
import type { workflowCapabilityActions } from "../server/src/actions/workflow-capabilities";
import type { z } from "zod";

const root = resolve(import.meta.dir, "..");
test("场景评价仅由下一张画面单领取，预览、配音、旧快照和存档互不影响", async () => {
  const app = await createApplication(root, testDir("review-feedback"), false);
  const restored = await createApplication(root, testDir("feedback-import"), false);
  try {
    const { id: project_id } = (await app.call("createProject", { name: "亮度实验", goal: "", script: "第一束光" })).data as { id: number };
    const blank = { project_id, dur_frames: 60, style: "", camera: "", motion: "", material: "", sound: "",
      keep: "", avoid: "", layers: [], marks: [], cues: [], intent: "光线" };
    await app.call("upsertScene", { ...blank, slug: "shot1", title: "第一束光" });
    await app.call("upsertScene", { ...blank, slug: "shot2", title: "第二束光" });
    const create = async (args = {}) => ((await app.call("createRun", { project_id, ...args })).data as { id: number }).id;
    const preview = async () => JSON.parse(((await app.call("buildTaskPack", { project_id })).data as { json: string }).json) as TaskPackObject;
    const frozen = async (run_id: number) => ((await app.call("listRuns", { run_id })).data as {runs: {task_pack_json: string}[]}).runs[0]!.task_pack_json;
    const old = await create(), snapshot = await frozen(old);
    const note = { project_id, scene_label: "第一束光", moment: "shot1.start", change_needed: "降低光核的亮度17%" };
    await app.call("createReview", note);
    expect((await preview()).review_feedback).toBeUndefined();
    await expect(app.call("createReview", { ...note, score_visual: 4 })).rejects.toThrow("三项");
    await expect(app.call("createReview", { ...note, apply_next: true, moment: "shot2.mid" })).rejects.toThrow("时刻");
    await app.call("createReview", { ...note, apply_next: true, problem: "白光压住笔画", keep: "保留暗蓝背景" });
    const pending = (await preview()).review_feedback;
    expect(pending).toHaveLength(1);
    expect(pending?.[0]).toMatchObject({ scene_id: "shot1", change_needed: note.change_needed, keep: "保留暗蓝背景", problem: "白光压住笔画" });
    const backup = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    await restored.call("importAll", backup);
    expect(JSON.parse(((await restored.call("buildTaskPack", { project_id })).data as { json: string }).json).review_feedback).toHaveLength(1);
    const { versions } = (await app.call("getProject", { id: project_id })).data as { versions: {id: number}[] };
    const voice = await create({ voice_version_id: versions[0]!.id });
    expect(JSON.parse(await frozen(voice)).review_feedback).toBeUndefined();
    expect((await preview()).review_feedback).toEqual(pending);
    const run_id = await create();
    expect(JSON.parse(await frozen(run_id)).review_feedback).toEqual(pending);
    expect((await app.call("listAnnotations", { run_id })).data).toMatchObject({
      annotations: [{ address: note.moment, text: note.change_needed, blocking: true, prompt: expect.stringContaining("保留暗蓝背景") }],
    });
    const scenePlan = async (scene_id: string) => ((await app.call("getRunBrief", { run_id, scene_id })).data as
      { scene: { plan: { review_feedback?: unknown } } }).scene.plan;
    expect((await scenePlan("shot1")).review_feedback).toEqual(pending);
    expect((await scenePlan("shot2")).review_feedback).toBeUndefined();
    const focus = async (scene_id: string) => ((await app.call("getRunFocus", { run_id, scene_id })).data as
      { scene_plan: { plan: { review_feedback?: unknown } } }).scene_plan.plan;
    expect((await focus("shot1")).review_feedback).toEqual(pending);
    expect((await focus("shot2")).review_feedback).toBeUndefined();
    expect(await frozen(old)).toBe(snapshot);
    expect((await app.call("listAnnotations", { run_id: old })).data).toEqual({ annotations: [] });
    expect(JSON.parse(await frozen(await create())).review_feedback).toBeUndefined();
  } finally { app.raw.close(); restored.raw.close(); }
});

test("只在同等匹配下参考执行记录，不把选用、失败或显式空清单当实用", async () => {
  const app = await createApplication(root, testDir("feedback-tools"), false);
  try {
    const { id: project_id } = (await app.call("createProject", { name: "能力实验", goal: "", script: "" })).data as { id: number };
    for (const slug of ["alpha", "ffmpeg-editing", "priority"]) await app.call("upsertCapability", {
      slug, name: slug, version: "v1", kind: "cli", status: "registered-manual", triggers: slug === "priority" ? ["剪辑","镜头"] : ["剪辑"],
      description: "", repo_url: "", license: "", attribution: "", inputs: "", outputs: "", interfaces: [], checks: [], notes: "",
    });
    const { id: run_id } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id })).data as { id: number };
    const target = { run_id, key: "edit" };
    await app.call("planRunSteps", { run_id, steps: ["edit","manual"].map(key => ({key,title:"剪辑镜头"})) });
    await app.call("claimRun", { id: run_id, claimed_by: "test" });
    await app.call("startRun", { id: run_id });
    const read = async () => ((await app.call("getRunStepCapabilities", target)).data as
      z.output<typeof workflowCapabilityActions.getRunStepCapabilities.response>).options.filter(c => ["alpha","priority","ffmpeg-editing"].includes(c.slug));
    const record = (attempt_id: string, version: string) => {
      const base = { schema_version: 1, run_id, attempt_id, at: "2026-11-19T00:00:00.000Z" };
      return app.call("recordLciEvents", { events: [
        { ...base, kind: "tool_started", tool: "ffmpeg", version, task_type: "edit", environment: "cpu", timing: "adapter", source: "live" },
        { ...base, kind: "tool_finished", duration_ms: 20, result: "success", artifacts: [] },
      ] });
    };
    await record("old","v0");
    await record("one","v1");
    await record("two","v1");
    expect((await read()).map(o => o.slug)).toEqual(["priority","alpha","ffmpeg-editing"]);
    await record("three","v1");
    const options = await read();
    expect(options.map(o => o.slug)).toEqual(["priority","ffmpeg-editing","alpha"]);
    expect(options[1]?.recent).toEqual({ successful: 3, finished: 3 });
    const update = (status: string, extra = {}) => app.call("updateRunStep", { ...target, status, note:"回执", tool:"ffmpeg", executed_tool:"ffmpeg", ...extra });
    await update("running");
    await update("failed");
    expect((await read())[1]?.used).toBe(false);
    await update("running");
    await update("completed");
    await update("completed");
    await update("completed", { key:"manual", usage:[] });
    const steps = ((await app.call("listRuns", { run_id })).data as {runs: {steps: RunStep[]}[]}).runs[0]!.steps;
    expect(steps[0]?.usage).toHaveLength(1);
    expect(steps[0]?.usage?.[0]).toMatchObject({ slug: "ffmpeg-editing", version: "v1" });
    expect(steps[1]?.usage ?? []).toHaveLength(0);
  } finally { app.raw.close(); }
});
