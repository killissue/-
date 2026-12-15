import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { HumanTask } from "../shared/human-tasks";
import type { DerivedQueryScope } from "../shared/local-query-scopes";

const root = resolve(import.meta.dir, "..");

test("derived notifications follow real changes, not broad refreshes or running heartbeats", async () => {
  const libraryDir = testDir("derived-library");
  const guides = resolve(libraryDir, "guides/design-assets");
  mkdirSync(guides, { recursive: true });
  writeFileSync(resolve(guides, "catalog.json"), JSON.stringify({ resources: [{ id: "focus", title: "参考" }] }));
  const app = await createApplication(root, testDir("derived-db"), false, { libraryDir });
  try {
    app.backup();
    const events: { derived: string[]; id: string }[] = [];
    app.listeners.add((_keys, derived, id) => events.push({ derived, id }));
    const change = async (name: string, args: unknown, scopes: DerivedQueryScope[]) => {
      const count = events.length;
      const result = await app.call(name, args);
      expect(result.invalidated).toBe(true);
      if (!("derived_invalidation_keys" in result)) throw new Error(`${name} 未返回刷新事件`);
      expect(result.derived_invalidation_keys).toEqual(scopes);
      expect(events.length).toBe(count + 1);
      expect(events.at(-1)).toEqual({ derived: scopes, id: result.invalidation_event_id });
      return result.data;
    };
    await change("updatePreferences", { patch: { theme: "dark" } }, []);
    const project = await change("createProject", { name: "刷新验收", goal: "", script: "" }, []) as { id: number };
    const cap = await change("upsertCapability", {
      slug: "helper", name: "测试工具", kind: "skill", status: "registered-manual", version: "v1", description: "",
      repo_url: "", license: "", attribution: "", interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], notes: "",
    }, ["capability-usage"]) as { id: number };
    await change("setLibraryFavorite", { kind: "capability", id: cap.id, favorite: true }, []);
    const run = await change("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id }, ["human-tasks"]) as { id: number };
    const target = { run_id: run.id, key: "edit" };
    await change("planRunSteps", { run_id: run.id, steps: [{ key: "edit", title: "改镜头" }] }, ["human-tasks"]);
    await change("claimRun", { id: run.id, claimed_by: "test" }, ["human-tasks"]);
    await change("startRun", { id: run.id }, ["human-tasks"]);
    await change("updateRunStep", { ...target, status: "running", note: "开始" }, []);
    await change("recordRunStepCapability", { ...target, slug: "helper", change: { kind: "choose", selected: true } }, []);
    await change("updateRunStep", { ...target, status: "running", note: "使用", usage: [{ slug: "helper",kind:"skill" }] }, ["capability-usage"]);
    await change("updateRunStep", { ...target, status: "running", note: "仍在运行", usage: [{ slug: "helper",kind:"skill" }] }, []);
    const at = "2026-11-19T00:00:00.000Z";
    const identity = { schema_version: 1, run_id: run.id, attempt_id: "tool1", at };
    await change("recordLciEvents", { events: [{ ...identity, kind:"tool_started", tool:"helper", version:"v1",
      task_type:"render", environment:"cpu", timing:"adapter", source:"live" }] }, []);
    expect((await app.call("getCapabilityUsage")).data).toEqual({ rows: [{ slug: "helper", finished: 0, successful: 0, failed: 0, goals: 1 }] });
    await change("recordLciEvents", { events: [{ ...identity, kind:"tool_finished", duration_ms:100, result:"success", artifacts:[] }] }, ["capability-usage"]);
    expect((await app.call("getCapabilityUsage")).data).toEqual({ rows: [{ slug: "helper", finished: 1, successful: 1, failed: 0, goals: 1 }] });

    const tasks = async () => (await app.call("listHumanTasks")).data as { tasks: HumanTask[] };
    await change("updateRunStep", { ...target, status: "waiting", note: "请确认" }, ["human-tasks"]);
    expect((await tasks()).tasks.map(task => [task.kind, task.detail])).toEqual([["step", "请确认"]]);
    await change("updateRunStep", { ...target, status: "running", note: "已确认" }, ["human-tasks"]);
    expect((await tasks()).tasks).toEqual([]);

    const draft = { project_id: project.id, run_id: run.id, kind: "change", text: "调色" };
    const undecorated = await change("createAnnotation", draft, []) as { id: number };
    const annotation = await change("createAnnotation", { ...draft, design_resource_ids: ["focus"] }, ["design-resource-usage"]) as { id: number };
    await change("addAnnotationComment", { annotation_id: annotation.id, body: "跟进", req_version: 1 }, []);
    const batch = await change("addRunBatch", { run_id: run.id, outputs: [{ label: "画面", ref: "deliverables/scene.mp4" }],
      responds_to: [annotation.id], response_versions: { [annotation.id]: 1 } }, ["human-tasks"]) as { batch_id: string };
    expect((await tasks()).tasks.map(x => x.kind).sort()).toEqual(["annotation", "batch"]);
    await change("updateAnnotationRequirement", { id: annotation.id, text:"提高高光", expected_req_version: 1 }, ["human-tasks", "design-resource-usage"]);
    expect((await app.call("getDesignResourceUsage")).data).toEqual({ counts: { focus: 2 } });
    expect((await tasks()).tasks.map(x => x.kind)).toEqual(["batch"]);
    const nextBatch = await change("addRunBatch", { run_id: run.id, outputs: [{ label: "画面2", ref: "deliverables/scene2.mp4" }],
      responds_to: [annotation.id, undecorated.id], response_versions: { [annotation.id]: 2, [undecorated.id]: 1 } }, ["human-tasks"]) as { batch_id: string };
    expect(nextBatch.batch_id).not.toBe(batch.batch_id);
    await change("setAnnotationStatus", { id: annotation.id, action:"resolve", expected_req_version:2 }, ["human-tasks"]);
    await change("setAnnotationStatus", { id: undecorated.id, action:"resolve", expected_req_version:1 }, ["human-tasks"]);
    await change("updateRunStep", { ...target, status:"completed", note:"完成" }, []);
    await change("acceptRunBatch", { run_id: run.id, batch_id: nextBatch.batch_id }, ["human-tasks"]);
    expect((await tasks()).tasks).toEqual([]);

    const probe = resolve(testDir("derived-change"), "fixture.css").slice(root.length + 1).replaceAll("\\", "/");
    const plan = await change("planChange", { run_id: run.id, target:"控件", change:{displacement:"调小"},
      allowed_files:[probe], verification:["构建"] }, ["human-tasks"]) as { id:number; updated_at:string };
    const result = await change("recordChangeResult", { id:plan.id, expected_updated_at:plan.updated_at,
      files_changed:[], preserve_results:[], verification_results:[{check:"构建",result:"skipped"}], summary:"等待确认" }, ["human-tasks"]) as {status:string; updated_at:string};
    expect(result.status).toBe("needs_approval");
    expect((await tasks()).tasks.map(task => task.id)).toEqual(["change:" + plan.id]);
    await change("revertChange", { id:plan.id, expected_updated_at:result.updated_at, note:"测试返工" }, ["human-tasks"]);
    expect((await tasks()).tasks).toEqual([]);
    expect(new Set(events.map(e => e.id)).size).toBe(events.length);
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("global pending projection keeps latest valid batch with legacy trailing garbage", async () => {
  const app = await createApplication(root, testDir("legacy-human"), false);
  try {
    const project = (await app.call("createProject", { name: "旧数据回归", goal: "", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id })).data as { id: number };
    const first = { id:"first", at:"2026-11-01T00:00:00.000Z", note:"第一批", outputs:[{label:"预览",ref:"deliverables/first.mp4"}] };
    const latest = { ...first, id:"latest", note:"第二批" };
    app.raw.query("UPDATE runs SET status='done', batches_json=? WHERE id=?").run(JSON.stringify([first, latest, null]), run.id);
    expect((await app.call("listHumanTasks")).data).toMatchObject({ tasks: [{ batch_id: "latest", detail:"第二批" }] });
    app.raw.query("UPDATE runs SET batches_json=? WHERE id=?").run(JSON.stringify([first, { ...latest, reviewed_at:latest.at }]), run.id);
    expect((await app.call("listHumanTasks")).data).toEqual({ tasks: [] });
    app.raw.query("UPDATE runs SET batches_json=? WHERE id=?").run("malformed json", run.id);
    expect((await app.call("listHumanTasks")).data).toEqual({ tasks: [] });
  } finally { app.reader.raw.close(); app.raw.close(); }
});
