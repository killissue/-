import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { Actions } from "../server/src/actions";
import type { z } from "zod";

const root = resolve(import.meta.dir, "..");

function createLibraryFixture(directory: string) {
  const libraryDir = resolve(directory, "library");
  const systems = resolve(libraryDir, "design-systems");
  const assets = resolve(libraryDir, "guides/design-assets");
  mkdirSync(resolve(systems, "core"), { recursive: true });
  mkdirSync(assets, { recursive: true });
  writeFileSync(resolve(systems, "registry.json"), JSON.stringify({
    schema: "director-design-system-index/v1", systems: [],
  }));
  const core = JSON.parse(readFileSync(resolve(root, "library/design-systems/core/system.json"), "utf8"));
  writeFileSync(resolve(systems, "core/system.json"), JSON.stringify({ ...core, units: [], catalogs: ["design-assets"] }));
  writeFileSync(resolve(assets, "catalog.json"), JSON.stringify({ resources: [{
    id: "fixture-editorial", kind: "recipe", title: "测试新闻图解", summary: "标题排版和雾层图解", source: "测试素材",
    guide: "/guides/design-assets/fixture-editorial.md",
    components: [
      { id: "headline-layout", title: "新闻标题与来源栏", role: "typography", keywords: ["标题排版", "新闻"], file: "graphic.mjs" },
      { id: "weather-diorama", title: "大雾天气立体示意", role: "spatial", keywords: ["大雾", "能见度"], file: "dioramas.mjs" },
    ],
  }, {
    id: "studio", kind: "local", title: "动画制作工程", summary: "测试科普动画整套制作",
    keywords: ["天气","新闻图解"], complete_workflow: true, source: "测试包",
    archive: "/guides/design-assets/studio/studio.zip", guide: "/guides/design-assets/studio/guide.md",
  }] }));
  return libraryDir;
}

