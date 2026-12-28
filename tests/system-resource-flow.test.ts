import {expect,test} from "bun:test";
import {mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {readMergedDesignCatalog} from "../runtime/catalog-state";
import {testDir} from "../scripts/lib/test-work.mjs";
import {sampleGlb} from "./helpers/model-glb";
import {searchDirector,searchResources} from "../scripts/ai-search.mjs";
import {parseDirectorArgs} from "../scripts/director-args.mjs";
import {getResourceLayer,designResourceToken,resourceAtLevel} from "../shared/design-resources.mjs";
import {createHash} from "node:crypto";

const root=resolve(import.meta.dir,"..");
test("one model library: real GLB import, verified metadata, references/favorite, immutable updates and invalid upload rejection",async()=>{
 const library=testDir("native-model-library");mkdirSync(resolve(library,"guides/design-assets"),{recursive:true});
 const file=resolve(library,"guides/design-assets/catalog.json");writeFileSync(file,'{"resources":[]}');
 const deliverables=testDir("native-model-deliverables");
 const dataDir=testDir("native-model-db");
 const app=await createApplication(root,dataDir,false,{libraryDir:library,deliverablesDir:deliverables});
 const c=async(n:string,a:object={})=>(await app.call(n,a)).data as any;
 try{
  const catalog=()=>readMergedDesignCatalog(library,dataDir).data.resources;
  const entry={kind:"model",title:"三角形产品试样",summary:"内嵌三维网格",keywords:["三角形","产品"]};
  const save=(id:string,bytes:Buffer,expected:null|object=null)=>c("saveDesignResource",{catalog:"design-assets",id,expected,entry,files:[{role:"file",name:"model.glb",data_base64:bytes.toString("base64")}]});
  await expect(save("invalid",Buffer.from("glTF1"))).rejects.toThrow("GLB");
  await expect(save("external",sampleGlb(0,true))).rejects.toThrow("外部文件");
  expect(catalog()).toEqual([]);
  const data=sampleGlb(),stored=await save("sample-model",data);
  expect(stored.entry.files[0].model).toEqual({sha256:createHash("sha256").update(data).digest("hex"),bytes:data.length,nodes:1,meshes:1});
  const original=stored.entry.files[0].ref;
  expect(readFileSync(resolve(library,"."+original))).toEqual(data);
  expect(getResourceLayer("model")).toBe("foundation");
  expect(resourceAtLevel(stored.entry,3)).toMatchObject({files:[{ref:original}]});
  expect(searchResources(catalog(),"三维模型",4).results[0]?.id).toBe("sample-model");
  const wrong={...stored.entry,id:"wrong-model",title:"飞机",summary:"低模飞机",keywords:["飞机"]};
  expect(searchResources([stored.entry,wrong],"3D 三角形",4,undefined,(item:any)=>item.id==="wrong-model").results.map(item=>item.id)).toEqual(["sample-model"]);
  await c("setLibraryFavorite",{kind:"resource",id:"sample-model",favorite:true});
  const p=await c("createProject",{goal:"3D 三角形产品",keyword_hints:false});
  const search=await c("inspectResourceKeywords",{project_id:p.id,terms:["三角形"],scopes:["resource"],limit:8});
  expect(search.search[0].results[0]).toMatchObject({ref:"sample-model",favorite:true});
  const run=await c("createRun",{project_id:p.id,scene_skip_reason:"核验空间资产推荐"});
  expect(run.resource_push.some((item:any)=>item.ref==="resource:sample-model")).toBe(true);
  await c("claimRun",{run_id:run.id,claimed_by:"model-test",keyword_hints:false});
  const annotation=await c("createAnnotation",{project_id:p.id,run_id:run.id,kind:"keep",text:"引用已归档模型",design_resource_ids:["sample-model"]});
  const refs=await c("listAnnotations",{run_id:run.id});
  expect(refs.annotations.find((a:any)=>a.id===annotation.id).design_resources).toMatchObject([{id:"sample-model"}]);
  const flat=await c("createProject",{goal:"平面三角形产品，不要三维",keyword_hints:false});
  const flatRun=await c("createRun",{project_id:flat.id,scene_skip_reason:"核验二维资产推荐"});
  expect(flatRun.resource_push.some((item:any)=>item.ref==="resource:sample-model")).toBe(false);
  const changed=await save("sample-model",sampleGlb(1),stored.entry);
  expect(changed.entry.files).toHaveLength(1);
  expect(changed.entry.files[0].ref).not.toBe(original);
  expect(readFileSync(resolve(library,"."+original))).toEqual(data);
  await expect(save("sample-model",sampleGlb(2),stored.entry)).rejects.toThrow("已被修改");
  expect(existsSync(resolve(library,"."+changed.entry.files[0].ref))).toBe(true);
  writeFileSync(resolve(deliverables,"generated.glb"),sampleGlb(3));
  const imported=await c("saveDesignResource",{catalog:"design-assets",id:"generated-model",expected:null,entry:{...entry,project_id:p.id},model_ref:"deliverables/generated.glb"});
  expect(imported.entry).toMatchObject({kind:"model",storage:"project_cache",project_id:p.id});
  expect(readFileSync(resolve(library,"."+imported.entry.files[0].ref))).toEqual(sampleGlb(3));
  await expect(c("saveDesignResource",{catalog:"design-assets",id:"escape",expected:null,entry,model_ref:"deliverables/../generated.glb"})).rejects.toThrow("越界");
  await expect(c("saveDesignResource",{catalog:"design-assets",id:"empty-model",expected:null,entry})).rejects.toThrow("GLB");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("project-aware automatic and explicit resource retrieval share scope without deleting old cache entries",async()=>{
 const library=testDir("scope-library");mkdirSync(resolve(library,"guides/design-assets"),{recursive:true});
 const file=resolve(library,"guides/design-assets/catalog.json");writeFileSync(file,'{"resources":[]}');
 const app=await createApplication(root,testDir("scope-db"),false,{libraryDir:library});
 const c=async(n:string,a:object={})=>(await app.call(n,a)).data as any;
 try{
  const p=await c("createProject",{goal:"样机",keyword_hints:false}),other=await c("createProject",{goal:"其他工程",keyword_hints:false});
  const r=(id:string,project_id?:number)=>({id,title:"样机",kind:"local",source:"用户提供",summary:"测试",keywords:["样机"],...(project_id?{project_id,storage:"project_cache"}:{storage:"long_term"})});
  const items=[r("global-model"),r("own-model",p.id),r("other-model",other.id)];writeFileSync(file,JSON.stringify({resources:items}));
  await c("setLibraryFavorite",{kind:"resource",id:"other-model",favorite:true});
  const bridge=await c("inspectResourceKeywords",{project_id:p.id,terms:["样机"],scopes:["resource"],limit:8});
  const loader={resources:async()=>items,favorites:()=>c("getLibraryFavorites")};
  const a=await searchDirector({query:"样机",scope:"resources",limit:8,projectId:p.id},loader);
  expect(a.sections.resources.results.map((x:any)=>x.id)).toEqual(bridge.search[0].results.map((x:any)=>x.ref));
  expect(a.sections.resources.results.map((x:any)=>x.id)).toEqual(["global-model","own-model"]);
  expect((await searchDirector({query:"样机",scope:"resources",limit:8},loader)).sections.resources.results.map((x:any)=>x.id)).toEqual(["global-model"]);
  expect((await searchDirector({query:designResourceToken("other-model"),scope:"resources",limit:8},loader)).sections.resources.results[0].id).toBe("other-model");
  expect(parseDirectorArgs(["search","--query","样机","--scope","resources","--project",String(p.id)]).projectId).toBe(p.id);
  expect(parseDirectorArgs(["resources","--query","样机","--project",String(p.id)]).projectId).toBe(p.id);
  const reverse=await c("createProject",{goal:"逆向拆解",project_mode:"reverse"});
  expect(reverse).toEqual({id:expect.any(Number)});
  const opt=await c("createProject",{goal:"逆向拆解",project_mode:"reverse",keyword_hints:true});
  expect(opt).toHaveProperty("keyword_revision");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("delivery maintenance archives native GLB by reference, keeps scope-specific reuse, and audits actual model bytes",async()=>{
 const library=testDir("model-maintenance-library"),data=testDir("model-maintenance-db"),deliverables=testDir("model-maintenance-deliverables");
 mkdirSync(resolve(library,"guides/design-assets"),{recursive:true});
 const catalogPath=resolve(library,"guides/design-assets/catalog.json");
 writeFileSync(catalogPath,'{"resources":[]}');writeFileSync(resolve(deliverables,"output.glb"),sampleGlb());
 const prev=process.env.DIRECTOR_DELIVERABLES_DIR;process.env.DIRECTOR_DELIVERABLES_DIR=deliverables;
 const app=await createApplication(root,data,false,{libraryDir:library,deliverablesDir:deliverables});
 const c=async(n:string,a:object={})=>(await app.call(n,a)).data as any;
 try{
   const {resourceMaintenance}=await import("../runtime/resource-maintenance");
   const catalog=()=>readMergedDesignCatalog<any>(library,data).data.resources;
   const a=await c("createProject",{goal:"3D 试样 A",keyword_hints:false}),b=await c("createProject",{goal:"3D 试样 B",keyword_hints:false});
   const m=resourceMaintenance(data,library,async(name,args:any)=>name==="listRuns"?{runs:[{project_id:args.run_id,title:"样机",batches:[{id:"one",outputs:[{ref:"deliverables/output.glb",label:"原件"}]}],outputs:[]}]}:c(name,args));
   for(const project of [a,b,a]){m.after("addRunBatch",{run_id:project.id},{batch_id:"one"});await m.idle();}
   const rows=catalog();expect(rows).toHaveLength(2);
   expect(rows.map((r:any)=>r.project_id).sort()).toEqual([a.id,b.id].sort());
   expect(rows.every((r:any)=>r.kind==="model"&&r.storage==="project_cache"&&r.files.some((f:any)=>f.model?.sha256))).toBe(true);
   expect(m.status().recent.every(r=>!r.error)).toBe(true);
   await m.check();expect(m.status().report.changed).toEqual([]);
   unlinkSync(resolve(deliverables,"output.glb"));
   await m.check();expect(m.status().report.changed).toEqual([]);
   const ref=rows[0].files.find((f:any)=>f.model).ref;
   writeFileSync(resolve(library,"."+ref),sampleGlb(7));
   await m.check();expect(m.status().report.changed).toEqual([rows[0].id]);
 }finally{app.reader.raw.close();app.raw.close();if(prev===undefined)delete process.env.DIRECTOR_DELIVERABLES_DIR;else process.env.DIRECTOR_DELIVERABLES_DIR=prev;}
});

test("upload preflight cannot overwrite an attachment referenced by another resource",async()=>{
 const library=testDir("shared-write-library"),assets=resolve(library,"guides/design-assets");
 mkdirSync(assets,{recursive:true});const catalog=resolve(assets,"catalog.json");writeFileSync(catalog,'{"resources":[]}');
 const app=await createApplication(root,testDir("shared-write-db"),false,{libraryDir:library});
 const c=async(n:string,a:object={})=>(await app.call(n,a)).data as any;
 try{
  const entry={kind:"recipe",title:"源资料",summary:"共享原件"};
  const upload=(name:string,text:string)=>({role:"file",name,data_base64:Buffer.from(text).toString("base64")});
  const first=await c("saveDesignResource",{catalog:"design-assets",id:"source",expected:null,entry,files:[upload("guide.txt","original")]});
  const clone={...first.entry,id:"consumer",title:"引用资料"};
  writeFileSync(catalog,JSON.stringify({resources:[first.entry,clone]}));
  await expect(c("saveDesignResource",{catalog:"design-assets",id:"source",expected:first.entry,entry,
    files:[upload("unrelated.txt","new"),upload("guide.txt","overwrite")]})).rejects.toThrow("共享原件");
  expect(readFileSync(resolve(assets,"source/guide.txt"),"utf8")).toBe("original");
  expect(existsSync(resolve(assets,"source/unrelated.txt"))).toBe(false);
  await expect(c("saveDesignResource",{catalog:"design-assets",id:"collision",expected:null,entry,
    files:[upload("甲.txt","1"),upload("乙.txt","2")]})).rejects.toThrow("文件名重复");
 }finally{app.reader.raw.close();app.raw.close();}
});
