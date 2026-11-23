import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { RunStep } from "../shared/execution";

const root = resolve(import.meta.dir, "..");
const directory = (name: string) => mkdtempSync(resolve(root, `work/${name}-`));
type App = Awaited<ReturnType<typeof createApplication>>;
type Batch = { id: string; responds_to: number[]; response_versions: Record<string, number> };
const runs = async (app: App, run_id: number) => ((await app.call("listRuns", { run_id })).data as { runs: { batches: Batch[]; steps: RunStep[] }[] }).runs[0]!;
async function activeRun(app: App) {
  const project = (await app.call("createProject", { name: "isolated workflow", goal: "", script: "" })).data as { id: number };
  const run = (await app.call("createRun", { project_id: project.id })).data as { id: number };
  await app.call("claimRun", { id: run.id, claimed_by: "test" });
  await app.call("startRun", { id: run.id });
  return { project, run };
}

test("response requirement versions remain attached to each batch across revisions, restart and backup restore", async () => {
  const sourceDirectory = directory("batch-versions");
  let app = await createApplication(root, sourceDirectory, false);
  const restored = await createApplication(root, directory("batch-versions-restored"), false);
  try {
    const { project, run } = await activeRun(app);
    const annotation = (await app.call("createAnnotation", { project_id: project.id, run_id: run.id, text: "version one", kind: "change" })).data as { id: number };
    const respond = (version: number) => app.call("addRunBatch", { run_id: run.id, outputs: [{ label: `v${version}`, ref: `deliverables/v${version}.mp4` }], responds_to: [annotation.id], response_versions: { [annotation.id]: version, 9999: 7 } });
    await respond(1);
    await app.call("updateAnnotationRequirement", { id: annotation.id, expected_req_version: 1, text: "version two" });
    await respond(2);
    expect((await runs(app, run.id)).batches.map(batch => batch.response_versions)).toEqual([{ [annotation.id]: 1 }, { [annotation.id]: 2 }]);
    app.raw.close();
    app = await createApplication(root, sourceDirectory, false);
    expect((await runs(app, run.id)).batches.map(batch => batch.response_versions)).toEqual([{ [annotation.id]: 1 }, { [annotation.id]: 2 }]);
    const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    const backup = JSON.parse(exported.json);
    expect(backup.runs[0].batches.map((batch: { response_versions: Record<string, number> }) => batch.response_versions)).toEqual([{ [annotation.id]: 1 }, { [annotation.id]: 2 }]);
    await restored.call("importAll", { json: exported.json });
    expect((await runs(restored, run.id)).batches).toEqual((await runs(app, run.id)).batches);
    delete backup.runs[0].batches[0].response_versions;
    backup.runs[0].batches[1].responseVersions = backup.runs[0].batches[1].response_versions;
    delete backup.runs[0].batches[1].response_versions;
    await restored.call("importAll", { json: JSON.stringify(backup) });
    expect((await runs(restored, run.id)).batches.map(batch => batch.response_versions)).toEqual([{}, { [annotation.id]: 2 }]);
  } finally { app.raw.close(); restored.raw.close(); }
});

test("terminal runs allow outstanding human confirmation but reject reopening an unserviceable change", async () => {
  const app = await createApplication(root, directory("terminal-review"), false);
  try {
    for (const terminal of ["done", "failed"]) {
      const { project, run } = await activeRun(app);
      const annotation = (await app.call("createAnnotation", { project_id: project.id, run_id: run.id, text: "confirm delivery", kind: "change" })).data as { id: number };
      await app.call("addRunBatch", { run_id: run.id, outputs: [{ label: "delivery", ref: "deliverables/test.mp4" }], responds_to: [annotation.id], response_versions: { [annotation.id]: 1 } });
      if (terminal === "done") await app.call("completeRun", { id: run.id, summary: "fixture complete", outputs: [{ label: "delivery", ref: "deliverables/test.mp4" }], check_results: [] });
      else await app.call("failRun", { id: run.id, failure_reason: "fixture stopped" });
      await app.call("setAnnotationStatus", { id: annotation.id, action: "resolve", expected_req_version: 1 });
      await expect(app.call("setAnnotationStatus", { id: annotation.id, action: "reopen", expected_req_version: 1 })).rejects.toThrow("创建新执行单");
      const current = (await app.call("listAnnotations", { run_id: run.id })).data as { annotations: { status: string }[] };
      expect(current.annotations[0]!.status).toBe("resolved");
    }
  } finally { app.raw.close(); }
});