test("scene selection freezes by version, persists exclusions, and yields to an explicit workflow", async () => {
  const fixture = testDir("scene-resources");
  const libraryDir = createLibraryFixture(fixture);
  const app = await createApplication(root, resolve(fixture, "data"), false, { libraryDir });
  async function call<K extends keyof typeof Actions>(name: K, args: z.input<typeof Actions[K]["request"]>) {
    return (await app.call(name, args)).data as z.output<typeof Actions[K]["response"]>;
  }
  const register = (slug: string, name: string, kind: string, triggers: string[], status: "wired" | "registered-manual" = "wired") =>
    call("upsertCapability", { slug, name, kind, triggers, status, description: name, version: "1.0.0",
      repo_url: "", license: "", attribution: "", interfaces: [], checks: [], inputs: "", outputs: "", notes: "", ...(status === "wired" ? { wired_evidence: { kind: "user" as const, ref: "测试夹具：用户确认接通" } } : {}) });
  try {
    await register("fixture-type", "标题排版精调", "skill", ["标题排版"]);
    await register("fixture-particles", "标题排版粒子入场", "skill", ["标题排版", "彩带", "粒子"]);
    await register("fixture-animation-pack", "验收用动画生成包", "skill-pack", ["标题排版"], "registered-manual");
    const project = await call("createProject", { name: "选资源测试", goal: "", script: "" });
    const project_id = project.id;
    const sceneInput = { project_id, title: "天气索引", slug: "weather", dur_frames: 240,
      intent: "做新闻标题排版和天气索引，配合立体大雾示意", avoid: "不使用粒子和彩带；用三维挡住新闻标题",
      style: "", camera: "", motion: "", material: "", sound: "", keep: "", layers: [], marks: [], cues: [] };
    const scene = await call("upsertScene", sceneInput);
    const list = () => call("listSceneResourcePlans", { project_id });
    const update = (operation: z.input<typeof Actions.updateSceneResourcePlan.request>["operation"]) =>
      call("updateSceneResourcePlan", { project_id, operation });
    const scan = () => update({ kind: "scan" });
    const task = async (run: number) => JSON.parse((await call("listRuns", { run_id: run })).runs[0]!.task_pack_json!);
    await scan();
    const initial = await list();
    const plan = initial.plans[0]!;
    const typography = plan.selected.find(item => item.ref === "db:capabilities/fixture-type")!;
    expect(typography.selection).toBe("auto");
    expect([...plan.selected, ...plan.candidates].some(item => /fixture-particles|fixture-animation-pack/.test(item.ref))).toBe(false);
    const asset = plan.candidates.find(item => item.component?.id === "weather-diorama")!;
    expect(asset?.scope).toBe("component");
    expect(plan.candidates.some(item => item.component?.id === "headline-layout")).toBe(true);
    await update({ kind: "select", scene_id: scene.id, key: asset.key });
    const normalRun = (await call("createRun", { project_id })).id;
    const normalTask = await task(normalRun);
    expect(normalTask.scenes[0].resource_selection.selected[0]).toMatchObject({ version: "1.0.0", ref: typography.ref });
    expect(normalTask.scenes[0].resource_selection.references[0]).toMatchObject({ component: { file: "dioramas.mjs" }, selection: "reference" });
    await update({ kind: "dismiss", scene_id: scene.id, key: typography.key });
    await scan();
    expect((await list()).plans[0]!.selected.some(item => item.key === typography.key)).toBe(false);
    expect((await list()).plans[0]!.dismissed[0]?.key).toBe(typography.key);
    await update({ kind: "restore", scene_id: scene.id, key: typography.key });
    expect((await list()).plans[0]!.selected.some(item => item.key === typography.key)).toBe(true);

    const fullPack = initial.workflow_options.find(item => item.ref === "db:capabilities/fixture-animation-pack")!;
    await update({ kind: "workflow", key: fullPack.key });
    await expect(scan()).rejects.toThrow("已暂停场景选用");
    const workflowRun = (await call("createRun", { project_id })).id;
    const wholeTask = await task(workflowRun);
    expect(wholeTask.resource_workflow).toMatchObject({ ref: fullPack.ref, scope: "package", selection: "explicit" });
    expect(wholeTask.scenes[0].resource_selection).toBeUndefined();
    expect(wholeTask.capabilities).toEqual([{ id: "fixture-animation-pack", use: "manual" }]);
    expect(await call("getRunBrief", { run_id: workflowRun })).toMatchObject({
      resource_workflow: { title: fullPack.title, version: fullPack.version },
    });
    expect(await call("getRunFocus", { run_id: workflowRun, scene_id: "weather" })).toMatchObject({
      resource_workflow: { title: fullPack.title, version: fullPack.version },
    });
    expect(await task(normalRun)).toEqual(normalTask);

    const { json } = await call("exportAll", { include_logs: false });
    const restored = await createApplication(root, resolve(fixture, "restored"), false, { libraryDir });
    try {
      await restored.call("importAll", { json });
      expect((await restored.call("listSceneResourcePlans", { project_id })).data).toMatchObject({
        workflow: { ref: fullPack.ref }, plans: [{ scene_id: scene.id, selected: expect.any(Array) }],
      });
    } finally { restored.raw.close(); }
    await update({ kind: "release_workflow" });
    expect((await list()).plans[0]!.selected).toHaveLength(2);
    const studio = initial.workflow_options.find(item => item.ref === "library/guides/design-assets/studio/studio.zip")!;
    await update({kind:"workflow",key:studio.key});
    const chosen = (await call("createRun",{project_id})).id;
    for (const data of [await call("getRunBrief",{run_id:chosen}),await call("getRunFocus",{run_id:chosen,scene_id:"weather"})]) {
      expect(data.resource_workflow).toMatchObject({ref:studio.ref,guide:"/guides/design-assets/studio/guide.md"});
    }
    await update({kind:"release_workflow"});
    await call("upsertScene", { ...sceneInput, id: scene.id, intent: "改成只看天气索引" });
    expect((await list()).plans[0]!.stale).toBe(true);
    const editedTask = await task((await call("createRun", { project_id })).id);
    expect(editedTask.scenes[0].resource_selection.selected).toEqual([]);
  } finally { app.raw.close(); }
});
