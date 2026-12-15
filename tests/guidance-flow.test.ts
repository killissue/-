import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { resolveTextAssistSkills } from "../runtime/text-assist-skills";
import { testDir } from "../scripts/lib/test-work.mjs";
import { generateFirstDraft, reviewText } from "../server/src/text-assist";
import { focusGuidance } from "../server/src/actions/lib/guidance";
import { buildRunContext } from "../scripts/run-context.mjs";

const root=resolve(import.meta.dir,"..");
const library=resolve(root,"library");
test("动画资料按需读取，提示词可用且不把示例实现整段塞入交接",async()=>{
  const catalog=await Bun.file(resolve(library,"guides/design-assets/catalog.json")).json();
  const assets=catalog.resources.filter((r:{guide?:string})=>r.guide?.endsWith("/prompt.md"));
  expect(assets.length).toBeGreaterThan(0);
  for(let i=0;i<assets.length;i+=4) {
    const group=assets.slice(i,i+4);
    const {items}=await focusGuidance(library,[],group);
    expect(items.length).toBe(group.length);
    for(const [j,item] of items.entries()) {
      expect(item.path).toBe("library"+group[j].guide);
      expect(item.unavailable).toBeFalsy();
      expect(item.excerpt.length).toBeGreaterThan(20);
      expect(item.excerpt.length).toBeLessThanOrEqual(900);
      expect(item.excerpt).not.toContain("\x60\x60\x60");
    }
  }
  expect((await focusGuidance(library,[],assets.slice(0,7))).omitted).toBe(3);
  console.log("可按需读取的动画提示词",assets.length);
});

test("挂载内容进入正确的镜头和批注，完整摘要保留提示词、资料引用及指南",async()=>{
  const app=await createApplication(root,testDir("scope-guidance"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"局部交接",goal:"核对上下文",script:"雨落在窗前。"});
    const guide="scene/visual-focus";
    for(const slug of ["rain","end"]) await call("upsertScene",{project_id,slug,intent:"看向窗外",dur_frames:60,
      ...(slug==="rain" && {guide_ids:[guide],marks:[{frame:3,name:"pause",note:"停顿",prompt:"先停两拍再落下"}]})});
    const {id:run_id}=await call("createRun",{project_id});
    const brief=await call("getRunBrief",{run_id});
    expect(brief.planning).toMatchObject({frozen_scenes:2,scene_guides:1,first_scene:"rain"});
    const focus=await call("getRunFocus",{run_id,scene_id:"rain"});
    expect(focus.guidance.items[0].path).toBe("library/guides/"+guide+".md");
    expect(focus.guidance.items[0].excerpt.length).toBeGreaterThan(30);
    expect(focus.scene_plan.plan.marks[0].prompt).toBe("先停两拍再落下");
    expect((await call("getRunFocus",{run_id,scene_id:"end"})).guidance).toBeUndefined();
    await call("claimRun",{id:run_id,claimed_by:"交接测试"});
    const {id:annotation_id}=await call("createAnnotation",{run_id,project_id,address:"rain",kind:"change",text:"看清雨滴",design_resource_ids:["code-animation-a1"]});
    const note=await call("getRunFocus",{run_id,annotation_id});
    expect(note.guidance.items[0].excerpt).toContain("字雨");
    const run=(await call("listRuns",{run_id})).runs[0];
    const full=buildRunContext(run,[],"http://127.0.0.1:18735");
    expect(full.frozen_plan.scenes[0].guides[0].id).toBe(guide);
    expect(full.frozen_plan.scenes[0].instructions[0].prompt).toBe("先停两拍再落下");
  } finally {app.reader.raw.close();app.raw.close();}
});

test("替换 Skill 文件会改变初稿和改稿请求，整稿约束先于选段，长文保留末尾",async()=>{
  const folder=testDir("skill-ab");
  const entry=(slug:string)=>({slug,kind:"skill",name:slug,description:"",checks:[],interfaces:[]});
  const catalog=[entry("whole"),entry("part")];
  const brief={title:"泡沫",goal:"解释泡孔",style:"storytelling" as const};
  const signal=new AbortController().signal;
  await Bun.write(resolve(folder,"whole/SKILL.md"),"整稿先交代包裹下落");
  for (const tag of ["保留耳朵","保留尾巴"]) {
    await Bun.write(resolve(folder,"part/SKILL.md"),"先说主体"+"细节".repeat(3000)+tag);
    const skills=await resolveTextAssistSkills(["whole","part"],catalog,folder);
    expect(skills?.[1]?.guidance).toContain("已省略中段");
    const prompts:string[]=[];
    await generateFirstDraft(brief,signal,skills![1],async(prompt,schema)=>{
      prompts.push(prompt);return {result:schema.parse({script:"一只瓷猫。" })};
    });
    await reviewText({mode:"rewrite",selected:"箱子落地。",before:"",after:"",style:brief.style,
      manuscript:"箱子落地。",skill_slugs:["whole"],selection_skill_slugs:["part"]},signal,skills!,async(prompt,schema)=>{
      prompts.push(prompt);
      return {result:schema.parse(prompts.length===2 ? {constraints:["先交代下落"]} : {findings:[],changes:[],rewrite:null})};
    });
    expect(prompts).toHaveLength(3);
    expect(prompts[0]).toContain(tag);
    expect(prompts[1]).toContain("整稿先交代包裹下落");
    expect(prompts[1]).not.toContain(tag);
    expect(prompts[2]).toContain(tag);
    expect(prompts[2]).toContain('"manuscript_constraints":["先交代下落"]');
    expect(prompts[2]).not.toContain(tag==="保留耳朵"?"保留尾巴":"保留耳朵");
  }
});