test("long goal histories roll over without blocking completion and report omitted updates after restore", async () => {
  const app = await createApplication(root, directory("bounded-goal-history"), false);
  const restored = await createApplication(root, directory("bounded-goal-history-restored"), false);
  try {
    const { run } = await activeRun(app);
    await app.call("planRunSteps", { run_id: run.id, steps: [{ key: "long", title: "long operation", tool: "fixture" }] });
    const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    const backup = JSON.parse(exported.json);
    backup.runs[0].steps[0].status = "running";
    backup.runs[0].steps[0].updates = Array.from({ length: 500 }, (_, index) => ({ at: "2026-11-16T12:00:00.000Z", status: "running", tool: "fixture", note: `operation ${index}`, evidence: "" }));
    delete backup.runs[0].steps[0].omitted_updates;
    await app.call("importAll", { json: JSON.stringify(backup) });
    expect((await runs(app, run.id)).steps[0]!.omitted_updates).toBe(0);
    await app.call("updateRunStep", { run_id: run.id, key: "long", status: "running", note: "operation 500" });
    await app.call("updateRunStep", { run_id: run.id, key: "long", status: "completed", note: "actual completion", evidence: "deliverables/complete.mp4" });
    const step = (await runs(app, run.id)).steps[0]!;
    expect(step.status).toBe("completed");
    expect(step.evidence).toBe("deliverables/complete.mp4");
    expect(step.updates).toHaveLength(500);
    expect(step.omitted_updates).toBe(2);
    expect(step.updates[0]!.note).toBe("operation 2");
    expect(step.updates.at(-1)).toMatchObject({ status: "completed", note: "actual completion" });
    await app.call("updateRunStep", { run_id: run.id, key: "long", status: "completed", note: "actual completion", evidence: "deliverables/complete.mp4" });
    expect((await runs(app, run.id)).steps[0]!.omitted_updates).toBe(2);
    const secondExport = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    await restored.call("importAll", { json: secondExport.json });
    expect((await runs(restored, run.id)).steps[0]).toEqual((await runs(app, run.id)).steps[0]);
  } finally { app.raw.close(); restored.raw.close(); }
});

test("backup round-trip preserves actual API update times independently of original creation times", async () => {
  const app = await createApplication(root, directory("backup-update-times"), false);
  const restored = await createApplication(root, directory("backup-update-times-restored"), false);
  try {
    const { project, run } = await activeRun(app);
    const recipe = { format: "67js.scene", schemaVersion: 1, geometries: [], materials: [], nodes: [] };
    const savedRecipe = (await app.call("upsertRecipe3d", { project_id: project.id, title: "original", recipe })).data as { id: number };
    await app.call("upsertLesson", { rule: "fixture rule", why: "original", check_text: "check fixture", status: "candidate" });
    const exportData = async (target: App) => JSON.parse(((await target.call("exportAll", { include_logs: false })).data as { json: string }).json);
    const old = await exportData(app);
    const originalTime = "2001-01-01T00:00:00.000Z";
    const tables = ["projects", "runs", "recipes3d", "lessons"] as const;
    for (const table of tables) for (const row of old[table]) { row.created_at = originalTime; row.updated_at = originalTime; }
    await app.call("importAll", { json: JSON.stringify(old) });
    const lesson = ((await app.call("listLessons", {})).data as { lessons: { id: number }[] }).lessons[0]!;
    await app.call("updateProject", { id: project.id, name: "updated fixture", goal: "updated" });
    await app.call("planRunSteps", { run_id: run.id, steps: [{ key: "review", title: "fixture review" }] });
    await app.call("updateRunStep", { run_id: run.id, key: "review", status: "waiting", note: "updated fixture state" });
    await app.call("upsertRecipe3d", { id: savedRecipe.id, project_id: project.id, title: "updated", recipe });
    await app.call("upsertLesson", { id: lesson.id, rule: "fixture rule", why: "updated", check_text: "check fixture", status: "candidate" });
    const current = await exportData(app);
    for (const table of tables) {
      const row = current[table][0];
      const stored = app.raw.query(`SELECT updated_at FROM ${table} LIMIT 1`).get() as { updated_at: number };
      expect(row.created_at).toBe(originalTime);
      expect(row.updated_at).toBe(new Date(stored.updated_at).toISOString());
      expect(row.updated_at > originalTime).toBe(true);
    }
    await restored.call("importAll", { json: JSON.stringify(current) });
    const imported = await exportData(restored);
    for (const table of tables) {
      expect(imported[table][0].created_at).toBe(originalTime);
      expect(imported[table][0].updated_at).toBe(current[table][0].updated_at);
    }
    for (const table of tables) delete current[table][0].updated_at;
    await restored.call("importAll", { json: JSON.stringify(current) });
    const legacy = await exportData(restored);
    for (const table of tables) expect(legacy[table][0].updated_at).toBe(originalTime);
  } finally { app.raw.close(); restored.raw.close(); }
});
