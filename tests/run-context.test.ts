import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { groupStatus, runStepsSchema, type RunStep, type StepStatus } from "../shared/execution";
import { buildRunContext } from "../scripts/run-context.mjs";

const root = resolve(import.meta.dir, "..");

test("listRuns selects one run without losing context and combines existing filters", async () => {
  const app = await createApplication(root, testDir("run-context-tests"), false);
  try {
    const project = (await app.call("createProject", { name: "接手上下文", goal: "按执行单读取进度", script: "独立测试" })).data as { id: number };
    const otherProject = (await app.call("createProject", { name: "其他项目", goal: "验证项目筛选", script: "独立测试" })).data as { id: number };
    const target = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id, title: "需要接手的执行单" })).data as { id: number };
    const sibling = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id, title: "同项目其他执行单" })).data as { id: number };
    const other = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: otherProject.id, title: "其他项目执行单" })).data as { id: number };
    await app.call("planRunSteps", { run_id: target.id, steps: [{ key: "inspect", title: "检查产物", tool: "Codex" }] });
    await app.call("claimRun", { id: target.id, claimed_by: "Codex" });
    await app.call("startRun", { id: target.id });
    await app.call("updateRunStep", { run_id: target.id, key: "inspect", status: "waiting", note: "等待用户审片", evidence: "deliverables/context-preview.mp4" });

    const list = async (args: Record<string, unknown>) => ((await app.call("listRuns", args)).data as { runs: { id: number; steps: RunStep[]; task_pack_json: string }[] }).runs;
    const selected = await list({ run_id: target.id });
    expect(selected.map(run => run.id)).toEqual([target.id]);
    expect(selected[0]!.steps[0]).toMatchObject({ key: "inspect", status: "waiting", note: "等待用户审片", evidence: "deliverables/context-preview.mp4" });
    expect(selected[0]!.steps[0]!.updates).toHaveLength(1);
    expect(JSON.parse(selected[0]!.task_pack_json).project.id).toBe(project.id);

    expect((await list({})).map(run => run.id)).toEqual([other.id, sibling.id, target.id]);
    expect((await list({ project_id: project.id })).map(run => run.id)).toEqual([sibling.id, target.id]);
    expect((await list({ status: "running" })).map(run => run.id)).toEqual([target.id]);
    expect((await list({ run_id: target.id, project_id: project.id, status: "running" })).map(run => run.id)).toEqual([target.id]);
    expect(await list({ run_id: target.id, project_id: otherProject.id })).toEqual([]);
    expect(await list({ run_id: target.id, status: "pending" })).toEqual([]);
    expect(await list({ run_id: other.id + 1000 })).toEqual([]);
    for (const run_id of [0, -1, 1.5, "1", null]) {
      await expect(list({ run_id })).rejects.toThrow();
    }
  } finally {
    app.raw.close();
  }
});

function contextRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 4, project_id: 2, project_name: "当前项目名", title: "执行单快照", status: "running", claimed_by: "Codex",
    updated_at: "2026-11-16T12:00:00.000Z", summary: "", failure_reason: "", steps: [], batches: [], outputs: [],
    checks: ["视频可播放", "批注已处理"], check_results: [{ check: "视频可播放", result: "fail", note: "需要重渲" }],
    task_pack_json: JSON.stringify({ generated_at: "2026-11-15T12:00:00.000Z", title: "冻结项目名", project: { goal: "冻结目标", script: "冻结文案" },
      fps: 30, formats: ["16:9"], index: { checks_by_capability: [{ capability: "video", name: "视频", count: 2 }] },
      scenes: [{ id: "intro", title: "开场", dur: 120, why: "介绍目标", layers: [{ id: "hidden" }] }] }),
    drift: "same", design_system_name: "设计系统", ...overrides,
  };
}

