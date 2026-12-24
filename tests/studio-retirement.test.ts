import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { Actions } from "../server/src/actions";

test("the inactive studio and its preset stay out of new plans while old backups and receipts remain intact", async () => {
  const app = await createApplication(resolve(import.meta.dir, ".."), testDir("studio-retirement"), false);
  const call = async <T,>(action: string, args: unknown) => (await app.call(action, args)).data as T;
  const backup = async () => JSON.parse((await call<{ json: string }>("exportAll", { include_logs: false })).json);
  try {
    for (const name of ["listRecipes3d", "upsertRecipe3d", "deleteRecipe3d", "importRecipeEvidence"]) {
      expect(Object.hasOwn(Actions, name)).toBe(false);
    }
    await call("seedPresets", {});
    await call("createProject", {name:"历史影棚兼容测试",goal:"测试旧配方引用",script:"",keyword_hints:false});
    const original = await backup();
    expect(original.capabilities.some((cap: { slug: string }) => cap.slug === "viz3d")).toBe(false);
    const project_id = original.projects[0].id as number;
    const oldPreset = { slug: "viz3d", name: "viz3d 三维可视化", kind: "skill-pack", status: "wired",
      repo_url: "https://github.com/codepawl/viz3d", description: "legacy", triggers: ["三维"], checks: ["legacy check"] };
    const recipe = { format: "67js.scene", schemaVersion: 1, geometries: [], materials: [], nodes: [] };
    original.recipes3d = [{ id: 8, project_id, title: "旧配方", recipe }];
    original.capabilities.push(oldPreset);
    await call("importAll", { json: JSON.stringify(original) });
    await call("upsertScene", { project_id, slug: "first", title: "三维", intent: "在新影棚排练", dur_frames: 30 });
    await call("addReceipt", { project_id, moment: "first", executed_by: "human", note: "保留旧证据", verified: "passed", recipe_id: 8 });
    const { receipts } = await call<{ receipts: { recipe_title: string; note: string }[] }>("listReceipts", { project_id });
    expect(receipts[0]).toMatchObject({ recipe_title: "旧配方", note: "保留旧证据" });
    const { capabilities } = await call<{ capabilities: { slug: string }[] }>("listCapabilities", {});
    expect(capabilities.some(row => row.slug === "viz3d")).toBe(false);
    const pack = JSON.parse((await call<{ json: string }>("buildTaskPack", { project_id })).json);
    expect(pack).not.toHaveProperty("recipes3d");
    expect(pack.index).not.toHaveProperty("recipes3d");
    expect(pack.capabilities.some((cap: { id: string }) => cap.id === "viz3d")).toBe(false);
    expect(pack.checks.some((check: string) => check.includes("legacy check"))).toBe(false);
    const restored = await backup();
    expect(restored.recipes3d).toEqual([expect.objectContaining({ id: 8, recipe })]);
    expect(restored.capabilities).toContainEqual(expect.objectContaining(oldPreset));
  } finally {
    app.reader.raw.close(); app.raw.close();
  }
});
