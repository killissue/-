import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {
  applyStoryStageOperations, createDemoStoryStage, evaluateStoryStage, storyStageSchema, type StoryStage,
} from "../shared/story-stage";

const root=resolve(import.meta.dir,"..");
const readActor=(stage:StoryStage,t:number)=>evaluateStoryStage(stage,t).objects.find(o=>o.id==="actor")!;

test("the story stage samples walk, wave and a saved camera move independently",()=>{
  const doc=storyStageSchema.parse(createDemoStoryStage());
  expect(evaluateStoryStage(doc,1.75).camera).toEqual(evaluateStoryStage(doc,5).camera);
  expect(evaluateStoryStage(doc,6.5).camera).not.toEqual(evaluateStoryStage(doc,5).camera);
  expect(readActor(doc,1.75).position[2]).toBeLessThan(0);
  expect(readActor(doc,5).position[2]).toBeGreaterThan(0);
  expect(readActor(doc,1.75).gesture).toBe("walk");
  expect(readActor(doc,5).gesture).toBe("wave");
  expect(readActor(doc,6.5).gesture).toBe("idle");
  expect(readActor(doc,-1)).toEqual(readActor(doc,0));
  expect(readActor(doc,9)).toEqual(readActor(doc,6.5));
});

test("targeted AI edits preserve unrelated objects, authored cues and camera",()=>{
  const doc=createDemoStoryStage(), actor=doc.objects.find(o=>o.id==="actor")!;
  const oldKey=actor.keys[0]!;
  const next=applyStoryStageOperations(doc,[
    {kind:"update_object",id:"actor",changes:{color:"#aa5566"}},
    {kind:"set_object_key",id:"actor",key:{time:oldKey.time,position:[0,0,-2],rotation:oldKey.rotation}},
  ]);
  const edited=next.objects.find(o=>o.id==="actor")!;
  expect(edited.color).toBe("#aa5566");
  expect(edited.keys[0]!.cue).toBe(oldKey.cue);
  expect(next.objects.filter(o=>o.id!=="actor")).toEqual(doc.objects.filter(o=>o.id!=="actor"));
  expect(next.camera).toEqual(doc.camera);
  expect(oldKey.position).toEqual([0,0,-1.9]);
  expect(()=>applyStoryStageOperations(doc,[{kind:"remove_object",id:"not-found"}])).toThrow("找不到影棚对象");
  expect(()=>applyStoryStageOperations(doc,[{kind:"update_scene",changes:{duration:4}}])).toThrow("剧情场景无效");
  expect(storyStageSchema.safeParse({...doc,objects:[...doc.objects,actor]}).success).toBe(false);
});

test("the persisted studio rejects stale edits, commits batches atomically, and round-trips backups",async()=>{
  type RecordValue={revision:number;stage:StoryStage};
  const app=await createApplication(root,testDir("story-stage-model"),false);
  const imported=await createApplication(root,testDir("story-stage-restored"),false);
  const call=async<T>(name:string,args:unknown)=>(await app.call(name,args)).data as T;
  try{
    const {id:project_id}=await call<{id:number}>("createProject",{name:"剧情影棚隔离验证",goal:"检验遮挡",script:""});
    const address={project_id};
    const get=()=>call<RecordValue>("getStoryStage",address);
    expect((await get()).revision).toBe(0);
    const seed=await call<RecordValue>("saveStoryStage",{...address,expected_revision:0,stage:createDemoStoryStage()});
    expect(seed.revision).toBe(1);
    const operations=[{kind:"update_object",id:"actor",changes:{color:"#bbccee"}}];
    await expect(call("patchStoryStage",{...address,expected_revision:0,operations})).rejects.toThrow("已有新修订");
    await expect(call("patchStoryStage",{...address,expected_revision:1,operations:[...operations,{kind:"remove_object",id:"not-found"}]})).rejects.toThrow("找不到影棚对象");
    expect(await get()).toEqual(seed);
    const competing=await Promise.allSettled([
      call<RecordValue>("patchStoryStage",{...address,expected_revision:1,operations}),
      call<RecordValue>("patchStoryStage",{...address,expected_revision:1,operations:[{kind:"update_object",id:"actor",changes:{color:"#aabbcc"}}]}),
    ]);
    expect(competing.filter(x=>x.status==="fulfilled")).toHaveLength(1);
    const edit=await get();
    expect(edit.revision).toBe(2);
    expect(edit.stage.camera).toEqual(seed.stage.camera);
    const {json}=await call<{json:string}>("exportAll",{include_logs:false});
    await imported.call("importAll",{json});
    expect((await imported.call("getStoryStage",address)).data).toEqual(edit);
    await imported.call("deleteProject",{id:project_id});
    expect((imported.raw.query("SELECT count(*) AS n FROM project_story_stages").get() as {n:number}).n).toBe(0);
  } finally {
    app.reader.raw.close();app.raw.close();imported.reader.raw.close();imported.raw.close();
  }
});

test("camera keys support eased moves, explicit edits and local lens changes without affecting actors",()=>{
 const doc=createDemoStoryStage();
 const staged=applyStoryStageOperations(doc,[
  {kind:"set_camera_key",key:{time:1,position:[2,2,7],target:[0,1,0],ease:"smooth",fov:50}},
  {kind:"set_camera_key",key:{time:2,position:[-2,2,7],target:[0,1,0],cut:true,fov:28}},
 ]);
 const early=evaluateStoryStage(staged,.25).camera;
 expect(early.position[0]).toBeCloseTo(.3125,7);
 expect(early.fov).toBeGreaterThan(doc.camera.fov);
 expect(evaluateStoryStage(staged,1.99).camera.position[0]).toBe(2);
 expect(evaluateStoryStage(staged,2).camera.position[0]).toBe(-2);
 expect(evaluateStoryStage(staged,2).camera.fov).toBe(28);
 expect(evaluateStoryStage(staged,2.4).objects).toEqual(evaluateStoryStage(doc,2.4).objects);
});
