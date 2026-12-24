import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {contextHub} from "../runtime/context-hub";
import {matchResourceStages} from "../server/src/actions/lib/resource-stage-guidance";
import {generateFirstDraft,reviewText} from "../server/src/text-assist";
import {testDir} from "../scripts/lib/test-work.mjs";
import * as T from "three";
import {compileCausalTimeline} from "../library/guides/design-assets/code-animation-m5/causal-timeline.mjs";
import {leverMoment} from "../library/guides/design-assets/code-animation-k26/spatial-look.mjs";
import {integrateHinge,minimumBoxClearance} from "../library/guides/design-assets/code-animation-k26/spatial-constraints.mjs";
import {createAnchoredPose,sideStepTrack} from "../library/guides/design-assets/public-sign-figure/motion/spatial/anchored-pose.mjs";

const root=resolve(import.meta.dir,".."),library=resolve(root,"library");
test("matched existing resources produce small phase-specific receipts; unrelated and negative tasks stay clean",async()=>{
 const app=await createApplication(root,testDir("short-narrative-context"),false);
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const goal="制作一支节奏性短叙事动画，三维卡通材质，讲力臂";
  const p=await call("createProject",{goal});
  expect(p.resource_stage_guidance[0].resource_id).toBe("code-animation-m5");
  expect(p.resource_stage_guidance[0].skill_slug).toBe("rewrite-video-draft");
  for(const stage of ["script","visual","production","review","direction"] as const){
   const h=contextHub(app.raw,{project:p.id,stage,compact:true},library);
   if(!("brief" in h))throw Error("wrong hub response");
   const g=(h.brief as any).resource_stage_guidance;
   expect(g.length).toBeLessThanOrEqual(2);
   expect(g.every((v:any)=>v.stage===stage)).toBe(true);
   expect(JSON.stringify(g).length).toBeLessThan(2200);
  }
  const s=await call("upsertScene",{project_id:p.id,slug:"lever",title:"力臂",intent:"同一力，两个力臂",dur_frames:240});
  const run=await call("createRun",{project_id:p.id});
  const h=contextHub(app.raw,{run:run.id,scene:s.id,stage:"production",compact:true},library) as any;
  expect(h.brief.resource_stage_guidance.flatMap((x:any)=>x.resources)).toContain("public-sign-figure");
  expect((await call("getRunFocus",{run_id:run.id,scene_id:"lever"})).resource_stage_guidance[0].stage).toBe("production");
  expect(matchResourceStages(library,"不含分类的主题","production",p.id,"",["code-animation-k26"])[0]?.via).toBe("明确引用");
  const unrelated=await call("createProject",{goal:"纯文字产品海报"});
  expect(unrelated.resource_stage_guidance).toBeUndefined();
  expect((contextHub(app.raw,{project:unrelated.id,stage:"script",compact:true},library) as any).brief.resource_stage_guidance).toBeUndefined();
  expect(matchResourceStages(library,"不要节奏性短叙事","script")).toEqual([]);
  expect(matchResourceStages(library,"[Forma:design-assets/code-animation-m5]","visual")[0]?.via).toBe("明确引用");
  const reverse=await call("createProject",{goal,project_mode:"reverse"});
  expect(reverse.resource_stage_guidance).toBeUndefined();
  expect((contextHub(app.raw,{project:reverse.id,stage:"script"},library) as any).brief.resource_stage_guidance).toBeUndefined();
  const brief={title:"杠杆",goal,style:"" as const};
  let injected="";
  const reply=await generateFirstDraft(brief,new AbortController().signal,undefined,async(prompt,schema)=>{
   injected=prompt;return {result:schema.parse({script:"同样的力，换个位置，石头就抬起了。" })};
  },matchResourceStages(library,goal,"script"));
  expect(reply.script).toContain("石头");expect(injected).toContain("code-animation-m5");expect(injected).not.toContain("spatial-look");
  await reviewText({mode:"rewrite",selected:"同力推动",before:"",after:"",style:"",project_id:p.id},new AbortController().signal,[],async(prompt,schema)=>{
   expect(prompt).toContain("code-animation-m5");return {result:schema.parse({findings:[],rewrite:"同样用力",changes:["压缩表述"]})};
  },matchResourceStages(library,goal,"script"));
  for(const [term,ref] of [["节奏性短叙事","code-animation-m5"],["三维卡通材质","code-animation-k26"],["根系剖面","code-animation-o92"]]){
   const inspect=await call("inspectResourceKeywords",{project_id:p.id,terms:[term],scopes:["resource"],limit:8});
   expect(inspect.search.flatMap((v:any)=>v.results).some((r:any)=>r.ref===ref)).toBe(true);
  }
 }finally{app.reader.raw.close();app.raw.close();}
});
test("reusable timing and anchored pose reject bad input; model-based lever comparison",()=>{
 const timeline=compileCausalTimeline({fps:20,duration:2,beats:[{id:"a",start:0,end:20,question:"?",change:"!",visibleEvidence:"x",events:[{id:"cause",frame:5}]},{id:"b",start:20,end:40,question:"?",change:"!",visibleEvidence:"y",events:[{id:"effect",frame:30,after:"cause"}]}]});
 expect(timeline.findings).toEqual([]);expect(timeline.at(20).id).toBe("b");
 expect(()=>timeline.at(40)).toThrow();
 expect(leverMoment({force:1,arm:.35,load:1,loadArm:.8}).lifts).toBe(false);
 expect(leverMoment({force:1,arm:1.4,load:1,loadArm:.8}).lifts).toBe(true);
 const pose=createAnchoredPose(T),target=new T.Vector3(-.16,.94,.24);
 const a=pose({reach:1,target,crouch:.17,lean:.055}),b=pose({reach:1,target:new T.Vector3(-.16,.90,.25),crouch:.20,lean:.055});
 expect(a.arms.N.end.distanceTo(target)).toBeLessThan(1e-10);
 expect(a.legs.N.sole.distanceTo(b.legs.N.sole)).toBe(0);
 expect(()=>pose({reach:1,target:new T.Vector3(50,50,50)})).toThrow();
 expect(a.legs.N.from.distanceTo(a.legs.N.joint)).toBeCloseTo(a.legs.N.lengths[0]!,8);
 const clearance=pose({reach:1,target,crouch:.17,lean:.055,freeArmSwing:.29,elbowPole:new T.Vector3(-.75,.8,-.6)});
 expect(clearance.arms.N.end.distanceTo(target)).toBeLessThan(1e-10);
 expect(clearance.legs.N.sole.distanceTo(a.legs.N.sole)).toBe(0);
 expect(clearance.arms.F.from.distanceTo(clearance.arms.F.joint)).toBeCloseTo(a.arms.F.lengths[0]!,8);
 expect(clearance.arms.F.end.z).toBeLessThan(a.arms.F.end.z);
 expect(()=>pose({freeArmSwing:2})).toThrow();
 const straight=pose({reach:.8,target,crouch:.17,lean:.055});
 const arc=pose({reach:.8,target,crouch:.17,lean:.055,approachLift:.12});
 expect(arc.arms.N.end.y).toBeGreaterThan(straight.arms.N.end.y);
 expect(pose({reach:1,target,crouch:.17,approachLift:.12}).arms.N.end.distanceTo(target)).toBeLessThan(1e-10);
});

