import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";

const root = resolve(import.meta.dir, "..");

test("require_batch_review false excludes review and acceptance lessons", async () => {
  const app = await createApplication(root, testDir("push-review-filter"), false);
  try {
    const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
    const review = await call("upsertLesson", {
      rule: "结单前必须完成批次验收", why: "验收闭环", check_text: "检查批次",
      triggers: ["验收", "光色"], status: "verified",
    });
    const general = await call("upsertLesson", {
      rule: "光色分离", why: "主体对比", check_text: "检查",
      triggers: ["光色"], status: "verified",
    });
    const project = await call("createProject", { name: "光色", goal: "光色分离短片", script: "光色" });
    await call("upsertScene", { project_id: project.id, slug: "light", title: "光色", intent: "光色", dur_frames: 30 });
    const closed = await call("createRun", { project_id: project.id, require_batch_review: false });
    expect(closed.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + review.id)).toBe(false);
    expect(closed.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + general.id)).toBe(true);
    const reviewed = await call("createRun", { project_id: project.id, require_batch_review: true });
    expect(reviewed.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + review.id)).toBe(true);
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("shadow-puppet projects exclude paper-cut resources", async () => {
  const app = await createApplication(root, testDir("push-shadow-paper"), false);
  try {
    const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
    const project = await call("createProject", { name: "皮影戏", goal: "皮影角色在幕布后转身", script: "皮影", keyword_hints: false });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试媒介互斥推荐" });
    const refs = (run.resource_push as { ref: string; title: string }[]).map(item => item.ref + " " + item.title).join("\n");
    expect(refs).not.toMatch(/纸片|剪纸|纸艺|code-animation-e2|code-animation-k20|code-animation-l56/);
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("resource push is incremental and is omitted on heartbeats and completions", async () => {
  const app = await createApplication(root, testDir("push-incremental"), false);
  try {
    const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
    await call("upsertCapability", {
      slug: "bell-test", name: "钟琴音效", description: "", version: "", repo_url: "", license: "", attribution: "",
      kind: "skill", interfaces: [], inputs: "", outputs: "", checks: [], triggers: ["钟琴"], status: "registered-manual", notes: "",
    });
    const project = await call("createProject", { name: "圣诞纸盒", goal: "钟琴", script: "" });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    await call("planRunSteps", { run_id: run.id, steps: [{ key: "sound", title: "钟琴音效" }, { key: "qc", title: "质检" }] });
    const claim = await call("claimRun", { id: run.id, claimed_by: "test" });
    expect(claim.resource_push.some((item: { ref: string }) => item.ref === "skill:bell-test")).toBe(true);
    const start = await call("updateRunStep", { run_id: run.id, key: "sound", status: "running", note: "开始" });
    expect(start.resource_push ?? []).toEqual([]);
    const heartbeat = await call("updateRunStep", { run_id: run.id, key: "sound", status: "running", note: "仍在制作" });
    expect(heartbeat.resource_push).toBeUndefined();
    const done = await call("updateRunStep", { run_id: run.id, key: "sound", status: "completed", note: "完成", usage: [{ slug: "bell-test", kind: "skill" }] });
    expect(done.resource_push).toBeUndefined();
    const listed = await call("listRuns", { run_id: run.id });
    const sound = listed.runs[0].steps.find((step: { key: string }) => step.key === "sound");
    expect(sound.resource_push[0].state).toBe("used");
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("claimed runs auto-promote to running and can complete", async () => {
  const app = await createApplication(root, testDir("run-auto-promote"), false);
  try {
    const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
    const project = await call("createProject", { name: "自动开工", goal: "测试自动推进", script: "" });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试状态机" });
    await call("planRunSteps", { run_id: run.id, steps: [{ key: "work", title: "制作" }] });
    await call("claimRun", { id: run.id, claimed_by: "test" });
    const started = await call("updateRunStep", { run_id: run.id, key: "work", status: "running", note: "直接开工" });
    expect(started.status_transition).toBe("claimed -> running");
    expect((await call("listRuns", { run_id: run.id })).runs[0].status).toBe("running");
    await call("updateRunStep", { run_id: run.id, key: "work", status: "completed", note: "做完" });
    const done = await call("completeRun", {
      id: run.id,
      summary: "自动开工后结单",
      outputs: [{ label: "说明", ref: "notes.txt" }],
      check_results: [],
    });
    expect(done.ok).toBe(true);
    expect((await call("listRuns", { run_id: run.id })).runs[0].status).toBe("done");
  } finally { app.reader.raw.close(); app.raw.close(); }
});
