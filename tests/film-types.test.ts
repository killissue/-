import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Rec = {
  film_type: string; type: { label: string; effects: string } | null;
  standards: { id: string }[]; styles: { id: string; reason: string }[]; not_for: { id: string; reason: string }[];
  duration: { total_seconds: number | null; note: string };
};
const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let projectId = 0;
const rec = async (id = projectId) => (await app.call("recommendForProject", { project_id: id })).data as Rec;
const pack = async (id = projectId) => JSON.parse(((await app.call("buildTaskPack", { project_id: id })).data as { json: string }).json);

beforeAll(async () => {
  app = await createApplication(root, testDir("film-types"), false);
  projectId = ((await app.call("createProject", { name: "原理讲解", goal: "讲清楚一个流程", script: "" })).data as { id: number }).id;
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("project types are listed, set and cleared, and only appear in the task pack when set", async () => {
  const types = (await app.call("listFilmTypes", {})).data as { types: { id: string }[] };
  expect(types.types.map(item => item.id)).toContain("explainer");
  expect((await rec()).film_type).toBe("");
  expect((await pack()).project.film_type).toBeUndefined();
  await expect(app.call("setProjectFilmType", { project_id: projectId, film_type: "documentary" })).rejects.toThrow("参数校验拒绝");
  await app.call("setProjectFilmType", { project_id: projectId, film_type: "explainer" });
  const listed = (await app.call("listProjects", {})).data as { projects: { id: number; film_type: string }[] };
  expect(listed.projects.find(item => item.id === projectId)?.film_type).toBe("explainer");
  expect((await pack()).project.film_type).toBe("explainer");
  expect((await pack()).film_type_focus).toEqual({
    primary: ["因果顺序", "图文互补", "自然时序"],
    stage: ["先因后果", "图文不复述"],
    keys: ["film_type:explainer:primary", "stage:script:terms"],
  });
});

test("task packs omit film_type_focus until a type is set, then keep primary focus without accumulating later stages", async () => {
  const id = ((await app.call("createProject", { name: "社媒", goal: "第一秒给出信息", script: "" })).data as { id: number }).id;
  expect((await pack(id)).film_type_focus).toBeUndefined();
  await app.call("setProjectFilmType", { project_id: id, film_type: "social" });
  const scriptPack = await pack(id);
  expect(scriptPack.film_type_focus.primary).toEqual(["首秒钩子", "无声可读", "手机安全区"]);
  expect(scriptPack.film_type_focus.stage).toEqual(["首秒信息", "结尾回扣"]);
  expect(scriptPack.film_type_focus.keys).toEqual(["film_type:social:primary", "stage:script:terms"]);
  await app.call("upsertScene", { project_id: id, title: "开场", slug: "hook", dur_frames: 90, intent: "第一秒有画面", style: "", camera: "", motion: "",
    material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] });
  const productionPack = await pack(id);
  expect(productionPack.film_type_focus.primary).toEqual(["首秒钩子", "无声可读", "手机安全区"]);
  expect(productionPack.film_type_focus.stage).toEqual([]);
  expect(productionPack.film_type_focus.keys).toEqual(["film_type:social:primary"]);
  expect(JSON.stringify(productionPack.film_type_focus)).not.toMatch(/styleCard|色板|配色|palette/i);
});

test("recommendations follow the type: standards, declared styles, not-for units and a duration check", async () => {
  await app.call("upsertScene", { project_id: projectId, title: "开场", slug: "intro", dur_frames: 300, intent: "提出问题", style: "", camera: "", motion: "",
    material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] });
  let data = await rec();
  expect(data.type).toMatchObject({ label: "讲解片", effects: "restrained" });
  expect(data.standards.map(item => item.id)).toContain("standards/review.no-invented-facts");
  expect(data.styles.find(item => item.id === "styles/paper-layers")).toMatchObject({ reason: "explicit" });
  expect(data.duration).toMatchObject({ total_seconds: 10 });
  expect(data.duration.note).toContain("短");

  await app.call("setProjectFilmType", { project_id: projectId, film_type: "music-video" });
  data = await rec();
  expect(data.styles.some(item => item.id === "styles/paper-layers")).toBe(false);
  expect(data.not_for.find(item => item.id === "styles/paper-layers")?.reason).toContain("讲解片");
  const filtered = (await app.call("listDesignUnits", { kind: "style", film_type: "music-video", limit: 50 })).data as { units: { id: string }[] };
  expect(filtered.units.map(item => item.id)).not.toContain("styles/paper-layers");
  const all = (await app.call("listDesignUnits", { kind: "style", film_type: "explainer", limit: 50 })).data as { units: { id: string; film_types: string[] }[] };
  expect(all.units.find(item => item.id === "styles/paper-layers")?.film_types).toEqual(["explainer", "brand", "social"]);
});

test("the project type survives export and import", async () => {
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("film-types-restored"), false);
  await restored.call("importAll", { json: exported.json });
  const read = async (on: App) => ((await on.call("listProjects", {})).data as { projects: { id: number; film_type: string }[] }).projects.find(item => item.id === projectId)?.film_type;
  expect(await read(restored)).toBe("music-video");
});

test("creative short recommends mechanism metaphor without imposing it or a visual style", async () => {
  const id = ((await app.call("createProject", { name: "时间小票", goal: "表现碎片时间", script: "" })).data as { id: number }).id;
  const types = (await app.call("listFilmTypes", {})).data as {types:{id:string;label:string}[]};
  expect(types.types.find(t => t.id === "creative-short")?.label).toBe("创意短片");
  await app.call("setProjectFilmType", { project_id: id, film_type: "creative-short" });
  const recommendation = await rec(id) as Rec & { units: {id:string;kind:string;matched_by:string[]}[] };
  expect(recommendation.units.find(item => item.id === "recipes/mechanism-metaphor"))
    .toMatchObject({ kind: "recipe", matched_by: ["机制隐喻"] });
  const initial = await pack(id);
  expect(initial.project.film_type).toBe("creative-short");
  expect(initial.brief.guidance.join(" ")).toContain("可选用机制隐喻");
  expect(initial.brief.styles).toEqual([]);
  expect(JSON.stringify(initial.designStack?.selected_units ?? [])).not.toContain("recipes/mechanism-metaphor");
  const result = (await app.call("scaffoldScenesFromStructure", { project_id: id, total_seconds: 12 })).data as {created:{title:string;dur_frames:number}[]};
  expect(result.created.map(s => s.title)).toEqual(["建立设定", "让点子发生", "看见后果"]);
  expect(result.created.reduce((sum, s) => sum + s.dur_frames, 0)).toBe(360);
  await app.call("setProjectFilmType", { project_id: id, film_type: "social" });
  const social = await rec(id) as typeof recommendation;
  expect(social.type?.label).toBe("社媒短视频");
  expect(social.units.some(item => item.id === "recipes/mechanism-metaphor")).toBe(false);
  await app.call("setProjectFilmType", { project_id: id, film_type: "explainer" });
  expect((await rec(id)).not_for.some(item => item.id === "recipes/mechanism-metaphor")).toBe(false);
  const available = (await app.call("listDesignUnits", {kind:"recipe", film_type:"explainer", query:"机制隐喻"})).data as {units:{id:string}[]};
  expect(available.units.map(item => item.id)).toContain("recipes/mechanism-metaphor");
});