test("composable motion and space: feet plant, hinge stop and transformed box clearance",()=>{
 const start=sideStepTrack(0,{start:0,end:2,distance:1.2,steps:6,direction:1});
 const end=sideStepTrack(2,{start:0,end:2,distance:1.2,steps:6,direction:1});
 expect(start.bodyX).toBe(0);expect(end.bodyX).toBe(1.2);
 expect(end.feet.N.x).toBeCloseTo(1.2,9);expect(end.feet.F.x).toBeCloseTo(1.2,9);
 for(let i=0;i<=120;i++){
  const f=sideStepTrack(i/60,{start:0,end:2,distance:1.2,steps:6,direction:1});
  expect(f.feet.N.planted||f.feet.F.planted).toBe(true);
 }
 const angle=integrateHinge({fps:20,duration:2,inertia:1,minAngle:0,torque:({time}:{time:number})=>time<1?-1:1});
 expect(angle.slice(0,21).every(f=>f.angle===0)).toBe(true);
 expect(angle.at(-1)!.angle).toBeGreaterThan(.45);
 const box=new T.Group();box.position.set(5,2,-3);box.rotation.y=.4;
 const actor=new T.Mesh(new T.BoxGeometry(.2,.2,.2),new T.MeshBasicMaterial());
 box.add(actor);actor.position.set(0,1.2,0);
 const bounds=[{center:[0,0,0],half:[1,1,1]}];
 expect(minimumBoxClearance(T,actor,box,bounds)).toBeCloseTo(.1,6);
 actor.position.y=.8;expect(minimumBoxClearance(T,actor,box,bounds)).toBeLessThan(0);
});

