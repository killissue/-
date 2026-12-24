import {expect,test} from "bun:test";
import {resolve,join} from "node:path";
import {mkdirSync,writeFileSync} from "node:fs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {revisionDependencies,revisionScope} from "../server/src/actions/lib/revision-scope";
import {runStepsSchema} from "../shared/execution";

test("60-shot dependency fixture distinguishes shared asset replacement, inherited state and actual contact links",()=>{
 const shots=Array.from({length:60},(_,i)=>({id:"s"+(i+1),dur:240}));
 const actor=(id:string,inherited_from?:string,keys:unknown[]=[])=>({asset:{id},inherited_from,keys});
 const linked=shots.map(s=>({...s,performance_assets:{actors:s.id==="s12"?[actor("cup")]:
   s.id==="s15"?[actor("cup","s12")]:s.id==="s22"?[actor("cup","s15",[{frame:200}])]:
   s.id==="s30"?[actor("cup","s22")]:s.id==="s45"?[actor("cup")]:[]}}));
 const steps=runStepsSchema.parse([{key:"contact",title:"落地",motion_contacts:{scene_id:"s12",source_revision:"v1",fps:24,timing_key:"a".repeat(64),points:[{id:"hit",frame:2650}]}},
   {key:"audio",title:"音轨",motion_step_key:"contact"},{key:"unrelated",title:"无关"}]);
 const local=revisionScope(linked,["s12"],true,true,false);
 expect(local.review_scenes).toEqual(["s12","s15","s22"]);
 const change=revisionDependencies(linked,steps,["s12"],{asset_ids:["cup"],contact_step_keys:["contact"]});
 expect(change.marked).toEqual(["s12","s15","s22","s30","s45"]);
 expect(change.dependency_changes.audio_review).toBe(true);
 expect(change.dependency_changes.untracked_steps).toEqual(["audio"]);
 expect(change.dependency_changes.contact_steps[0]?.dependents).toEqual([{key:"audio"}]);
 expect(()=>revisionDependencies(linked,steps,["s12"],{asset_ids:["unknown"],contact_step_keys:[]})).toThrow();
 expect(()=>revisionDependencies(linked,steps,[],{asset_ids:[],contact_step_keys:["unrelated"]})).toThrow();
 expect(shots.reduce((n,s)=>n+s.dur,0)).toBe(14400);
});

test("real frozen revision action maps 10-minute plan, asset and contact changes without mutating original",async()=>{
 const home=testDir("long-dependencies"),deliverables=join(home,"deliverables");mkdirSync(deliverables);
 const root=resolve(import.meta.dir,".."),app=await createApplication(root,join(home,"data"),false,{deliverablesDir:deliverables});
 const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{name:"十分钟返工范围测试",goal:"跟踪共享道具",script:"验证"});
  await call("setProjectFps",{project_id,fps:24,reinterpret_existing:true});
  for(let i=1;i<=60;i++)await call("upsertScene",{project_id,slug:"s"+i,title:"镜头 "+i,intent:"测试独立切换",dur_frames:240});
  writeFileSync(join(deliverables,"cup.json"),'{"rig":"fixture"}');
  const view=await call("getDesignSpace",{project_id});
  const asset={id:"cup",name:"共享杯",kind:"prop",source_ref:"deliverables/cup.json",description:"测试资产",default_state:{x:0}};
  const performance_plan={script_version:view.script_version,assets:[asset],shots:[12,15,22,30,45].map(i=>({scene_id:"s"+i,actors:[{asset_id:"cup",entry:i===12||i===45?{mode:"explicit",state:{x:0},reason:"明确入镜"}:{mode:"inherit"},keys:i===22?[{frame:200,state:{x:4}}]:[]}]}))};
  await call("applyDesignSpace",{project_id,expected_revision:view.revision,actor:"ai",operation:{kind:"performance_plan",plan:performance_plan}});
  const {id:run_id}=await call("createRun",{project_id});
  await call("planRunSteps",{run_id,steps:[{key:"contact",title:"落地"},{key:"audio",title:"声音",motion_step_key:"contact"}]});
  await call("claimRun",{id:run_id,claimed_by:"test"});await call("startRun",{id:run_id});
  await call("updateRunStep",{run_id,key:"contact",status:"running",note:"测试"});
  await call("updateRunStep",{run_id,key:"contact",status:"completed",note:"落地点",motion_contacts:{scene_id:"s12",source_revision:"v1",points:[{id:"hit",frame:2650}]}});
  // Byte fixture for revision-address testing (actual video assembly verified separately).
  writeFileSync(join(deliverables,"original.mp4"),"source fixture");
  const {batch_id}=await call("addRunBatch",{run_id,outputs:[{label:"原件",ref:"deliverables/original.mp4"}]});
  const {id:note}=await call("createAnnotation",{project_id,run_id,batch_id,output_label:"原件",address:"s12",kind:"change",text:"调整道具及触地时刻",anchor:{frame:2650,x:.2,y:.3,output_ref:"deliverables/original.mp4",media_time:2650/24}});
  const args={run_id,annotation_ids:[note]};
  const before=(await call("listRuns",{run_id})).runs[0];
  const result=await call("getRunRevisionPlan",{...args,dependency_changes:{asset_ids:["cup"],contact_step_keys:["contact"]}});
  expect(result.total_frames).toBe(14400);expect(result.revision_scope.mode).toBe("review");
  expect(result.revision_scope.affected).toEqual(["s12","s15","s22","s30","s45"]);
  expect(result.revision_scope.dependency_changes).toMatchObject({audio_review:true,untracked_steps:["audio"]});
  expect((await call("getRunRevisionPlan",args)).revision_scope.affected).toEqual(["s12"]);
  expect((await call("listRuns",{run_id})).runs[0]).toEqual(before);
  await expect(call("getRunRevisionPlan",{...args,dependency_changes:{asset_ids:["wrong"]}})).rejects.toThrow(/未登记共享资产/);
 }finally{app.reader.raw.close();app.raw.close();}
},30000);
