import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { searchResources } from "../scripts/ai-search.mjs";

const root=resolve(import.meta.dir,"..");
const resources=JSON.parse(readFileSync(resolve(root,"library/guides/design-assets/catalog.json"),"utf8")).resources;
const ids=(rows:{ref?:string;id?:string}[])=>rows.map(row=>row.ref??row.id);

test("real catalogue: favorite ranking happens before the limit, preserves direct lookup and never manufactures matches",()=>{
  const query="纸艺 纸片 拼贴";
  const before=searchResources(resources,query,100);
  const saved=before.results.findIndex((row:any)=>row.id==="code-animation-x9");
  expect(saved).toBeGreaterThan(2);
  const fave=new Set(["code-animation-x9","code-animation-l59"]);
  const after=searchResources(resources,query,3,undefined,(r:any)=>fave.has(r.id));
  expect(after.results[0]).toMatchObject({id:"code-animation-x9",favorite:true});
  expect(after.total).toBe(before.total);
  expect(ids(after.results)).not.toContain("code-animation-l59");
  expect(searchResources(resources,"code-animation-e2",1,undefined,()=>true).results[0]?.id).toBe("code-animation-e2");
  expect(searchResources(resources,query,3)).toEqual(searchResources(resources,query,3,undefined,()=>false));
});

test("real Forma actions: classified favorites update instantly across creation, diffusion, semantic and resource searches; selected ref is not replaced",async()=>{
 const app=await createApplication(root,testDir("style-favorites-real"),false);
 try {
  const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
  const create=()=>call("createProject",{goal:"纸片",keyword_hints:false});
  const before=await create();
  const initial=ids(before.style_candidates);
  expect(initial.slice(0,2)).toEqual(["styles/paper-collage","styles/paper-layers"]);
  const favorite=(id:string,value=true)=>call("setLibraryFavorite",{kind:"resource",id,favorite:value});
  await favorite("code-animation-e2");
  await favorite("code-animation-l59");
  const after=await create();
  expect(after.style_candidates[0]).toMatchObject({ref:"styles/paper-layers",favorite:true,favorite_resource_id:"code-animation-e2"});
  expect(ids(after.style_candidates)).toContain("styles/paper-collage");
  expect(ids(after.style_candidates)).not.toContain("styles/glass-studio");
  const diffusion=()=>call("getProjectDiffusion",{project_id:after.id});
  expect((await diffusion()).style_options.candidates[0]).toMatchObject({ref:"styles/paper-layers",favorite:true});
  await call("updateProjectDiffusion",{project_id:after.id,expected_revision:0,fields:{style:{status:"filled",value:"纸片"}}});
  const recommendation=await call("recommendForProject",{project_id:after.id});
  expect(recommendation.styles[0]).toMatchObject({id:"styles/paper-layers",favorite:true});
  const keywords=()=>call("inspectResourceKeywords",{project_id:after.id,goal:"纸片",terms:["剪纸","纸片"],scopes:["resource","unit"],limit:2,candidate_limit:1});
  const result=await keywords();
  expect(result.style_semantic[0]).toMatchObject({ref:"styles/paper-layers",favorite:true});
  expect(result.search[0].results[0]).toMatchObject({ref:"code-animation-e2",favorite:true});
  const exact=await call("inspectResourceKeywords",{project_id:after.id,terms:["code-animation-k20"],scopes:["resource"],limit:1,candidate_limit:1});
  expect(exact.search[0].results[0].ref).toBe("code-animation-k20");
  const chosen=await call("updateProjectDiffusion",{project_id:after.id,expected_revision:1,fields:{style:{status:"filled",value:"纸片",ref:"styles/paper-collage"}}});
  expect(chosen.style_options.candidates[0].ref).toBe("styles/paper-collage");
  expect((await call("recommendForProject",{project_id:after.id})).styles[0].id).toBe("styles/paper-collage");
  const direct=await call("createProject",{goal:"纸面拼贴",keyword_hints:false});
  expect(direct.style_candidates[0].ref).toBe("styles/paper-collage");
  await favorite("code-animation-e2",false);
  expect(ids((await create()).style_candidates)).toEqual(initial);
  expect((await keywords()).search[0].results.some((r:any)=>r.favorite)).toBe(false);
  expect(await call("getDesignResourceUsage")).toEqual({counts:{}});
  expect((await diffusion()).snapshot.fields.style.ref).toBe("styles/paper-collage");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("run handoff only prioritizes matched resources, and a selected style link works without repeating its keywords",async()=>{
 const app=await createApplication(root,testDir("style-favorite-run"),false);
 try {
  const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
  const p=await call("createProject",{goal:"剪纸层叠 纸片 拼贴 纸艺",keyword_hints:false});
  const run=await call("createRun",{project_id:p.id,scene_skip_reason:"收藏推荐测试"});
  expect(run.resource_push[0].ref).toBe("resource:code-animation-e2");
  await call("planRunSteps",{run_id:run.id,steps:[{key:"preview",title:"视觉 剪纸层叠 纸片 拼贴 纸艺"}]});
  await call("setLibraryFavorite",{kind:"resource",id:"code-animation-k20",favorite:true});
  await call("setLibraryFavorite",{kind:"resource",id:"code-animation-l59",favorite:true});
  const claim=await call("claimRun",{run_id:run.id,claimed_by:"test",keyword_hints:false});
  expect(claim.resource_push[0]).toMatchObject({ref:"resource:code-animation-k20",state:"pending",reason:expect.stringContaining("收藏优先")});
  expect(ids(claim.resource_push)).toContain("resource:code-animation-e2");
  expect(ids(claim.resource_push)).not.toContain("resource:code-animation-l59");
  const linked=await call("createProject",{goal:"一只狐狸回家",keyword_hints:false});
  await call("updateProjectDiffusion",{project_id:linked.id,expected_revision:0,fields:{style:{status:"filled",value:"温柔手作",ref:"styles/paper-layers"}}});
  const linkedRun=await call("createRun",{project_id:linked.id,scene_skip_reason:"明确风格参考测试"});
  expect(linkedRun.resource_push.some((r:any)=>r.ref==="resource:code-animation-k20"&&r.state==="pending")).toBe(true);
  expect(await call("getDesignResourceUsage")).toEqual({counts:{}});
 }finally{app.reader.raw.close();app.raw.close();}
});

test("a scene's explicit style ref is frozen; only actual changes trigger planning drift",async()=>{
 const app=await createApplication(root,testDir("style-favorite-drift"),false);
 try {
  const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
  const p=await call("createProject",{goal:"独立试样",keyword_hints:false});
  const scene=await call("upsertScene",{project_id:p.id,slug:"shot",intent:"观察",dur_frames:30});
  const r=await call("createRun",{project_id:p.id});
  const planning=()=>call("getRunBrief",{run_id:r.id});
  expect((await planning()).planning.changed).toBeUndefined();
  await call("setLibraryFavorite",{kind:"resource",id:"code-animation-e2",favorite:true});
  expect((await planning()).planning.changed).toBeUndefined();
  await call("upsertScene",{project_id:p.id,id:scene.id,style_ref:"styles/paper-layers"});
  expect((await planning()).planning.changed).toBe(true);
  await call("upsertScene",{project_id:p.id,id:scene.id,style_ref:""});
  expect((await planning()).planning.changed).toBeUndefined();
 }finally{app.reader.raw.close();app.raw.close();}
});
