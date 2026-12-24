import {expect,test} from "bun:test";
import {mkdirSync,writeFileSync,readFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {sampleBoxGlb,sampleGlb} from "./helpers/model-glb";
import {applyStoryStageOperations,createEmptyStoryStage,evaluateStoryStage,storyStageSchema,type StoryStage,type StoryStageModel} from "../shared/story-stage";
import {snapshotDirectorReference} from "../shared/director-reference";

const root=resolve(import.meta.dir,"..");
const instance=(pin:StoryStageModel,id="prop")=>({id,kind:"model" as const,model:pin,name:"道具",color:"#ffffff",position:[0,1,0] as [number,number,number],rotation:[0,0,0] as [number,number,number],scale:[1,1,1] as [number,number,number],keys:[]});
test("model transforms use the original meter-based asset and sparse scale keys",()=>{
 const pin={resource_id:"box",ref:"/guides/design-assets/box/asset.glb",sha256:"a".repeat(64),bytes:123};
 const stage:StoryStage={...createEmptyStoryStage(),objects:[instance(pin)]};
 const edited=applyStoryStageOperations(stage,[
  {kind:"set_object_key",id:"prop",key:{time:1,position:[0,1,0],rotation:[0,0,0]}},
  {kind:"set_object_key",id:"prop",key:{time:2,position:[1,1,0],rotation:[0,90,0],scale:[2,2,2]}},
  {kind:"set_object_key",id:"prop",key:{time:3,position:[2,1,0],rotation:[0,180,0]}},
 ]);
 expect(evaluateStoryStage(edited,1).objects[0]).toMatchObject({scale:[1.5,1.5,1.5],model:pin});
 expect(evaluateStoryStage(edited,3).objects[0]).toMatchObject({position:[2,1,0],rotation:[0,180,0],scale:[2,2,2],model:pin});
 expect(snapshotDirectorReference(edited,{revision:1,time:1,object_id:"prop"}).object).toMatchObject({model:pin,scale:[1.5,1.5,1.5]});
 expect(storyStageSchema.safeParse({...stage,objects:[{...instance(pin),model:undefined}]}).success).toBe(false);
 expect(storyStageSchema.safeParse({...stage,objects:[{...instance(pin),model:{...pin,ref:"https://example.com/model.glb"}}]}).success).toBe(false);
 expect(storyStageSchema.safeParse({...stage,objects:[{...instance(pin),gesture:"walk"}]}).success).toBe(false);
});

test("real stored model pins survive catalogue updates, avoid foreign caches, protect references and remain editable after backup",async()=>{
 const library=testDir("story-glb-lib"),assets=resolve(library,"guides/design-assets");mkdirSync(assets,{recursive:true});
 writeFileSync(resolve(assets,"catalog.json"),'{"resources":[]}');
 const app=await createApplication(root,testDir("story-glb-data"),false,{libraryDir:library});
 const restored=await createApplication(root,testDir("story-glb-restore"),false,{libraryDir:library});
 const c=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const p=await c("createProject",{goal:"三维影棚",keyword_hints:false}),q=await c("createProject",{goal:"其他工程",keyword_hints:false});
  const input={kind:"model",title:"试样",summary:"闭合模型"};
  const save=async(id:string,bytes:Buffer,expected:object|null=null,extra={})=>c("saveDesignResource",{catalog:"design-assets",id,expected,entry:{...input,...extra},files:[{role:"file",name:"box.glb",data_base64:bytes.toString("base64")}]});
  const pin=(entry:any):StoryStageModel=>({resource_id:entry.id,ref:entry.files[0].ref,sha256:entry.files[0].model.sha256,bytes:entry.files[0].model.bytes});
  const old=await save("sample-box",sampleBoxGlb()),other=await save("foreign-box",sampleGlb(),null,{project_id:q.id});
  const oldPin=pin(old.entry),foreignPin=pin(other.entry);
  const patch=(revision:number,operations:object[])=>c("patchStoryStage",{project_id:p.id,expected_revision:revision,operations});
  await expect(patch(0,[{kind:"add_object",object:instance(foreignPin)}])).rejects.toThrow("范围");
  await expect(patch(0,[{kind:"add_object",object:instance({...oldPin,sha256:"b".repeat(64)})}])).rejects.toThrow("登记");
  const r1=await patch(0,[{kind:"add_object",object:instance(oldPin)},{kind:"add_object",object:instance(oldPin,"copy")}]);
  expect(r1.revision).toBe(1);expect(r1.stage.objects[0].model).toEqual(oldPin);
  const updated=await save("sample-box",sampleGlb(1),old.entry);
  const r2=await patch(1,[{kind:"set_object_key",id:"prop",key:{time:2,position:[1,1,0],rotation:[0,90,0],scale:[2,2,2]}},
    {kind:"add_object",object:instance(pin(updated.entry),"new")}]);
  expect(r2.stage.objects[0].model).toEqual(oldPin);
  expect(r2.stage.objects[2].model.ref).not.toBe(oldPin.ref);
  await expect(patch(1,[{kind:"remove_object",id:"new"}])).rejects.toThrow("修订");
  const scene=await c("upsertScene",{project_id:p.id,slug:"shot",intent:"试演",dur_frames:48});
  await c("setSceneDirectorReference",{project_id:p.id,scene_id:scene.id,director_source:{revision:r2.revision,time:2,object_id:"new"},note:"保留原件"});
  const scenes=await c("listScenes",{project_id:p.id});expect(scenes.scenes[0].director_reference.object.model).toEqual(pin(updated.entry));
  const exported=await c("exportAll",{include_logs:false});await restored.call("importAll",{json:exported.json});
  expect((await restored.call("getStoryStage",{project_id:p.id})).data).toEqual(r2);
  await c("deleteDesignResource",{catalog:"design-assets",id:"sample-box",expected:updated.entry,delete_files:true});
  // Current catalogue card is gone, but the pinned source is not deleted.
  expect(existsSync(resolve(library,"."+pin(updated.entry).ref))).toBe(true);
  expect(readFileSync(resolve(library,"."+oldPin.ref))).toEqual(sampleBoxGlb());
  const r3=await patch(r2.revision,[{kind:"update_object",id:"prop",changes:{position:[2,1,0]}}]);
  expect(r3.stage.objects[0].model).toEqual(oldPin);
  const path=resolve(library,"."+oldPin.ref);writeFileSync(path,sampleGlb(9));
  await expect(patch(r3.revision,[{kind:"add_object",object:instance(oldPin,"corrupt-copy")}])).rejects.toThrow("原件");
 }finally{app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();}
});
