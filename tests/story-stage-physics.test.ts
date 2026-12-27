import {expect,test} from "bun:test";
import {applyStoryStageOperations,createDemoStoryStage,createEmptyStoryStage,evaluateStoryStage,storyStageSchema,type StoryStage,type StoryStageObject,type StoryStageVector} from "../shared/story-stage";
const item=(id:string,position:StoryStageVector,extra:Partial<StoryStageObject>={}):StoryStageObject=>({id,name:id,position,rotation:[0,0,0],scale:[1,1,1],color:"#888888",kind:"box",keys:[],...extra});
const stage=(objects:StoryStageObject[],duration=6):StoryStage=>storyStageSchema.parse({...createEmptyStoryStage(),duration,objects});
const objectAt=(s:StoryStage,t:number,id:string)=>evaluateStoryStage(s,t).objects.find(o=>o.id===id)!;
test("old stage is still authored and does not silently acquire physics",()=>{
 const s=createDemoStoryStage();
 const sampled=evaluateStoryStage(s,5);
 expect(sampled.objects.find(o=>o.id==="actor")!.position).toEqual([0,0,1.6]);
 expect(sampled.objects.find(o=>o.id==="marker")!.position).toEqual([2.35,.52,-1.65]);
 expect(sampled.diagnostics.unsupported.map(v=>v.object_id)).toContain("actor");
 expect(s.objects.every(o=>!o.physics&&!o.contact)).toBe(true);
});
test("reports overlapping boxes and exact depth, but not touching boxes",()=>{
 const s=stage([item("a",[0,0,0]),item("b",[.75,0,0])]);
 const sample=evaluateStoryStage(s,0);
 expect(sample.diagnostics.penetrations).toEqual([{a:"a",b:"b",depth:.25,approximate:false}]);
 expect(sample.objects.find(o=>o.id==="b")!.position).toEqual([.75,0,0]);
 const touch=stage([item("a",[0,0,0]),item("b",[1,0,0])]);
 expect(evaluateStoryStage(touch,0).diagnostics.penetrations).toEqual([]);
});
test("oriented box SAT excludes broadphase false positives",()=>{
 const rotation:StoryStageVector=[0,45,0],scale:StoryStageVector=[3,1,.2];
 // Both rods have overlapping world AABBs but are separated along their thin
 // local Z axes. SAT, not broadphase, decides their overlap.
 const s=stage([item("a",[0,0,0],{rotation,scale}),item("b",[.28,0,.28],{rotation,scale})]);
 expect(evaluateStoryStage(s,0).diagnostics.penetrations).toEqual([]);
 const near=stage([item("a",[0,0,0],{rotation,scale}),item("b",[.04,0,.04],{rotation,scale})]);
 expect(evaluateStoryStage(near,0).diagnostics.penetrations[0]?.depth).toBeCloseTo(.2-Math.hypot(.04,.04),8);
});
test("sphere vs box distinguishes corner proximity from intersection",()=>{
 const a=item("box",[0,0,0]),no=item("ball",[.9,0,.9],{kind:"sphere"});
 expect(evaluateStoryStage(stage([a,no]),0).diagnostics.penetrations).toEqual([]);
 const yes=item("ball",[.8,0,.8],{kind:"sphere"});
 expect(evaluateStoryStage(stage([a,yes]),0).diagnostics.penetrations[0]?.depth).toBeCloseTo(.5-Math.hypot(.3,.3),8);
});
test("floor depth uses rotated shape and all approximate proxies are labelled",()=>{
 const tilted=item("tilted",[0,0,0],{rotation:[0,0,45],scale:[2,1,1]});
 const sample=evaluateStoryStage(stage([tilted]),0);
 expect(sample.diagnostics.penetrations[0]?.b).toBe("$floor");
 expect(sample.diagnostics.penetrations[0]?.depth).toBeCloseTo(Math.SQRT1_2,8);
 const approx=stage([item("cone",[0,-.2,0],{kind:"cone"}),item("actor",[0,0,0],{kind:"actor"})]);
 expect(evaluateStoryStage(approx,0).diagnostics.penetrations).toContainEqual({a:"cone",b:"$floor",depth:.2,approximate:true});
 expect(evaluateStoryStage(approx,0).diagnostics.unsupported[0]?.object_id).toBe("actor");
});
test("contact pins rotate and scale with both local anchor transforms",()=>{
 const parent=item("parent",[3,2,0],{rotation:[0,90,0],scale:[2,1,1],keys:[{time:2,position:[4,2,0],rotation:[0,90,0]}]});
 const child=item("child",[0,4,0],{rotation:[0,90,0],scale:[1,2,1],contact:{target_id:"parent",start:1,end:3,anchor:[0,.5,0],target_anchor:[1,1,0]}});
 const s=stage([child,parent]);
 expect(objectAt(s,.5,"child").position).toEqual([0,4,0]);
 const frame=evaluateStoryStage(s,2),p=frame.objects.find(o=>o.id==="child")!;
 expect(p.position[0]).toBeCloseTo(4,8);
 expect(p.position[1]).toBeCloseTo(2,8);
 expect(p.position[2]).toBeCloseTo(-2,8);
 expect(frame.diagnostics.contacts[0]?.error).toBeLessThan(1e-8);
 expect(objectAt(s,4,"child").position).toEqual([0,4,0]);
});
test("contact chain is independent of object ordering and bad links fail schema",()=>{
 const a=item("a",[0,0,0]),b=item("b",[0,0,0],{contact:{target_id:"a",start:0,end:4,anchor:[0,0,0],target_anchor:[0,1,0]}});
 const c=item("c",[0,0,0],{contact:{target_id:"b",start:0,end:4,anchor:[0,0,0],target_anchor:[0,1,0]}});
 expect(objectAt(stage([c,b,a]),1,"c").position).toEqual([0,2,0]);
 expect(objectAt(stage([a,b,c]),1,"c").position).toEqual([0,2,0]);
 expect(storyStageSchema.safeParse({...createEmptyStoryStage(),objects:[b]}).success).toBe(false);
 const cyclic={...a,contact:{target_id:"c",start:0,end:4,anchor:[0,0,0],target_anchor:[0,0,0]}};
 expect(storyStageSchema.safeParse({...createEmptyStoryStage(),objects:[cyclic,b,c]}).success).toBe(false);
});
test("gravity, floor support, authored kinematic obstacle and deterministic seek",()=>{
 const drop=item("drop",[0,3,0],{kind:"sphere",physics:{mode:"dynamic",restitution:0}});
 const platform=item("platform",[0,0,0],{scale:[4,1,4]});
 const s=stage([drop,platform]);
 expect(objectAt(s,0,"drop").position[1]).toBe(3);
 expect(objectAt(s,.2,"drop").position[1]).toBeLessThan(2.9);
 const settled=evaluateStoryStage(s,4);
 expect(settled.objects.find(o=>o.id==="drop")!.position[1]).toBeCloseTo(1,3);
 expect(settled.diagnostics.penetrations).toEqual([]);
 const early=evaluateStoryStage(s,.32173);
 const late=evaluateStoryStage(s,3.49);
 evaluateStoryStage(s,0);
 expect(evaluateStoryStage(s,3.49)).toEqual(late);
 expect(evaluateStoryStage(s,.32173)).toEqual(early);
 expect(evaluateStoryStage(structuredClone(s),4)).toEqual(settled);
 expect(s.objects[0]!.position).toEqual([0,3,0]);
 const onFloor=stage([item("sphere",[0,2,0],{kind:"sphere",physics:{mode:"dynamic",restitution:0}})]);
 expect(objectAt(onFloor,4,"sphere").position[1]).toBeCloseTo(0,3);
});
test("dynamic contact releases with inherited target velocity, not snapping to source",()=>{
 const parent=item("parent",[0,2,0],{keys:[{time:3,position:[3,2,0],rotation:[0,0,0]}]});
 const child=item("child",[8,5,0],{physics:{mode:"dynamic",restitution:0},contact:{target_id:"parent",start:.5,end:1.5,anchor:[0,0,0],target_anchor:[0,1,0]}});
 const s=stage([parent,child]);
 const inPin=evaluateStoryStage(s,1.2);
 expect(inPin.objects.find(o=>o.id==="child")!.position[0]).toBeCloseTo(1.2,8);
 expect(inPin.diagnostics.contacts[0]?.error).toBeLessThan(1e-8);
 const released=objectAt(s,1.75,"child").position;
 expect(released[0]).toBeCloseTo(1.75,2);
 expect(released[1]).toBeLessThan(3);
 expect(released[1]).toBeGreaterThan(2.6);
 expect(evaluateStoryStage(s,1.2)).toEqual(inPin);
});
test("two colliding dynamics separate and bounce without crossing at ordinary speeds",()=>{
 const physics={mode:"dynamic" as const,restitution:.7,friction:0};
 const left=item("left",[-1,0,0],{kind:"sphere",physics:{...physics,velocity:[2,0,0]}});
 const right=item("right",[1,0,0],{kind:"sphere",physics:{...physics,velocity:[-2,0,0]}});
 const s=stage([left,right]);
 const a=objectAt(s,1,"left").position[0],b=objectAt(s,1,"right").position[0];
 expect(a).toBeLessThan(-.5);expect(b).toBeGreaterThan(.5);
 expect(evaluateStoryStage(s,1).diagnostics.penetrations).toEqual([]);
});
test("schema rejects conflicting modes, requires proxies and allows JSON null clearing",()=>{
 const bad=item("bad",[0,0,0],{physics:{mode:"dynamic"},keys:[{time:1,position:[0,0,1],rotation:[0,0,0]}]});
 expect(storyStageSchema.safeParse({...createEmptyStoryStage(),objects:[bad]}).success).toBe(false);
 expect(storyStageSchema.safeParse({...createEmptyStoryStage(),objects:[item("actor",[0,0,0],{kind:"actor",physics:{mode:"dynamic"}})]}).success).toBe(false);
 const s=stage([item("actor",[0,0,0],{kind:"actor",physics:{mode:"kinematic",collider:{kind:"box",center:[0,.9,0],size:[.7,1.8,.5]}}})]);
 expect(evaluateStoryStage(s,0).diagnostics.unsupported).toEqual([]);
 const cleared=applyStoryStageOperations(s,[{kind:"update_object",id:"actor",changes:{physics:null,contact:null}}]);
 expect(cleared.objects[0]!.physics).toBeNull();
 expect(evaluateStoryStage(cleared,0).diagnostics.unsupported[0]?.object_id).toBe("actor");
});
test("in-place changes invalidate cache as well as ordinary immutable edits",()=>{
 const s=stage([item("box",[0,5,0],{physics:{mode:"dynamic",velocity:[0,0,0]}})]);
 const before=objectAt(s,.5,"box").position;
 s.objects[0]!.position=[3,5,0];
 const after=objectAt(s,.5,"box").position;
 expect(after[0]).toBeCloseTo(before[0]+3,8);
});

