import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { FILM_TYPES } from "../shared/film-types";

type App = Awaited<ReturnType<typeof createApplication>>;
type Brief = {
  film_type: string; effects: string; note: string;
  structure: { beats: { key: string; target_seconds: number | null }[]; current_scenes: { slug: string; seconds: number | null }[] };
  styles: { id: string; source: string }[]; avoid: { item: string; source: string }[]; checklist: { item: string; source: string }[];
};
const root = resolve(import.meta.dir, "..");
let app: App;
let projectId = 0;
const brief = async () => ((await app.call("getCreativeBrief", { project_id: projectId })).data as { brief: Brief | null }).brief;
const pack = async () => JSON.parse(((await app.call("buildTaskPack", { project_id: projectId })).data as { json: string }).json);

beforeAll(async () => {
  app = await createApplication(root, mkdtempSync(resolve(root, "work/creative-brief-")), false);
  projectId = ((await app.call("createProject", { name: "流程讲解", goal: "讲清楚一个审批流程", script: "" })).data as { id: number }).id;
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("every type's structure adds up, and scaffolding needs a type and respects existing scenes", async () => {
  for (const type of FILM_TYPES) if (type.structure.length) expect(Math.round(type.structure.reduce((sum, beat) => sum + beat.share, 0) * 1000)).toBe(1000);
  await expect(app.call("scaffoldScenesFromStructure", { project_id: projectId })).rejects.toThrow("先设项目类型");
  expect(await brief()).toBeNull();
  expect((await pack()).brief).toBeUndefined();

  await app.call("setProjectFilmType", { project_id: projectId, film_type: "explainer" });
  const made = (await app.call("scaffoldScenesFromStructure", { project_id: projectId, total_seconds: 60 })).data as { created: { slug: string; dur_frames: number }[] };
  expect(made.created.map(item => [item.slug, item.dur_frames])).toEqual([["why", 270], ["concept", 450], ["how", 630], ["example", 270], ["recap", 180]]);
  await expect(app.call("scaffoldScenesFromStructure", { project_id: projectId })).rejects.toThrow("已有 5 个场景");
  const more = (await app.call("scaffoldScenesFromStructure", { project_id: projectId, total_seconds: 10, append: true })).data as { created: { slug: string }[] };
  expect(more.created.map(item => item.slug)).toEqual(["why-2", "concept-2", "how-2", "example-2", "recap-2"]);
  const listed = (await app.call("listScenes", { project_id: projectId })).data as { scenes: { slug: string; intent: string }[] };
  expect(listed.scenes).toHaveLength(10);
  expect(listed.scenes[0]!.intent).toBe("这个问题为什么值得关心");
});

test("the creative brief combines type, structure, styles, things to avoid and a pre-delivery checklist, and rides in the task pack", async () => {
  const data = (await brief())!;
  expect(data).toMatchObject({ film_type: "explainer", effects: "restrained" });
  expect(data.structure.beats.map(beat => beat.key)).toEqual(["why", "concept", "how", "example", "recap"]);
  expect(data.structure.beats[0]!.target_seconds).toBe(10.5);
  expect(data.structure.current_scenes).toHaveLength(10);
  expect(data.styles.find(item => item.id === "styles/paper-layers")).toMatchObject({ source: "recommended" });
  const avoid = data.avoid.map(item => item.item);
  expect(avoid).toContain("文字和旁白重复同一句话");
  expect(avoid).not.toContain("用光晕、粒子、三维来填画面");
  expect(avoid).not.toContain("千篇一律的淡入淡出");
  const checklist = data.checklist.map(item => [item.source, item.item]);
  expect(checklist).toContainEqual(["底线（不能省略）", "不编造事实和数字"]);
  expect(checklist.some(([source]) => source === "连贯与节奏")).toBe(true);
  expect(checklist.some(([source]) => source === "收尾检查（只提示）")).toBe(true);
  const fromPack = (await pack()).brief as Brief;
  expect(fromPack.structure.beats).toEqual(data.structure.beats);
  expect(fromPack.checklist).toEqual(data.checklist);
  expect(data.note).toContain("由 AI 自补可试看的观众目标");
  expect(fromPack.note).toBe(data.note);
});

test("single-shot handoff keeps frozen project direction alongside a concrete, existing scene intent", async () => {
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
  const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
  const name = "同一个水泵";
  const goal = "不看字幕也能辨认水从哪里进、从哪里出";
  const { id: project_id } = await call("createProject", { name, goal, script: "不应进入精简交接的全文" }) as { id: number };
  await call("setProjectFilmType", { project_id, film_type: "explainer" });
  const shot = { ...blank, project_id, slug: "pump", title: "水泵", dur_frames: 60 };
  const { id } = await call("upsertScene", { ...shot, intent: "顺着流线找到出口" }) as { id: number };
  await call("upsertScene", { ...shot, slug: "ending", intent: "不应进入精简交接的其他场景" });
  const openRun = async (id: number) => (await call("createRun", { project_id: id }) as { id: number }).id;
  const focus = (run_id: number) => call("getRunFocus", { run_id, scene_id: "pump" });
  const explainer = await openRun(project_id);

  const showcase = "用户要求观众辨认外壳和接口布局";
  await call("updateProject", { id: project_id, name, goal: showcase });
  await call("setProjectFilmType", { project_id, film_type: "brand" });
  await call("upsertScene", { ...shot, id, intent: "从侧面辨认接口与外壳" });
  const product = await openRun(project_id);
  const old = await focus(explainer);
  expect(old).toMatchObject({ project_direction: { goal, film_type: "explainer", truncated: false },
    scene: { intent: "顺着流线找到出口" } });
  expect(JSON.stringify(old)).not.toContain("不应进入精简交接");
  expect(await focus(product)).toMatchObject({ project_direction: { goal: showcase, film_type: "brand", truncated: false },
    scene: { intent: "从侧面辨认接口与外壳" } });

  const { id: uncategorized } = await call("createProject", { name: "没有指定方向", goal: "", script: "" }) as { id: number };
  await call("upsertScene", { ...shot, project_id: uncategorized, intent: "建立场景" });
  expect(await focus(await openRun(uncategorized))).not.toHaveProperty("project_direction");
  await call("updateProject", { id: uncategorized, name, goal: "观察".repeat(200) });
  expect(await focus(await openRun(uncategorized))).toMatchObject({
    project_direction: { goal: "观察".repeat(120), truncated: true },
  });
});

test("same house, two type defaults: frozen shot handoffs differ without editing the shot or removing baseline checks", async () => {
  const call = async (action: string,args:unknown) => (await app.call(action,args)).data;
  const {id:project_id}=await call("createProject",{ name:"同一栋屋子",goal:"看清屋架",script:"同一栋木构小屋" }) as {id:number};
  const {id:scene_id}=await call("upsertScene",{project_id,slug:"roof",title:"同一镜头",dur_frames:96,intent:"让观众辨认屋架",
    style:"用户指定：纸雕风",camera:"原机位",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]}) as {id:number};
  await call("setProjectFilmType",{project_id,film_type:"engineering-process"});
  const live1=(await call("getCreativeBrief",{project_id}) as {brief:any}).brief;
  const {id:run1}=await call("createRun",{project_id}) as {id:number};
  await call("setProjectFilmType",{project_id,film_type:"launch"});
  const live2=(await call("getCreativeBrief",{project_id}) as {brief:any}).brief;
  const {id:run2}=await call("createRun",{project_id}) as {id:number};
  const a=await call("getRunFocus",{run_id:run1,scene_id:"roof"});
  const b=await call("getRunFocus",{run_id:run2,scene_id:"roof"});
  expect(a).toMatchObject({type_style:live1.type_style,project_direction:{film_type:"engineering-process"}});
  expect(b).toMatchObject({type_style:live2.type_style,project_direction:{film_type:"launch"}});
  expect(live1.type_style.traits).toHaveLength(3);
  expect(live1.type_style.avoid).toHaveLength(2);
  expect(live1.type_style.traits[0].choice).toContain("定位基准");
  expect(live2.type_style.traits[0].choice).toContain("完整产品");
  expect(live1.checklist).toContainEqual({item:"不编造事实和数字",source:"底线（不能省略）"});
  expect(live2.checklist).toContainEqual({item:"不编造事实和数字",source:"底线（不能省略）"});
  const list=await call("listScenes",{project_id}) as {scenes:{id:number,style:string,camera:string}[]};
  expect(list.scenes.find(x=>x.id===scene_id)).toMatchObject({style:"用户指定：纸雕风",camera:"原机位"});
});

test("explicit project style changes type guidance to reference-only",async()=>{
  const {buildCreativeBrief}=await import("../server/src/actions/lib/creative-brief");
  const {checkContinuity}=await import("../server/src/actions/lib/continuity");
  const b=buildCreativeBrief({filmType:"launch",fps:24,scenes:[],units:[],
    stackStyles:[{id:"styles/paper-layers",system_id:"core",name:"剪纸分层"}],continuity:checkContinuity([],24,"launch")});
  expect(b).toMatchObject({type_style:{status:"reference-only"},styles:[{source:"stack",name:"剪纸分层"}]});
});