test("handoff derives nested group status and counts only leaf goals while bounding stored operations", () => {
  for (const status of ["pending", "running", "waiting", "failed", "completed"] as StepStatus[]) {
    const history = (start: number) => Array.from({ length: 6 }, (_, i) => ({ at: `2026-11-16T12:00:${String(start + i).padStart(2, "0")}.000Z`, status, tool: "Codex", note: `操作 ${start + i}`, evidence: "" }));
    const steps = runStepsSchema.parse([
      { key: "root", title: "总目标" },
      { key: "nested", parent_key: "root", title: "嵌套分组" },
      { key: "done", parent_key: "root", title: "已有结果", status: "completed", note: "文件已检查", completed_at: "2026-11-16T12:00:10.000Z", updates: history(0) },
      { key: "next", parent_key: "nested", title: "当前目标", status, note: "最后回报", completed_at: status === "completed" ? "2026-11-16T12:00:11.000Z" : null, updates: history(6) },
    ]);
    const run = contextRun({ steps });
    const before = JSON.stringify(run);
    const context = buildRunContext(run, [], "http://127.0.0.1:18735");
    expect(context.goals.filter((goal: { kind: string }) => goal.kind === "group").map((goal: { status: string }) => goal.status))
      .toEqual(steps.slice(0, 2).map(step => groupStatus(step, steps)));
    expect(context.progress.total).toBe(2);
    expect(context.progress.completed).toBe(status === "completed" ? 2 : 1);
    expect(context.recent_operations.map((operation: { note: string }) => operation.note)).toEqual(Array.from({ length: 8 }, (_, i) => `操作 ${i + 4}`));
    expect(context.omitted_operations).toBe(4);
    expect(JSON.stringify(run)).toBe(before);
  }
});

test("handoff retains stale-version handling and reports omitted discussions and resolved history", () => {
  const comments = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, body: `讨论 ${i + 1}`, req_version: i < 2 ? 1 : 2 }));
  const resolved = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, status: "resolved", text: `批注 ${i + 1}`, req_version: 1, handled_req_version: 1,
    resolved_at: `2026-11-16T12:00:0${6 - i}.000Z`, comments: [] }));
  const annotations = [...resolved,
    { id: 7, status: "resolved", req_version: 2, handled_req_version: 1, comments },
    { id: 8, status: "addressed", req_version: 3, handled_req_version: 2, comments: [] },
    { id: 9, status: "open", req_version: 1, handled_req_version: 0, comments: [] },
  ];
  const before = JSON.stringify(annotations);
  const context = buildRunContext(contextRun(), annotations, "http://127.0.0.1:18735");
  expect(context.review.pending.map((item: { id: number }) => item.id)).toEqual([7, 8, 9]);
  expect(context.review.pending.map((item: { stale_handling: boolean }) => item.stale_handling)).toEqual([true, true, false]);
  expect(context.review.pending[0]).toMatchObject({ req_version: 2, handled_req_version: 1, comment_count: 5, omitted_comments: 2, comments: comments.slice(2) });
  expect(context.review.resolved_count).toBe(6);
  expect(context.review.recently_resolved.map((item: { id: number }) => item.id)).toEqual([5, 4, 3, 2, 1]);
  expect(context.review.omitted_resolved).toBe(1);
  expect(JSON.stringify(annotations)).toBe(before);
});

test("handoff labels frozen plan scope and incomplete checks without presenting them as current truth", () => {
  const context = buildRunContext(contextRun(), [], "http://127.0.0.1:18735");
  expect(context.frozen_plan).toMatchObject({ goal: "冻结目标", script: "冻结文案", drift: "same", generated_at: "2026-11-15T12:00:00.000Z" });
  expect(context.frozen_plan!.drift_scope).toContain("same 不表示");
  expect(context.frozen_plan!.scenes[0]).not.toHaveProperty("layers");
  expect(context.checks).toMatchObject({ total: 2, without_result_count: 1, results: [{ result: "fail" }], by_capability: [{ capability: "video", name: "视频", count: 2 }] });
  expect(context.checks).not.toHaveProperty("required");
  expect(context.progress_url).toBe("http://127.0.0.1:18735/?module=overview&run=4");
  expect(context.read_more.current_scenes).toEqual({ action: "listScenes", args: { project_id: 2 } });
  for (const task_pack_json of ["not json", "null", "[]", '"text"']) {
    expect(buildRunContext(contextRun({ task_pack_json }), [], "http://127.0.0.1:18735").frozen_plan).toBeNull();
  }
  expect(buildRunContext(contextRun({ task_pack_json: '{"scenes":{}}' }), [], "http://127.0.0.1:18735").frozen_plan!.scenes).toEqual([]);
});