test("real persisted scene keeps physics/contact through revision CAS and backup",async()=>{
 const {createApplication}=await import("../runtime/application");
 const {testDir}=await import("../scripts/lib/test-work.mjs");
 const {resolve}=await import("node:path");
 const app=await createApplication(resolve(import.meta.dir,".."),testDir("story-physics"),false);
 const restored=await createApplication(resolve(import.meta.dir,".."),testDir("story-physics-restored"),false);
 const s=stage([item("table",[0,0,0]),item("ball",[0,2,0],{kind:"sphere",physics:{mode:"dynamic",mass:2,restitution:.2},contact:{target_id:"table",start:.5,end:1.5,anchor:[0,0,0],target_anchor:[0,1,0]}})]);
 type Saved={revision:number;stage:StoryStage};
 try{
  const {id:project_id}=(await app.call("createProject",{name:"物理影棚隔离验证",goal:"接触约束与保存",script:""})).data as {id:number};
  const saved=(await app.call("saveStoryStage",{project_id,expected_revision:0,stage:s})).data as Saved;
  expect(saved.revision).toBe(1);
  expect(saved.stage).toEqual(s);
  const {json}=(await app.call("exportAll",{include_logs:false})).data as {json:string};
  await restored.call("importAll",{json});
  const copy=(await restored.call("getStoryStage",{project_id})).data as Saved;
  expect(copy).toEqual(saved);
  expect(evaluateStoryStage(copy.stage,2)).toEqual(evaluateStoryStage(s,2));
  const edited=(await restored.call("patchStoryStage",{project_id,expected_revision:copy.revision,operations:[{kind:"update_object",id:"ball",changes:{contact:null}}]})).data as Saved;
  expect(edited.stage.objects[1]!.contact).toBeNull();
  expect(edited.stage.objects[1]!.physics).toEqual(s.objects[1]!.physics);
 }finally{app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();}
});

