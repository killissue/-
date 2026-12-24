import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { FILM_TYPES } from "../shared/film-types";
import { checkContinuity } from "../server/src/actions/lib/continuity";
import { directionFor, splitIntent } from "../server/src/actions/lib/visual-intent";

const root = resolve(import.meta.dir, "..");
let app: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => {
  app = await createApplication(root, testDir("style-intent"), false);
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });
const call = async (name:string, args:Record<string,unknown>): Promise<any> => (await app.call(name,args)).data;
const scene = (slug:string, duration=60) => ({
  slug, title:slug, durFrames:duration, carryJson:JSON.stringify({ in:"同一主题" }), layersJson:"[]",
  intent:"", style:"", material:"", camera:"", motion:"",
});

test("rhythm checks follow requested timing and still report observations", () => {
  const equal = [scene("a"),scene("b"),scene("c")];
  const mixed = [scene("a"),scene("b",36),scene("c")];
  for (const type of FILM_TYPES) {
    expect(checkContinuity(equal,30,type.id)).toMatchObject({verdict:"pass",cadence:{ratio:1},rests:{min_frames:0}});
    expect(checkContinuity(mixed,30,type.id,"等长镜头").cadence.ok).toBe(false);
    expect(checkContinuity(mixed,30,type.id,"长短交替").cadence.ok).toBe(true);
    expect(checkContinuity(equal,30,type.id,"长短交替").cadence.ok).toBe(false);
    expect(checkContinuity(equal,24,type.id,"不要停顿 1 秒").verdict).toBe("pass");
    expect(checkContinuity(equal,24,type.id,"停顿至少 1.5 秒").rests).toMatchObject({min_frames:36,ok:false});
  }
});

test("purposeful motion, physics, lettering and exposure do not trigger unrelated checks", () => {
  const shots = ["a","b","c"].map(slug=>({...scene(slug),style:"水墨渐变，表现雾气浓淡",
    material:"粒子沿电场方向运动", camera:"保持同速缓慢推近以表现紧迫感", motion:"定格动画展示纸张折叠",
    layersJson:JSON.stringify(["subtitle","a","b"].map(id=>({id,type:id==="subtitle"?"text":"shape",
      in:{preset:id==="subtitle"?"fade":"slide",dur:6}})))}));
  for (const type of FILM_TYPES) expect(checkContinuity(shots,30,type.id).verdict).toBe("pass");
  const filler = shots.map(s=>({...s,material:"粒子填满背景"}));
  expect(checkContinuity(filler,30).tells.map(t=>t.unit_id)).toEqual(["standards/review.tell-glow-fill"]);
  expect(checkContinuity(filler,30,"","指定粒子背景").tells).toEqual([]);
});

test("ordinary lesson recall respects negatives and explicit avoid fields", async () => {
  const {id} = await call("upsertLesson",{rule:"新闻播报",why:"测试",check_text:"听口播",status:"verified",triggers:["新闻播报"]});
  for (const goal of ["不要新闻播报风格，改用水墨","采用新闻播报风格","仅展示物体"]) {
    const {id:project_id}=await call("createProject",{name:goal,goal,script:""});
    await call("upsertScene",{project_id,slug:"one",intent:"讲清楚",avoid:goal.startsWith("仅")?"新闻播报":""});
    const pack=JSON.parse((await call("buildTaskPack",{project_id})).json);
    expect(pack.lessons.map((l:{id:number})=>l.id).includes(id)).toBe(goal.startsWith("采用"));
  }
  expect(splitIntent("不要新闻播报，改用水墨").positive).toBe("水墨");
  expect(directionFor("不要纸艺、粒子，改用玻璃",[])).toMatchObject({
    axes:[{axis:"材质",values:["玻璃"]}],exclude:["纸艺","粒子"]});
});

test("paired briefs pick relevant material, freeze local directions and never invent units", async () => {
  const looks=["低饱和，纸张剪影与手工定格","高饱和霓虹玻璃折射与连续运镜"];
  for (const type of FILM_TYPES) {
    const results=[];
    for (const style of looks) {
      const {id:project_id}=await call("createProject",{name:type.label,goal:"棱镜分光",script:""});
      await call("setProjectFilmType",{project_id,film_type:type.id});
      const {id}=await call("upsertScene",{project_id,slug:"prism",intent:"分光",style,dur_frames:60});
      const rec=await call("recommendForProject",{project_id});
      const {brief}=await call("getCreativeBrief",{project_id});
      const {id:run_id}=await call("createRun",{project_id});
      await call("upsertScene",{project_id,id,style:"其他风格"});
      const plan=await call("getRunExecutionPlan",{run_id});
      const focus=await call("getRunFocus",{run_id,scene_id:"prism"});
      expect(plan.reflex_checks).toEqual([]);
      expect(plan.baseline_checks.map((c:{title:string})=>c.title)).toContain("不编造事实和数字");
      expect(plan.visual_direction).toEqual(brief.direction);
      expect(focus.visual_direction.axes).toEqual(brief.direction.axes);
      // The latest registry now contains a glass style; keep it first for
      // explicit glass material. A brand-only alternative is still advisory.
      if (style===looks[1]) {
        expect(rec.styles[0]).toMatchObject({id:"styles/glass-studio",matched_by:["玻璃"]});
        expect(rec.styles.map((item:{id:string})=>item.id)).toEqual(type.id==="brand"?["styles/glass-studio","styles/particle-type"]:["styles/glass-studio"]);
        for(const candidate of rec.styles) expect((await call("getDesignUnit",{id:candidate.id,system_id:candidate.system_id})).unit.kind).toBe("style");
      }
      if (style===looks[0] && type.id==="social") expect(rec.styles[0].matched_by).toContain("纸艺");
      results.push([rec.type.guidance,brief.direction.trials]);
    }
    expect(results[0]![0]).not.toEqual(results[1]![0]);
    expect(results[0]![1]).not.toEqual(results[1]![1]);
  }
}, 30000);

test("history compares delivered projects only and respects a deliberate series",async()=>{
  const make = async(goal:string) => {
    const {id:project_id}=await call("createProject",{name:"春天",goal,script:""});
    await call("upsertScene",{project_id,slug:"intro",intent:"萌芽",style:"纸艺，低饱和，剪影，逆光",dur_frames:30});
    const {id:run_id}=await call("createRun",{project_id});
    const plan=await call("getRunExecutionPlan",{run_id});
    return {project_id,run_id,matches:plan.visual_direction.repeated};
  };
  const source=await make("拍春天");
  expect(source.matches).toEqual([]);
  expect((await make("拍夏天")).matches).toEqual([]);
  const id=source.run_id;
  await call("claimRun",{id,claimed_by:"test"});
  await call("startRun",{id});
  await call("completeRun",{id,summary:"测试交付",outputs:[{ref:"deliverables/history.html",label:"预览"}],check_results:[]});
  expect((await make("拍秋天")).matches).toMatchObject([{project_id:source.project_id}]);
  expect((await make("同系列，沿用春天风格")).matches).toEqual([]);
  expect((await make("指定纸艺，低饱和，剪影")).matches).toEqual([]);
});
