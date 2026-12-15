import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { removeTestDirectory } from "./fixtures/remove-test-directory";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
const fixture=async()=>{
 const dir=testDir("audit-repair");
 const library=resolve(dir,"library");
 const assets=resolve(library,"guides/design-assets");
 const resource={id:"fixture",title:"回归用资源",summary:"测试附件",kind:"local",keywords:[],source:"",archive:"/guides/design-assets/fixture/asset.zip"};
 mkdirSync(resolve(assets,"fixture"),{recursive:true});
 const file=resolve(assets,"fixture/asset.zip");
 writeFileSync(file,"test");
 writeFileSync(resolve(assets,"catalog.json"),JSON.stringify({resources:[resource]}));
 const app=await createApplication(root,resolve(dir,"data"),false,{libraryDir:library});
 return {app,resource,file,close:async()=>{app.reader.raw.close();app.raw.close();await removeTestDirectory(dir);}};
};
type App = Awaited<ReturnType<typeof fixture>>["app"];
const call=async(app:App,name:string,args:Record<string,unknown>={})=>(await app.call(name,args)).data as any;
const skill={name:"测试",description:"",version:"",repo_url:"",license:"",attribution:"",kind:"skill",interfaces:[],inputs:"",outputs:"",checks:[],triggers:[],status:"registered-manual",notes:""};
const transition={version:1,id:"extra",name:"备份转场",duration_ms:300,instruction:"转入后段"};

test("backup matches favorites by skill slug and clears stale favorites and transitions on an empty or legacy restore",async()=>{
 const a=await fixture(), b=await fixture();
 try{
  // Corrupt the equivalence between the destination's numeric IDs and the source's slugs.
  const wanted=(await call(a.app,"upsertCapability",{...skill,slug:"wanted"})).id;
  const old=(await call(b.app,"upsertCapability",{...skill,slug:"old"})).id;
  expect(old).toBe(wanted);
  await call(b.app,"setLibraryFavorite",{kind:"capability",id:old,favorite:true});
  await call(a.app,"setLibraryFavorite",{kind:"capability",id:wanted,favorite:true});
  await call(a.app,"setLibraryFavorite",{kind:"resource",id:a.resource.id,favorite:true});
  const full=await call(a.app,"exportAll",{include_logs:false});
  await call(b.app,"importAll",{json:full.json});
  const ids=b.app.raw.query("SELECT id FROM capabilities WHERE slug='wanted'").get() as {id:number};
  expect(ids.id).not.toBe(old);
  const f=await call(b.app,"getLibraryFavorites");
  expect(f.capability_ids).toEqual([ids.id]);
  expect(f.resource_ids).toEqual([a.resource.id]);
  await call(b.app,"importScriptTransition",{resource:transition});
  await call(b.app,"setScriptTransitionFavorite",{id:transition.id,favorite:true});
  const {id:project_id}=await call(b.app,"createProject",{name:"测试",script:"甲段。\n\n乙段。",goal:""});
  const view=async()=>call(b.app,"getProjectTextReview",{project_id});
  const version_id=(await view()).version.id;
  await call(b.app,"changeScriptTransition",{project_id,version_id,operation:{kind:"place",left_start:0,right_start:5,resource_id:transition.id,expected:null}});
  const legacy=JSON.parse(full.json);
  delete legacy.libraryFavorites;
  delete legacy.scriptTransitionResources;
  delete legacy.scriptTransitionStats;
  await call(b.app,"importAll",{json:JSON.stringify(legacy)});
  const empty=await call(b.app,"getLibraryFavorites");
  expect(empty.capability_ids).toEqual([]);
  expect(empty.resource_ids).toEqual([]);
  expect((await view()).transition_resources.some((r:{id:string})=>r.id===transition.id)).toBe(false);
  const backup=JSON.parse((await call(b.app,"exportAll",{include_logs:false})).json);
  expect(backup.scriptTransitionResources).toEqual([]);
  expect(backup.scriptTransitionStats).toEqual([]);
 } finally {await Promise.all([a.close(), b.close()]);}
});

test("new task packs flag deleted attachments and keep previously frozen packs unchanged",async()=>{
 const f=await fixture(),a=f.app;
 try{
  const {id:project_id}=await call(a,"createProject",{name:"引用测试",script:"参考片段。\n\n收尾。",goal:""});
  const {version}=await call(a,"getProjectTextReview",{project_id});
  await call(a,"createTextReviewNote",{project_id,range:{version_id:version.id,start:0,end:4},references:{design_resource_ids:[f.resource.id]}});
  const {id}=await call(a,"createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id});
  const frozen=()=>a.raw.query("select task_pack_json from runs where id=?").get(id) as {task_pack_json:string};
  const previous=frozen();
  const meta={id:f.resource.id,title:f.resource.title};
  expect(JSON.parse(previous.task_pack_json).script_layout.references[0].design_resources).toEqual([meta]);
  await call(a,"deleteDesignResource",{catalog:"design-assets",id:f.resource.id,expected:f.resource,delete_files:true});
  expect(existsSync(f.file)).toBe(false);
  const pack=JSON.parse((await call(a,"buildTaskPack",{project_id})).json);
  expect(pack.script_layout.references[0]).toMatchObject({design_resources:[],unavailable_design_resources:[meta]});
  expect(frozen()).toEqual(previous);
 } finally {await f.close();}
});