test("camera-only hints enter the current visual/production scene, not other scenes or the script",async()=>{
 const app=await createApplication(root,testDir("camera-scoped-guidance"),false);
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const p=await call("createProject",{goal:"制作两个不同画面"});
  expect(p.resource_stage_guidance).toBeUndefined();
  const a=await call("upsertScene",{project_id:p.id,slug:"a",title:"起始画面",intent:"交代位置",camera:"跟拍主体，再推近",dur_frames:60});
  const b=await call("upsertScene",{project_id:p.id,slug:"b",title:"第二画面",intent:"文字排版",camera:"静止",dur_frames:60});
  const c=await call("upsertScene",{project_id:p.id,slug:"c",title:"第三画面",intent:"展示结果",camera:"不要跟拍",dur_frames:60});
  const guides=(scene:any,stage:string)=>(contextHub(app.raw,{project:p.id,scene:scene.id,stage:stage as any,compact:true},library) as any).brief.resource_stage_guidance;
  expect(guides(a,"visual")[0].resource_id).toBe("code-animation-m5");
  expect(guides(a,"visual")[0].guidance).toContain("场景构图");
  expect(guides(a,"script")).toBeUndefined();
  expect(guides(b,"visual")).toBeUndefined();
  expect(guides(c,"visual")).toBeUndefined();
  expect((contextHub(app.raw,{project:p.id,stage:"visual",compact:true},library) as any).brief.resource_stage_guidance).toBeUndefined();
  const run=await call("createRun",{project_id:p.id});
  const f=await call("getRunFocus",{run_id:run.id,scene_id:"a"});
  expect(f.resource_stage_guidance[0].guidance).toContain("相机位置");
  expect(f.resource_stage_guidance[0].stage).toBe("production");
  expect((await call("getRunFocus",{run_id:run.id,scene_id:"b"})).resource_stage_guidance).toBeUndefined();
  expect((await call("getRunFocus",{run_id:run.id,scene_id:"c"})).resource_stage_guidance).toBeUndefined();
  expect(matchResourceStages(library,"制作一个运镜设计项目","script",p.id)).toEqual([]);
  expect(matchResourceStages(library,"普通画面","visual",p.id,"不要跟拍，推近主体")[0]?.via).toBe("推近");
  // Camera-only scene terms must be read from the frozen scene, not receive
  // unrelated camera keywords from neighboring scenes in the live project.
  await call("upsertScene",{project_id:p.id,id:a.id,camera:"静止"});
  expect((await call("getRunFocus",{run_id:run.id,scene_id:"a"})).resource_stage_guidance[0].stage).toBe("production");
 }finally{app.reader.raw.close();app.raw.close();}
});