// The contact follows the actual shared actor pose, not a static hand proxy.
import {stagePose} from "../shared/skeletal-motion/actor-motion.mjs";
test("a prop tracks the animated actor hand using the existing shared skeletal sampler",()=>{
 const actor=item("actor",[2,0,-1],{kind:"actor",gesture:"wave",scale:[1.3,1.3,1.3],rotation:[0,90,0]});
 const prop=item("prop",[0,0,0],{kind:"sphere",contact:{target_id:"actor",start:0,end:2,anchor:[0,0,0],target_anchor:[0,0,0],target_joint:"leftHand"}});
 const s=stage([actor,prop],2);
 const a=evaluateStoryStage(s,.1),b=evaluateStoryStage(s,1.2);
 for(const [time,frame] of [[.1,a],[1.2,b]] as const){
  const [x,y,z]=stagePose("wave",time).joints.leftHand!;
  const pos=frame.objects.find(o=>o.id==="prop")!.position;
  expect(pos[0]).toBeCloseTo(2+z!*1.3,8);expect(pos[1]).toBeCloseTo(y!*1.3,8);expect(pos[2]).toBeCloseTo(-1-x!*1.3,8);
  expect(frame.diagnostics.contacts[0]?.error).toBeCloseTo(0,8);
 }
 expect(a.objects.find(o=>o.id==="prop")!.position).not.toEqual(b.objects.find(o=>o.id==="prop")!.position);
 expect(evaluateStoryStage(s,.1)).toEqual(a);
 expect(storyStageSchema.safeParse({...s,objects:[{...actor,kind:"box"},prop]}).success).toBe(false);
});

