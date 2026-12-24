import { expect,test } from "bun:test";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { mkdirSync,writeFileSync,readFileSync } from "node:fs";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { preset } from "../shared/sketch-scripts";
import type { SketchDocument,SketchShape } from "../shared/design-sketch";

const root=resolve(import.meta.dir,"..");
const title="新候选纸灯构图";
const shape:SketchShape={id:"paper",name:"纸灯",kind:"rect",x:18,y:20,w:30,h:45,rotation:0,fill:"#d0c090",stroke:"#b09060",border:false,
 shadow:true,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false},surface:{material:"matte",texture:"paper",roughness:.8,textureStrength:.4,textureScale:1}};
const sketch:SketchDocument={title:"画布原件",anchor:null,aspect:"portrait",fps:30,frames:60,keyframes:[
 {id:"frame-0",frame:0,background:"#f5e7c8",lockBackground:false,note:"",shapes:[shape]},
],motion_scripts:[{id:"rise",anchor_id:"frame-0",targets:["paper"],effect:"lamp",params:preset(1)}]};

test("saveSketchAsStyle snapshots the exact revision once; candidate is immediately selectable, with parameter and measured provenance",async()=>{
 const lib=testDir("canvas-style-registry");
 const write=(path:string,data:unknown)=>{const f=resolve(lib,path);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,JSON.stringify(data));};
 write("design-systems/registry.json",{schema:"director-design-system-index/v1",systems:[]});
 write("design-systems/core/system.json",{schema:"director-design-system/v1",id:"core",name:"核心",origin:"core",version:"0.1.0",source:{}});
 const app=await createApplication(root,testDir("canvas-style-intake-data"),false,{libraryDir:lib});
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"纸艺构图",keyword_hints:false});
  const put=(expected_revision:number,expected_sketch_revision:number|null,doc:SketchDocument,sketch_id="sheet")=>call("operateCreativeDraft",{project_id,target:"canvas",intent:"apply",
   edit:{kind:"put_sketch",expected_revision,expected_sketch_revision,sketch_id,sketch:doc}});
  await put(0,null,sketch);
  await put(1,1,{...sketch,title:"最新稿（不得拿这一版）"});
  const args={project_id,sketch_id:"sheet",design_revision:1,name:title,essence:"暖纸面、简洁形体和向上灯柱运动"};
  await expect(call("saveSketchAsStyle",{...args,design_revision:999})).rejects.toThrow("找不到指定版本");
  const saved=await call("saveSketchAsStyle",args);
  expect(saved).toMatchObject({status:"candidate",family:"纸艺",classification_source:"observed",source_revision:1,reused:false,ref:saved.id});
  expect(saved.id).toMatch(/^styles\/canvas-/);
  const savedUnit=(await call("getDesignUnit",{id:saved.id,system_id:"core"})).unit;
  expect(savedUnit.body).toMatchObject({
    essence:[args.essence],semantic:{grade:"candidate",family:"纸艺",evidence_projects:[project_id]},
    canvas_source:{project_id,sketch_id:"sheet",design_revision:1,file:"canvas.json",frames:60,fps:30,keyframe_count:1},
    canvas_parameters:{script_count:1,script_effects:["lamp"],script_parameters:[{id:"rise",anchor_id:"frame-0",effect:"lamp",params:{curve:1}}]},
    canvas_measure:{status:"sampled",samples:[expect.objectContaining({frame:0}),expect.objectContaining({frame:59})]},
  });
  const file=resolve(lib,"design-systems/core/units",saved.id,"canvas.json");
  const originalBytes=readFileSync(file);
  expect(createHash("sha256").update(originalBytes).digest("hex")).toBe(savedUnit.body.canvas_source.sha256);
  const original=JSON.parse(originalBytes.toString("utf8"));
  expect(original.sketch.title).toBe(sketch.title);
  expect(original.sketch.motion_scripts[0]).toEqual(sketch.motion_scripts![0]);
  const again=await call("saveSketchAsStyle",args);
  expect(again).toMatchObject({id:saved.id,reused:true,content_hash:saved.content_hash});
  await expect(call("saveSketchAsStyle",{...args,name:"重复风格"})).rejects.toThrow("已有风格");
  await call("createDesignSystem",{id:"style-tests",name:"其它系统"});
  await expect(call("saveSketchAsStyle",{...args,system_id:"style-tests"})).rejects.toThrow("不再创建重复风格 ref");
  await expect(call("setUnitStatus",{system_id:"core",id:saved.id,expected_hash:saved.content_hash,status:"verified",reason:"未验收"})).rejects.toThrow("至少");
  expect((await call("getProjectDiffusion",{project_id})).snapshot).toBeNull();
  const catalog=(await call("getProjectDiffusion",{project_id})).style_options;
  expect(catalog.families.find((f:any)=>f.family==="纸艺").styles).toContainEqual({ref:saved.ref,name:title,grade:"candidate"});
  const items=await call("listDesignUnits",{query:title,kind:"style",status:"candidate"});
  expect(items.units[0]).toMatchObject({id:saved.id,semantic_family:"纸艺"});
  const selected=await call("updateProjectDiffusion",{project_id,expected_revision:0,fields:{style:{status:"filled",ref:saved.ref,value:title}}});
  expect(selected.style_options.candidates[0]).toMatchObject({ref:saved.ref,grade:"candidate"});
  const rec=await call("recommendForProject",{project_id});
  expect(rec.styles[0]).toMatchObject({id:saved.ref,status:"candidate",measure_targets:savedUnit.body.semantic.measure_targets});
  const empty={...sketch,title:"空稿",keyframes:[{...sketch.keyframes[0]!,shapes:[]}],motion_scripts:[]};
  await put(2,null,empty,"empty");
  await expect(call("saveSketchAsStyle",{...args,sketch_id:"empty",design_revision:3})).rejects.toThrow("空白稿纸");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("explicit style recommends its real linked resources without favorites, not unrelated resources",async()=>{
 const app=await createApplication(root,testDir("canvas-style-explicit-linked"),false);
 try{
  const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
  const {id:project_id}=await call("createProject",{goal:"一只狐狸回家",keyword_hints:false});
  await call("updateProjectDiffusion",{project_id,expected_revision:0,fields:{style:{status:"filled",value:"暖心",ref:"styles/paper-layers"}}});
  const rec=await call("recommendForProject",{project_id});
  expect(rec.styles[0]).toMatchObject({id:"styles/paper-layers",measure_targets:expect.any(Array)});
  expect(rec.units.some((unit:any)=>unit.id==="templates/assets.code-animation-k20"&&unit.matched_by.some((why:string)=>why.includes("styles/paper-layers")))).toBe(true);
  const run=await call("createRun",{project_id,scene_skip_reason:"只测试风格推荐"});
  expect(run.resource_push.some((v:any)=>v.ref==="resource:code-animation-k20"&&v.reason.includes("styles/paper-layers"))).toBe(true);
  expect(rec.units.some((u:any)=>u.id==="templates/assets.code-animation-l59")).toBe(false);
  const compact=await call("recommendForProject",{project_id,view:"compact"});
  expect(compact).toMatchObject({view:"compact",styles:[expect.objectContaining({id:"styles/paper-layers",measure_targets:expect.any(Array)})],
    read_more:{action:"recommendForProject",args:{project_id}}});
  expect(compact.units[0]?.matched_by[0]).toContain("styles/paper-layers");
  expect(Buffer.byteLength(JSON.stringify(compact))).toBeLessThan(Buffer.byteLength(JSON.stringify(rec)));
 }finally{app.reader.raw.close();app.raw.close();}
});
