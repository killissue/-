import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root=resolve(import.meta.dir,"..");
const binding={scene_id:"cover",adapter:"shelter"};
async function sample(check:(ctx:{call:(name:string,args:object)=>Promise<any>;dir:string;project_id:number})=>Promise<void>) {
  const old=process.env.DIRECTOR_SHOT_CONTROLS;
  const dir=mkdtempSync(join(root,"work/shot-control-"));
  for(const path of ["drizzle","client/src/live","shared","scripts","package-lock.json"]) cpSync(join(root,path),join(dir,path),{recursive:true});
  mkdirSync(join(dir,"data"));
  const app=await createApplication(dir,join(dir,"data"),false,{libraryDir:join(root,"library")});
  try {
    process.env.DIRECTOR_SHOT_CONTROLS="1";
    const call=async(name:string,args:object)=>(await app.call(name,args)).data as any;
    const {id:project_id}=await call("createProject",{name:"风与根",goal:"扬尘范围再大一点，人物和镜头别动",script:""});
    for(const [slug,dur_frames] of [["intro",45],["cover",60]])
      await call("upsertScene",{project_id,slug,dur_frames,title:slug,intent:"玻璃罩落地扬尘"});
    await check({call,dir,project_id});
  } finally {
    if(old===undefined) delete process.env.DIRECTOR_SHOT_CONTROLS; else process.env.DIRECTOR_SHOT_CONTROLS=old;
    app.reader.raw.close(); app.raw.close(); releaseTestDatabaseHandles(); rmSync(dir,{recursive:true,force:true});
  }
}
test("绑定读取真实控制项，镜内帧与全片帧分离",()=>sample(async({call,project_id})=>{
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[{...binding,values:{impact:1.2}}]});
  const shot={run_id,scene_id:"cover"};
  const focus=await call("getRunFocus",shot);
  expect(focus.editability).toMatchObject({status:"bound",objects:["dust"],next:"listShotControls"});
  const controls=await call("listShotControls",{...shot,object_id:"dust"});
  expect(controls).toMatchObject({revision:focus.editability.revision,global_span:[45,105],fps:30,
    controls:[{key:"impact",unit:"倍",value:1.2,initial:1,min:0,max:2,step:0.1,from:24,global_from:69,affects:["dust"]}]});
  expect(JSON.stringify(controls)).not.toContain("function ");
}));
test("仅有视频或同名镜头不推断绑定",()=>sample(async({call,project_id})=>{
  const {id:run_id}=await call("createRun",{project_id});
  const shot={run_id,scene_id:"cover"};
  expect((await call("getRunFocus",shot)).editability.status).toBe("unbound");
  expect(await call("listShotControls",shot)).toMatchObject({status:"unbound",controls:[]});
}));
test("源码变化使冻结控制项失效，禁用后仍可接手旧单",()=>sample(async({call,project_id,dir})=>{
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[binding]});
  const shot={run_id,scene_id:"cover"};
  appendFileSync(join(dir,"client/src/live/scenes/shelter.live.ts"),"\n// changed");
  expect((await call("getRunFocus",shot)).editability.status).toBe("stale");
  expect(await call("listShotControls",shot)).toMatchObject({status:"stale",controls:[]});
  delete process.env.DIRECTOR_SHOT_CONTROLS;
  expect((await call("getRunFocus",shot)).editability).toBeUndefined();
  expect((await call("listShotControls",shot)).status).toBe("disabled");
  await expect(call("createRun",{project_id,shot_bindings:[binding]})).rejects.toThrow(/未启用/);
}));
test("检查时钟、候选、保留对象、版本、依赖与只读计划",()=>sample(async({call,project_id,dir})=>{
  await expect(call("createRun",{project_id,shot_bindings:[binding,binding]})).rejects.toThrow(/重复/);
  await expect(call("createRun",{project_id,shot_bindings:[{...binding,scene_id:"intro"}]})).rejects.toThrow(/时钟/);
  await expect(call("createRun",{project_id,shot_bindings:[{...binding,adapter:"../unknown"}]})).rejects.toThrow();
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[binding]});
  const shot={run_id,scene_id:"cover"};
  const {revision}=await call("listShotControls",shot);
  const args={...shot,object_id:"dust",expected_revision:revision,control:"impact",variants:[.3,.7,1.5],
    preserve:["actor","camera"],intent:"只改扬尘范围",timebase:"scene",fps:30,span:[0,60],target:"canvas"};
  const plan=(overrides={})=>call("planShotChange",{...args,...overrides});
  const short=await plan({span:[24,30],variants:[1.5]});
  expect(short.effect_span).toEqual([24,41]);
  expect(short.unverified_spans).toEqual([[30,41]]);
  expect(short.next).toContain("未验证影响区间");
  await expect(plan({span:[42,60]})).rejects.toThrow(/结束/);
  const before=await call("getRunFocus",shot);
  expect(await plan()).toMatchObject({status:"checked",global_span:[45,105],frames_per_trial:60,trial_count:3,
    preview:{scene:"shelter",start:0,end:60,base:{impact:1},trials:[{impact:.3},{impact:.7},{impact:1.5}]}});
  for(const bad of [{object_id:"camera"},{expected_revision:"0".repeat(64)},{fps:24},{timebase:"film"},
    {span:[45,105]},{span:[0,24]},{variants:[1]},{variants:[1.01]},{variants:[2.1]},{variants:[.5,.5]},
    {variants:[0,.1,.2,.3,.4,.5]},{preserve:["dust"]},{preserve:["ghost"]},{save:true}])
    await expect(plan(bad)).rejects.toThrow();
  const old=process.env.DIRECTOR_DEBUG_BROWSER;
  try {
    process.env.DIRECTOR_DEBUG_BROWSER=join(dir,"missing");
    const result=await plan({target:"video"});
    expect(result.status).toBe("blocked");
    expect(result.missing).toContain("browser");
    expect(result.execution).toBeUndefined();
  } finally {
    if(old===undefined)delete process.env.DIRECTOR_DEBUG_BROWSER;else process.env.DIRECTOR_DEBUG_BROWSER=old;
  }
  expect((await call("getRunFocus",shot)).editability).toEqual(before.editability);
  appendFileSync(join(dir,"client/src/live/scenes/shelter-art.js"),"\n// new art");
  await expect(plan()).rejects.toThrow(/冻结/);
}));

test("布料试改沿用有状态采样器参数，三秒边界按 24 fps 检查",()=>sample(async({call,project_id})=>{
  await call("setProjectFps",{project_id,fps:24,reinterpret_existing:true});
  await call("upsertScene",{project_id,slug:"cloth",title:"布料",intent:"调整断裂时机",dur_frames:144});
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[{scene_id:"cloth",adapter:"fiber",values:{spring:.2}}]});
  const shot={run_id,scene_id:"cloth",object_id:"threads"};
  const {revision,controls}=await call("listShotControls",shot);
  expect(controls).toHaveLength(4);
  const request={...shot,control:"threshold",variants:[110,134],timebase:"scene",fps:24,expected_revision:revision,
    intent:"调整断裂时机",target:"canvas",preserve:["fabric","camera"]};
  await expect(call("planShotChange",{...request,span:[30,103]})).rejects.toThrow(/3 秒/);
  const {preview,effect_span,unverified_spans}=await call("planShotChange",{...request,span:[30,102]});
  expect(effect_span).toEqual([40,144]);expect(unverified_spans).toEqual([[102,144]]);
  expect(preview.trials).toEqual([110,134].map(threshold=>({fibers:44,threshold,spring:.2,drag:.21})));
}));