test("adaptive microsteps catch a fast small sphere crossing a thin wall within a 120Hz step",()=>{
 const ball=item("ball",[-.15,0,0],{kind:"sphere",scale:[.05,.05,.05],physics:{mode:"dynamic",velocity:[20,0,0],restitution:0,friction:0}});
 const wall=item("wall",[0,0,0],{scale:[.05,1,1],physics:{mode:"static",restitution:0,friction:0}});
 const s=stage([ball,wall],1),end=evaluateStoryStage(s,.1),p=end.objects.find(o=>o.id==="ball")!;
 expect(p.position[0]).toBeLessThanOrEqual(-.049);
 expect(end.diagnostics.penetrations).toEqual([]);
 const prior=evaluateStoryStage(s,.003);evaluateStoryStage(s,.9);
 expect(evaluateStoryStage(s,.003)).toEqual(prior);
 expect(evaluateStoryStage(s,.1)).toEqual(end);
});

test("off-grid animated hand binding releases without turning the joint offset into false launch speed",()=>{
 const actor=item("actor",[0,0,0],{kind:"actor",gesture:"wave"});
 const prop=item("prop",[-3,3,0],{kind:"sphere",scale:[.15,.15,.15],physics:{mode:"dynamic",restitution:0},contact:{target_id:"actor",target_joint:"leftHand",start:.013,end:.307,anchor:[0,0,0],target_anchor:[0,0,0]}});
 const s=stage([actor,prop],1);
 const a=objectAt(s,.307,"prop").position,b=objectAt(s,.317,"prop").position;
 expect(Math.hypot(...b.map((v,i)=>v-a[i]!))).toBeLessThan(.07);
 expect(a[0]).toBeGreaterThan(-1);
 const late=evaluateStoryStage(s,.72);evaluateStoryStage(s,.004);
 expect(evaluateStoryStage(s,.72)).toEqual(late);
});

test("native Node ESM reads the stage module through a .ts import used by local visual-memory CLI",()=>{
 const child=Bun.spawnSync(["node","--input-type=module","-e",`
 import {createDemoStoryStage,evaluateStoryStage} from './shared/story-stage.ts';
 const f=evaluateStoryStage(createDemoStoryStage(),1.1);
 if(f.objects.length!==4||!Array.isArray(f.diagnostics.penetrations))process.exit(1);
 `],{cwd:process.cwd(),stdout:"pipe",stderr:"pipe"});
 expect(child.exitCode).toBe(0);
});
