import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
const root = resolve(import.meta.dir, "..");

test("preferences patch only selected fields, survive restart and export/import, and reset without deleting projects", async () => {
  const directory = testDir("preferences-tests");
  let app = await createApplication(root, directory);
  await app.call("createProject",{name:"偏好持久化测试",goal:"核对设置不删除项目",script:"",keyword_hints:false});
  const seededProjects = app.raw.query("SELECT count(*) AS n FROM projects").get();
  expect(seededProjects).toEqual({ n: 1 });
  await app.call("updatePreferences", {
    patch: { theme: "dark", review_rate: 0.5, review_muted: false },
  });
  await app.call("updatePreferences", { patch: { density: "compact" } });
  await app.call("updatePreferences", { patch: { studio_library: "hide", studio_filmstrip: false } });
  await app.call("updatePreferences", { patch: { theme: "dark" } });
  const settings = (await app.call("getPreferences", {})).data as {
    preferences: {
      theme: string;
      review_rate: number;
      review_muted: boolean;
      density: string;
    };
  };
  expect(settings.preferences.theme).toBe("dark");
  expect(settings.preferences.review_rate).toBe(0.5);
  expect(settings.preferences.review_muted).toBe(false);
  const layout = (await app.call("getPreferences", {})).data as { preferences: { studio_library: string; studio_filmstrip: boolean } };
  expect(layout.preferences.studio_library).toBe("hide");
  expect(layout.preferences.studio_filmstrip).toBe(false);
  app.raw.close();
  app = await createApplication(root, directory);
  expect((await app.call("getPreferences", {})).data).toEqual(settings);
  const exported = (await app.call("exportAll", { include_logs: false }))
    .data as { json: string };
  const restored = await createApplication(
    root,
    testDir("preferences-restored"),
    false,
  );
  try {
    await restored.call("importAll", { json: exported.json });
    expect((await restored.call("getPreferences", {})).data).toEqual(settings);
    const legacy = JSON.parse(exported.json);
    for (const key of ["studio_library", "studio_inspector", "studio_filmstrip", "studio_all_batches"]) delete legacy.appPreferences[key];
    await restored.call("importAll", { json: JSON.stringify(legacy) });
    const legacyLayout = (await restored.call("getPreferences", {})).data as typeof layout;
    expect(legacyLayout.preferences.studio_library).toBe("auto");
    expect(legacyLayout.preferences.studio_filmstrip).toBe(true);
    await restored.call("resetPreferences", {});
    expect(
      ((await restored.call("getPreferences", {})).data as typeof settings)
        .preferences.theme,
    ).toBe("system");
    expect(restored.raw.query("SELECT count(*) AS n FROM projects").get()).toEqual(seededProjects);
  } finally {
    app.raw.close();
    restored.raw.close();
  }
});

test("invalid imported settings cannot partially replace project data", async () => {
  const app = await createApplication(
    root,
    testDir("preferences-invalid"),
  );
  try {
    await app.call("createProject",{name:"导入原子性测试",goal:"核对无效设置不修改项目",script:"",keyword_hints:false});
    const exported = (await app.call("exportAll", { include_logs: false }))
      .data as { json: string };
    const original = JSON.parse(exported.json);
    const changed = JSON.parse(exported.json);
    changed.projects[0].name = "must-not-save";
    changed.appPreferences.review_rate = 99;
    await expect(
      app.call("importAll", { json: JSON.stringify(changed) }),
    ).rejects.toThrow();
    const current = (await app.call("exportAll", { include_logs: false }))
      .data as { json: string };
    expect(JSON.parse(current.json).projects).toEqual(original.projects);
  } finally {
    app.raw.close();
  }
});

test("the default rewrite Skill persists without overriding other preferences; it can be cleared", async () => {
  const directory = testDir("default-rewrite-tests");
  let app = await createApplication(root, directory, false);
  const current = async () => (await app.call("getPreferences", {})).data as { preferences: { default_rewrite_skill: string | null; density: string } };
  try {
    expect((await current()).preferences.default_rewrite_skill).toBeNull();
    const capability = { version:"1", repo_url:"", license:"", attribution:"", interfaces:[], inputs:"", outputs:"",
      checks:[], triggers:[], notes:"", description:"仅测试", status:"registered-manual" };
    await app.call("upsertCapability", { ...capability, slug:"rewrite-a", name:"改写样例", kind:"skill" });
    await app.call("upsertCapability", { ...capability, slug:"not-a-skill", name:"工具样例", kind:"tool" });
    await expect(app.call("updatePreferences", { patch:{ default_rewrite_skill:"not-a-skill" } })).rejects.toThrow("已登记的 Skill");
    await expect(app.call("updatePreferences", { patch:{ default_rewrite_skill:"unknown" } })).rejects.toThrow("已登记的 Skill");
    await app.call("updatePreferences", { patch:{ default_rewrite_skill:"rewrite-a" } });
    await app.call("updatePreferences", { patch:{ density:"compact" } });
    app.reader.raw.close(); app.raw.close();
    app = await createApplication(root, directory, false);
    expect((await current()).preferences).toMatchObject({ default_rewrite_skill:"rewrite-a", density:"compact" });
    await app.call("updatePreferences", { patch:{ default_rewrite_skill:null } });
    expect((await current()).preferences).toMatchObject({ default_rewrite_skill:null, density:"compact" });
  } finally { app.reader.raw.close(); app.raw.close(); }
});
