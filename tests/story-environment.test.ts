import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { buildStoryEnvironment } from "../shared/story-environment";
import { applyStoryStageOperations, createDemoStoryStage, createEmptyStoryStage, storyStageSchema, type StoryStage } from "../shared/story-stage";

test("built-in sets are deterministic, have different editable geometry and keep the preset walking aisle clear", () => {
 const room=buildStoryEnvironment({preset:"room"}),street=buildStoryEnvironment({preset:"street",lighting:"night"});
 expect(room).toEqual(buildStoryEnvironment({preset:"room"}));
 expect(room.objects.find(o=>o.id==="set-room-back")?.kind).toBe("box");
 expect(street.objects.find(o=>o.id==="set-street-building-left-1")?.kind).toBe("box");
 expect(street.environment?.light_intensity).toBeLessThan(room.environment!.light_intensity);
 for(const stage of [room,street]) {
  expect(storyStageSchema.parse(JSON.parse(JSON.stringify(stage)))).toEqual(stage);
  expect(stage.objects.filter(o=>o.scale[1]>.3&&Math.abs(o.position[2])<3)
   .every(o=>Math.abs(o.position[0])-o.scale[0]/2>1.5)).toBe(true);
  expect(stage.camera.position[2]).toBeGreaterThan(8);
 }
 const prop = {id:"custom-cone",name:"导引锥桶",kind:"cone" as const,position:[2,0,0] as [number,number,number],
  scale:[.8,1,.8] as [number,number,number],color:"#ffa24a"};
 expect(buildStoryEnvironment({preset:"studio",props:[prop]}).objects).toEqual([{...prop,rotation:[0,0,0],keys:[]}]);
 expect(()=>buildStoryEnvironment({preset:"studio",props:[prop,prop]})).toThrow("ID 不能重复");
 expect(()=>buildStoryEnvironment({preset:"room",props:[{...prop,id:"set-room-back"}]})).toThrow("前缀");
});

test("light patches preserve authored animation, old stages acquire defaults only through editing", () => {
 const legacy=createDemoStoryStage();
 expect(storyStageSchema.parse(legacy).environment).toBeUndefined();
 const changed=applyStoryStageOperations(legacy, [{kind:"update_environment",changes:{light_intensity:1.32}}]);
 expect(changed.objects).toEqual(legacy.objects);
 expect(changed.camera).toEqual(legacy.camera);
 expect(changed.environment).toMatchObject({light_intensity:1.32, floor_color:"#43474a"});
 const next=applyStoryStageOperations(changed, [{kind:"update_environment",changes:{floor_color:"#363636"}}]);
 expect(next.environment?.light_intensity).toBe(1.32);
 expect(legacy.environment).toBeUndefined();
});

test("environment API previews without saving, applies once, rejects stale and unsafe replacement, and restores across backup",async()=>{
 const root=resolve(import.meta.dir,"..");
 const app=await createApplication(root,testDir("story-environment"),false);
 const restored=await createApplication(root,testDir("story-environment-restore"),false);
 const call=async <T>(name:string,args:unknown)=>(await app.call(name,args)).data as T;
 type Result={revision:number,stage:StoryStage};
 try {
  const {id:project_id}=await call<{id:number}>("createProject",{name:"环境验证",goal:"",script:""});
  const input={project_id,expected_revision:0,preset:"street",lighting:"dusk"};
  const preview=await call<Result&{applied:boolean}>("buildStoryStageEnvironment",input);
  expect(preview.applied).toBe(false);
  expect(await call<Result>("getStoryStage",{project_id})).toEqual({revision:0,stage:createEmptyStoryStage()});
  await expect(call("buildStoryStageEnvironment",{...input,apply:true,lighting:"sunrise"})).rejects.toThrow();
  expect((await call<Result>("getStoryStage",{project_id})).revision).toBe(0);
  const applied=await call<Result&{applied:boolean}>("buildStoryStageEnvironment",{...input,apply:true});
  expect(applied).toEqual({revision:1,stage:preview.stage,applied:true});
  for (const revision of [0,1])
   await expect(call("buildStoryStageEnvironment",{...input,expected_revision:revision,preset:"room",apply:true})).rejects.toThrow(revision===0?"已有新修订":"不能直接覆盖");
  expect(await call<Result>("getStoryStage",{project_id})).toEqual({revision:1,stage:applied.stage});
  const patched=await call<Result>("patchStoryStage",{project_id,expected_revision:1,operations:[{kind:"update_environment",changes:{background_color:"#19233a"}}]});
  expect(patched.stage.objects).toEqual(applied.stage.objects);
  expect(patched.stage.camera).toEqual(applied.stage.camera);
  if(!applied.stage.environment)throw new Error("搭景返回完整光照数据");
  expect(patched.stage.environment).toEqual({...applied.stage.environment,background_color:"#19233a"});
  const {json}=await call<{json:string}>("exportAll",{include_logs:false});
  await restored.call("importAll",{json});
  expect((await restored.call("getStoryStage",{project_id})).data).toEqual(patched);
 } finally {
  app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();
 }
});
