import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
const root = resolve(import.meta.dir, "..");

test("preferences patch only selected fields, survive restart and export/import, and reset without deleting projects", async () => {
  const directory = mkdtempSync(resolve(root, "work/preferences-tests-"));
  let app = await createApplication(root, directory);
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
    mkdtempSync(resolve(root, "work/preferences-restored-")),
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
    mkdtempSync(resolve(root, "work/preferences-invalid-")),
  );
  try {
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
