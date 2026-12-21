import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { parseDirectorArgs } from "../scripts/director-args.mjs";
import { localSources, projectAssist } from "../scripts/local-assist.mjs";
import { imagineProject, generateFirstDraft } from "../server/src/text-assist";
import { frozenJudgmentInputs } from "../server/src/actions/lib/shot-judgment";

const goal="做一个锤子在铁砧上锻烧红的铁";
const intent="落锤时热铁挤向两侧。锤子离开后，观众从留下的凹痕看出钢铁变软了。";
const root=resolve(import.meta.dir,"..");
test("构思输入不带写作预设和上次成稿，初稿才读采用的意图，离线不伪造结果",async()=>{
  const input={title:"锻铁",goal,constraints:"两秒",references:"参考实拍",script:"旧成稿",style:"旧预设"};
  const signal=new AbortController().signal;
  const output=await imagineProject(input,signal,async(prompt,schema)=>{
    expect(prompt).toContain(goal);
    expect(prompt).toContain("两秒");
    expect(prompt).toContain("参考实拍");
    expect(prompt).toContain("只借这一点");
    expect(prompt).not.toMatch(/旧成稿|旧预设|writing_skill|reviewRunShotJudgment|Three\.js/);
    return {result:schema.parse({intent})};
  });
  expect(output.intent).toBe(intent);
  await generateFirstDraft({...input,style:"",creative_intent:intent},signal,undefined,async(prompt,schema)=>{
    expect(prompt).toContain(intent);
    return {result:schema.parse({script:"铁面留下了凹痕。"})};
  });
  expect(await imagineProject(input,signal,async()=>({notice:"离线"}))).toEqual({intent:null,notice:"离线"});
});

test("默认进入制作，想象池仅作旁路参考。重新构思隔离旧稿，冻结单和查漏仍读原方向",async()=>{
  const app=await createApplication(root,testDir("imagination"),false);
  try {
    const calls:string[]=[];
    const call=async(name:string,args:Record<string,unknown>={})=>{
      calls.push(name);
      return (await app.call(name,args)).data as any;
    };
    const load=()=>localSources(call,async()=>new Response('{"resources":[]}'),()=>({}));
    const {id}=await call("createProject",{name:"锻铁",goal,script:"已有文案不提前注入"});
    const project_id=id;
    const options={projectId:id};
    calls.length=0;
    const first=await projectAssist(options,load()) as any;
    expect(calls).toContain("listScenes");
    expect(calls).not.toContain("getProjectImagination");
    expect(first).toMatchObject({stage:"visual",optional_imagination:{read:["context","--project",String(id),"--stage","imagination"]}});
    calls.length=0;
    const side=await projectAssist({...options,stage:"imagination"},load()) as any;
    expect(calls).toEqual(["listProjects","getProjectImagination"]);
    expect(side.resume).toEqual(["context","--project",String(id)]);
    expect(side).toMatchObject({project:{goal},stage:"imagination",save:{expected_revision:1}});
    expect(JSON.stringify(side)).not.toContain("已有文案");
    expect(await projectAssist({...options,since:first.revision},load())).toMatchObject({unchanged:true});
    const empty=await call("createProject",{name:"空稿",goal,script:""});
    expect((await projectAssist({projectId:empty.id},load()) as any).stage).toBe("script");
    const save=(operation:string,expected_revision:number,params={})=>call("saveProjectImagination",{project_id,operation,expected_revision,...params});
    await expect(save("adopt",1)).rejects.toThrow("创作意图");
    await save("brief",1,{constraints:"两秒",references:"真实锻打"});
    calls.length=0;
    const clean=await projectAssist(options,load());
    expect(calls).not.toContain("getProjectImagination");
    expect(JSON.stringify(clean)).not.toContain("真实锻打");
    expect(clean).toMatchObject({stage:"visual",creative_requirements:{constraints:"两秒"},optional_imagination:{notes:["context","--project",String(id),"--stage","imagination","--reference","notes"]}});
    const opt=parseDirectorArgs(["context","--project",String(id),"--stage","imagination","--reference","notes"]);
    expect(await projectAssist(opt,load())).toMatchObject({references:"真实锻打",constraints:"两秒"});
    expect(()=>parseDirectorArgs(["context","--project",String(id),"--reference","notes"])).toThrow("imagination");
    expect(await save("adopt",2,{intent})).toMatchObject({resume:{read:["context","--project",String(id)]}});
    await expect(save("skip",2)).rejects.toThrow("版本已变化");
    const next=await projectAssist(options,load()) as any;
    expect(next.creative_intent).toMatchObject({revision:3,intent,constraints:"两秒",references:"真实锻打"});
    expect(calls).toContain("listScenes");
    expect((await call("getCreativeBrief",{project_id})).creative_intent.intent).toBe(intent);
    const explicit=parseDirectorArgs(["context","--project",String(id),"--stage","imagination"]);
    expect(explicit).toMatchObject({stage:"imagination"});
    expect(JSON.stringify(await projectAssist({...options,stage:"imagination"},load()))).not.toContain(intent);
    await call("upsertScene",{project_id,slug:"forge",title:"落锤",intent:"留下凹痕",motion:"落锤",dur_frames:48});
    const {id:run_id}=await call("createRun",{project_id});
    const focus=()=>call("getRunFocus",{run_id,scene_id:"forge"});
    const brief=()=>call("getRunBrief",{run_id});
    expect((await focus()).creative_intent.intent).toBe(intent);
    expect((await call("getRunExecutionPlan",{run_id})).creative_intent.intent).toBe(intent);
    expect((await brief()).planning.changed).toBeUndefined();
    await save("reopen",3);
    expect(await projectAssist(options,load())).toMatchObject({stage:"production",resume:{read:["context","--run",String(run_id)]}});
    expect((await projectAssist({...options,stage:"imagination"},load()) as any).stage).toBe("imagination");
    expect((await call("getProjectImagination",{project_id})).state.previous).toBeUndefined();
    expect((await call("getProjectImagination",{project_id,include_previous:true})).state.previous).toBe(intent);
    await save("adopt",4,{intent:"观众先听见铁砧的余鸣，再看见锤子。"});
    expect((await brief()).planning.changed).toBe(true);
    expect((await brief()).creative_intent.intent).toBe(intent);
    const raw=app.raw.query("SELECT task_pack_json as pack FROM runs WHERE id=?").get(run_id) as {pack:string};
    expect(frozenJudgmentInputs(raw.pack,"forge").direction).toContain(intent);
    const second=await call("createRun",{project_id});
    expect((await call("getRunBrief",{run_id:second.id})).creative_intent.revision).toBe(5);
    await call("updateProject",{id,name:"锻铁",goal:"做一个木箱掉落"});
    expect(await projectAssist(options,load())).toMatchObject({stage:"production",resume:{read:["context","--run",String(second.id)]}});
    expect(await projectAssist({...options,stage:"imagination"},load())).toMatchObject({stage:"imagination",project:{goal:"做一个木箱掉落"}});
    await save("skip",6);
    const skipped=await call("createRun",{project_id});
    const continued=await call("getRunBrief",{run_id:skipped.id});
    expect(continued.creative_requirements.constraints).toBe("两秒");
    expect(continued.creative_intent).toBeUndefined();
    expect((await projectAssist(options,load()) as any).stage).not.toBe("imagination");
  } finally {app.reader.raw.close();app.raw.close();}
});

