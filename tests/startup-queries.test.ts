import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
const fixture = () => testDir("startup-queries");
const close = (app: Awaited<ReturnType<typeof createApplication>>) => {
  app.reader.raw.close();
  app.raw.close();
};

test("project summaries include projects without versions and preserve the highest historical version number", async () => {
  const app = await createApplication(root, fixture(), false);
  try {
    const { id } = (await app.call("createProject", { name: "已迁移项目", goal: "", script: "初稿" })).data as { id: number };
    app.raw.query("INSERT INTO project_versions(project_id,version_no,script,change_reason,created_at) VALUES(?,?,?,?,?)")
      .run(id, 8, "第八版", "旧备份", 100);
    app.raw.query("UPDATE projects SET updated_at = ? WHERE id = ?").run(100, id);
    const { lastInsertRowid: empty } = app.raw.query("INSERT INTO projects(name,created_at,updated_at) VALUES(?,?,?)")
      .run("无版本项目", 200, 200);
    const result = await app.call("listProjects", {});
    expect(result.data).toMatchObject({ projects: [
      { id: Number(empty), version_count: 0, latest_version_no: null },
      { id, version_count: 2, latest_version_no: 8 },
    ] });
  } finally { close(app); }
});

test("filtered run lists preserve annotation and stale request counts for each matching run", async () => {
  const app = await createApplication(root, fixture(), false);
  try {
    const create = async (name: string) => {
      const { id: project } = (await app.call("createProject", { name, goal: "", script: "初稿" })).data as { id: number };
      const { id: run } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project })).data as { id: number };
      return { project, run };
    };
    const first = await create("当前项目");
    const second = await create("其余项目");
    const add = app.raw.query("INSERT INTO annotations(project_id,run_id,text,origin,prompt,status,req_version,handled_req_version,created_at) VALUES(?,?,'测试',?,?,?,?,?,?)");
    add.run(first.project, first.run, "live", "", "open", 1, 0, 1);
    add.run(first.project, first.run, "preset", "\u3000", "open", 1, 0, 2);
    add.run(first.project, first.run, "preset", "重做", "open", 1, 0, 3);
    add.run(first.project, first.run, "live", "", "addressed", 2, 1, 4);
    add.run(second.project, second.run, "live", "", "open", 1, 0, 5);
    const firstRun = { id: first.run, project_name: "当前项目", open_annotation_count: 3, addressed_annotation_count: 1,
      annotation_count: 4, blocking_annotation_count: 3 };
    for (const filter of [{ project_id: first.project, status: "pending" }, { run_id: first.run }, { project_id: first.project, purpose: "production" }]) {
      expect((await app.call("listRuns", filter)).data).toMatchObject({ runs: [firstRun] });
    }
    expect((await app.call("listRuns", { project_id: first.project, status: "done" })).data).toEqual({ runs: [] });
    expect((await app.call("listRuns", {})).data).toMatchObject({ runs: [{ id: second.run, annotation_count: 1 }, firstRun] });
  } finally { close(app); }
});

test("startup initializes a pre-existing unmarked database once", async () => {
  const dir = fixture();
  const original = await createApplication(root, dir, false);
  let projectId: number;
  try {
    ({ id: projectId } = (await original.call("createProject", { name: "保留的旧项目", goal: "", script: "原文" })).data as { id: number });
    expect(existsSync(resolve(dir, "initialized.json"))).toBe(false);
  } finally { close(original); }

  const first = await createApplication(root, dir);
  const lookup = "SELECT id FROM capabilities WHERE slug = 'ffmpeg-editing'";
  try {
    expect((await first.call("listProjects", {})).data).toMatchObject({ projects: [{ id: projectId, name: "保留的旧项目" }] });
    expect(existsSync(resolve(dir, "initialized.json"))).toBe(true);
    const preset = first.raw.query(lookup).get() as { id: number };
    await first.call("deleteCapability", { id: preset.id });
    expect((await first.call("seedPresets", {})).data).toEqual({ seeded: false });
  } finally { close(first); }

  const restarted = await createApplication(root, dir);
  try { expect(restarted.raw.query(lookup).get()).toBeNull(); }
  finally { close(restarted); }
});