test("handoff separates terminal historical steps from current work and counts rolled over operations", () => {
  for (const status of ["done", "failed"]) {
    const run = contextRun({ status, steps: [{ key: "old", parent_key: null, title: "历史目标", tool: "fixture", status: "running", omitted_updates: 12, note: "最后回报", updates: [{ at: "2026-11-16T12:00:00.000Z", status: "running", tool: "fixture", note: "历史操作", evidence: "" }] }], batches: [{ id: "legacy", responds_to: [5, 6], response_versions: { 6: 1 } }] });
    const context = buildRunContext(run, [], "http://127.0.0.1:18735");
    expect(context.run.read_only).toBe(true);
    expect(context.progress).toMatchObject({ state: status, current: [], pending: [], waiting: [], failed: [] });
    expect(context.goals[0]).toMatchObject({ status: "running", operation_count: 13 });
    expect(context.omitted_updates).toBe(12);
    expect(context.omitted_operations).toBe(12);
    expect(context.latest_batch).toMatchObject({ response_versions: { 6: 1 }, unknown_response_version_ids: [5] });
  }
});

test("handoff points to live all-state lesson retrieval without embedding or executing the resource library", () => {
  const steps = [{ key: "choose", parent_key: null, title: "选择渲染工具", tool: "Codex", status: "running", updates: [] }];
  const current = buildRunContext(contextRun({ steps }), [], "http://127.0.0.1:18735");
  expect(current.read_more.lessons).toEqual({ action: "searchLessons", args: { query: "选择渲染工具", limit: 8 } });
  expect(current.read_more.lessons.args).not.toHaveProperty("status");
  expect(current).not.toHaveProperty("lessons");
  const terminal = buildRunContext(contextRun({ status: "failed", steps }), [], "http://127.0.0.1:18735");
  expect(terminal.read_more.lessons.args.query).toBe("执行单快照");
  expect(buildRunContext(contextRun({ title: "长".repeat(600) }), [], "http://127.0.0.1:18735").read_more.lessons.args.query).toHaveLength(500);
});

test("recent-run views bound history reads without hiding old actions and direct links", async () => {
  const app = await createApplication(root, testDir("run-bounded-tests"), false);
  try {
    const createProject = async (name: string) => (await app.call("createProject", { name, goal: "", script: "" })).data as { id: number };
    const p = await createProject("近期执行单");
    const q = await createProject("跨项目待办");
    const fixturePack = JSON.stringify({ project: { script: "模拟文稿 ".repeat(10_000) } });
    const mk = (pid: number, statuses: string[]) => statuses.map((status, i) => {
      const row = app.raw.query("insert into runs(project_id,title,task_pack_json,status,created_at,updated_at) values(?,?,?,?,?,?) returning id")
        .get(pid, "Run " + i, i === 7 && pid === p.id ? "{malformed" : fixturePack, status, 1, 1) as { id: number };
      return row.id;
    });
    const a = mk(p.id, Array(12).fill("done"));
    const b = mk(q.id, ["done", "running", "done", "done", "done", "done", "done", "done"]);
    app.raw.query("update runs set task_pack_json=? where id=?").run('{"purpose":"sketch"}', a.at(-1)!);
    await app.call("planRunSteps", { run_id: b[1], steps: [{ key: "check", title: "保留运行进度", tool: "Codex" }] });
    app.raw.query("insert into annotations(project_id,run_id,text,status,created_at) values(?,?,?,?,?)").run(q.id, b[0]!, "待确认批注", "addressed", 1);
    type ListedRun = { id: number; task_pack_json: string; steps: RunStep[]; addressed_annotation_count: number; workflow: { phase: string } };
    const list = async (args: Record<string, unknown>) => ((await app.call("listRuns", args)).data as { runs: ListedRun[] }).runs;
    const ids = (runs: ListedRun[]) => runs.map(row => row.id);
    expect(ids(await list({ project_id: p.id, view: "recent" }))).toEqual(a.slice(-5).reverse());
    expect(ids(await list({ project_id: p.id, view: "recent", status: "done", purpose: "production" }))).toEqual(a.slice(-6,-1).reverse());
    const global = await list({ project_id: p.id, view: "dashboard" });
    expect(ids(global)).toEqual([b.at(-1)!, b[1]!, b[0]!, ...a.slice(-5).reverse()]);
    expect(global.every(r => r.task_pack_json === "")).toBe(true);
    expect(global.find(r => r.id === b[0])?.addressed_annotation_count).toBe(1);
    expect(global.find(r => r.id === b[1])?.steps).toEqual([]);
    expect(ids(await list({ project_id: p.id }))).toEqual([...a].reverse());
    expect((await list({ run_id: a[0] }))[0]?.task_pack_json).toBe(fixturePack);
  } finally { app.raw.close(); }
});