test("备份恢复构思，旧备份不强制重开，逆向项目不进入想象池",async()=>{
  const app=await createApplication(root,testDir("imagination-backup"),false);
  try {
    const call=async(name:string,args:Record<string,unknown>={})=>(await app.call(name,args)).data as any;
    await call("createProject",{name:"锻铁",goal,script:"",creative_intent:intent});
    const {json}=await call("exportAll");
    await call("importAll",{json});
    const project=async()=>(await call("listProjects")).projects.find((p:any)=>p.name==="锻铁");
    expect((await call("getProjectImagination",{project_id:(await project()).id})).state.intent).toBe(intent);
    const data=JSON.parse(json);
    for(const item of data.projects)delete item.imagination;
    await call("importAll",{json:JSON.stringify(data)});
    const legacy=await project();
    expect(legacy.has_imagination).toBeUndefined();
    expect((await call("getProjectImagination",{project_id:legacy.id})).state.revision).toBe(0);
    const reverse=await call("createProject",{name:"原片",goal,script:"",project_mode:"reverse"});
    await expect(call("getProjectImagination",{project_id:reverse.id})).rejects.toThrow("逆向");
  } finally {app.reader.raw.close();app.raw.close();}
});


test("按决策风险给出不同提示，参考和审查不会变成制作门槛",async()=>{
  const {creativeDiscretion}=await import("../shared/creative-discretion.mjs");
  expect(creativeDiscretion("idea")).toContain("自由探索");
  expect(creativeDiscretion("idea",{reference:true})).toContain("只借这一点");
  expect(creativeDiscretion("motion",{waiting:true})).toContain("缺少输入只影响依赖它的部分");
  expect(creativeDiscretion("sound")).toContain("只改一个变量");
  expect(creativeDiscretion("art",{revision:true})).toContain("保留已认可的部分");
  expect(creativeDiscretion("review")).toContain("偏离参考");
});
