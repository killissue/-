import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {contextHub} from "../runtime/context-hub";
import {testDir} from "../scripts/lib/test-work.mjs";
import {localSources,projectAssist} from "../scripts/local-assist.mjs";
import svg from "../scripts/capabilities/forma-svg.json";
const root=resolve(import.meta.dir,"..");

test("capability registration is idempotent under competing calls and rejects identity conflicts",async()=>{
 const app=await createApplication(root,testDir("identity"),false);
 const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
 try{
  const fixture={...svg,wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}};
  const registered=await Promise.all(Array.from({length:8},()=>call("upsertCapability",fixture)));
  expect(new Set(registered.map(x=>x.id)).size).toBe(1);
  const id=registered[0].id;
  await expect(call("upsertCapability",{...fixture,wired_evidence:{kind:"probe",ref:"isolated test fixture: different evidence"}})).rejects.toThrow("slug 已存在");
  expect((await call("listCapabilities",{query:"forma-svg"})).capabilities.find((x:any)=>x.id===id)?.wired_evidence).toEqual(fixture.wired_evidence);
  expect((await call("listCapabilities",{query:"forma-svg"})).capabilities.filter((x:any)=>x.slug==="forma-svg")).toHaveLength(1);
  await expect(call("upsertCapability",{...fixture,version:"different"})).rejects.toThrow("slug 已存在");
  const other=await call("upsertCapability",{...fixture,slug:"another-svg"});
  await expect(call("upsertCapability",{...fixture,id:other.id})).rejects.toThrow("slug 冲突");
  const match=await call("matchCapabilityNeeds",{needs:[{key:"cap",subject:"文字",effect:"caption-overlay",dimension:"2d",mode:"authored",inputs:["caption-text"],output:"svg",outcome:"叠层"}]});
  expect(match.results[0].candidates.map((x:any)=>x.slug)).toContain("forma-svg");
  expect((await call("listCapabilities",{query:"forma-svg"})).capabilities[0].id).toBe(id);
 }finally{app.reader.raw.close();app.raw.close()}
});

test("focused context bounds frozen scenes, preserves intent, detects new manuscript and keeps lengthy reference on demand",async()=>{
 const app=await createApplication(root,testDir("context-isolation"),false);
 const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"平面无字幕",script:"旧稿"});
  const reference="REFERENCE_SENTINEL_"+ "原始参考。".repeat(2000);
  await call("saveProjectImagination",{project_id,operation:"adopt",expected_revision:1,intent:"新鲜创意",constraints:"用户明确禁止字幕",references:reference});
  const sceneIds=[];
  for(let i=0;i<60;i++){const scene=await call("upsertScene",{project_id,slug:"s"+i,title:i===1?"OTHER_SCENE_SENTINEL":"镜头"+i,intent:"意图"+i,dur_frames:24});sceneIds.push(scene.id)}
  const {id:run_id}=await call("createRun",{project_id});
  const hub=(mode:object)=>contextHub(app.raw,mode) as any;
  for(const scene of ["s0",sceneIds[0]]){
    const h=hub({run:run_id,scene,compact:true});
    expect(h.brief.scenes).toEqual([{id:"s0",title:"镜头0",intent:"意图0",motion:"",camera:"",sound:""}]);
    expect(JSON.stringify(h.brief)).not.toContain("OTHER_SCENE_SENTINEL");
  }
  expect(()=>hub({run:run_id,scene:"wrong",compact:true})).toThrow("没有指定场景");
  const actual=await call("getRunFocus",{run_id,scene_id:"s0"});
  expect(actual.creative_intent.constraints).toBe("用户明确禁止字幕");
  expect(actual.creative_intent.references).not.toContain("REFERENCE_SENTINEL");
  expect(JSON.parse((await call("listRuns",{run_id})).runs[0].task_pack_json).creative_intent.references).toBe(reference);
  const read=(args:object)=>projectAssist({projectId:project_id,...args},localSources(call,async()=>new Response("资料")));
  expect((await read({stage:"imagination",reference:"notes"})).references).toBe(reference);
  expect((await call("getRunBrief",{run_id})).planning.changed).toBeUndefined();
  await call("saveVersion",{project_id,script:"新版稿",change_reason:"更新"});
  const changed=await call("getRunBrief",{run_id});
  expect(changed.planning.changed).toBe(true);
  expect(changed.planning.next).toContain("文稿版本");
  expect(hub({run:run_id,scene:"s0"}).brief.script).toBe("旧稿");
  const initial=hub({project:project_id,scene:"s0",compact:true});
  hub({project:project_id,scene:"s0",compact:true,action:"save",revision:initial.revision,draft:{memory:"已确认新备忘"}});
  expect(hub({project:project_id,scene:"s0",compact:true}).digest).not.toBe(initial.digest);
 }finally{app.reader.raw.close();app.raw.close()}
});

test("actual CLI unchanged token includes hub setting and default does not download global resource catalog",async()=>{
 const app=await createApplication(root,testDir("cli-context-integrity"),false);
 const calls:string[]=[];
 const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
  const path=new URL(req.url).pathname;
  try{
   if(path==="/actions"){const {action,args}=await req.json() as any;calls.push(action);return Response.json({ok:true,data:(await app.call(action,args)).data})}
   if(path==="/api/context-hub"){calls.push(path);return Response.json({ok:true,data:contextHub(app.raw,await req.json())})}
   calls.push(path);return new Response("场景指南");
  }catch(e){return Response.json({ok:false,error:String(e)},{status:400})}
 }});
 const cli=async(id:number,...more:string[])=>{
  const child=Bun.spawn(["node","scripts/director.mjs","context","--project",String(id),"--scene","only",...more],{cwd:root,env:{...process.env,DIRECTOR_URL:server.url.href},stdout:"pipe",stderr:"pipe"});
  const [out,err,status]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  if(status!==0)throw Error(err);return JSON.parse(out);
 };
 try{
  const {id}= (await app.call("createProject",{goal:"测试",script:"初稿"})).data as {id:number};
  await app.call("upsertScene",{project_id:id,slug:"only",title:"第一镜",intent:"观察",dur_frames:24});
  await app.call("upsertScene",{project_id:id,slug:"other",title:"OTHER_SENTINEL",intent:"不相干",dur_frames:24});
  const before=await cli(id);
  expect(before.context_hub.scenes).toHaveLength(1);
  expect(JSON.stringify(before)).not.toContain("OTHER_SENTINEL");
  expect(calls).not.toContain("/guides/design-assets/catalog.json");
  expect(calls).not.toContain("listDesignUnits");
  expect((await cli(id,"--since",before.revision)).unchanged).toBe(true);
  contextHub(app.raw,{project:id,action:"save",revision:0,draft:{memory:"新的用户备忘"}});
  const after=await cli(id,"--since",before.revision);
  expect(after.unchanged).toBeUndefined();
  expect(after.context_hub.memory).toBe("新的用户备忘");
  expect(after.revision).not.toBe(before.revision);
 }finally{server.stop(true);app.reader.raw.close();app.raw.close()}
});
