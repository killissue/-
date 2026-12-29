import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { capabilityContractsSchema } from "../shared/capability-match";
import motion from "../scripts/capabilities/forma-motion.json";
import svg from "../scripts/capabilities/forma-svg.json";
import hardlight from "../scripts/capabilities/hardlight-news.json";
import typography from "../scripts/capabilities/director-video-typography.json";
import type { Actions } from "../server/src/actions";
import type { z } from "zod";
const root=resolve(import.meta.dir,"..");
type Registry=z.output<typeof Actions.listCapabilities.response>;
type PathResult=z.output<typeof Actions.findCapabilityPaths.response>;
const motionStock=capabilityContractsSchema.parse(motion.contracts.slice(0,3));
const svgStock=capabilityContractsSchema.parse(svg.contracts.slice(0,1));
const dust={key:"dust",subject:"现成落罩镜头",effect:"dust-emission",dimension:"2d",mode:"authored",
  output:"comparison-mp4",inputs:["shelter-shot-config"],outcome:"接地位置扬尘范围可变，输出无声对照。"};
const title={key:"title",subject:"平面大标题",effect:"planar-graphics",dimension:"2d",mode:"authored",
  output:"svg",inputs:["caption-text"],outcome:"在目标画幅输出可编辑 SVG 大标题。"};
const choices=(p:PathResult)=>p.routes.map(r=>r.plan.choices.map(c=>c.slug+"/"+c.route));

test("fresh registration supplies real typed paths and rather reports missing/incorrect physical inputs than promising them",async()=>{
 const app=await createApplication(root,testDir("capability-supply"),true);
 const call=async<T=any>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
 const path=(goal:unknown)=>call<PathResult>("findCapabilityPaths",{goal});
 try{
   const {capabilities}=await call<Registry>("listCapabilities");
   expect(capabilities.filter(c=>c.contracts?.length).map(c=>c.slug).sort()).toEqual([
     "aura-clash-ui","cinetic-fx","cinetic-review","cinetic-studio","director-revision-check","director-video-typography",
     "effectcraft","ffmpeg-editing","finn-light-rhythm","finn-qhd","forma-choreography","forma-motion","forma-route-paper-bake-2d",
     "forma-graphic-composition","forma-render-direction","forma-route-storybook-3d","forma-spatial-stage","forma-svg","forma-vfx-rain","glslify-paper-shader","hardlight-news","humanoid-rig-local","manim",
     "matter-js","modern-web-guidance","muse-file-distribution","preprocess-relation-graph","preprocess-story-progression","procedural-audio-synthesis","procedural-raster","rewrite-video-draft",
     "rhythm-metronome","roughjs","rule-adventure-draft","tone-js",
   ].sort());
   // Verified optional skills are registered but not declared an auto-executor.
   expect(capabilities.find(c=>c.slug==="director-video-typography")?.status).toBe("registered-manual");
   expect(choices(await path(dust))).toEqual([["forma-motion/shelter-dust-trial"]]);
   expect(choices(await path(title))).toContainEqual(["forma-svg/planar-title"]);
   const nativeWind={...title,key:"wind",inputs:["wind-title-document"],subject:"原生可编辑风吹标题"};
   expect(choices(await path(nativeWind))).toContainEqual(["forma-svg/wind-title-frame","forma-svg/vector-sketch-frame"]);
   expect(choices(await path({...dust,output:"particle-segments",inputs:["particle-path"]}))).toEqual([["forma-motion/dust-trajectories"]]);
   const missing=await path({...dust,inputs:["contact-events"]});
   expect(missing.routes).toEqual([]);expect(missing.issues).toContainEqual(expect.objectContaining({code:"MISSING_INPUT",format:"shelter-shot-config"}));
   for (const goal of [{...dust,dimension:"3d"},{...dust,mode:"simulation"},{...title,dimension:"3d"}]){
     const result=await path(goal);expect(result.routes).toEqual([]);expect(result.issues[0]?.code).toBe("INCOMPATIBLE");
   }
   expect((await path({...title,inputs:[]})).routes).toEqual([]);
   // Planning, lookup and local probe don't record use or install tools.
   expect(await call<Registry>("listCapabilities")).toEqual({capabilities});
 }finally{app.reader.raw.close();app.raw.close();}
},20000);

test("pre-existing stock arrays and null fallbacks gain supply read-only; explicit/local overrides, raw backups and frozen plan survive",async()=>{
 const dir=testDir("capability-supply-upgrade");
 let app=await createApplication(root,dir,false);
 const call=async<T=any>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
 const path=(goal:unknown)=>call<PathResult>("findCapabilityPaths",{goal});
 const raw=(slug:string)=>app.raw.query("select contracts_json from capabilities where slug=?").get(slug) as {contracts_json:string|null};
 try{
   // Legacy no-contract state (prior frozen gap); the current candidate set must
   // never mutate the saved plan, even when a subsequent default is supplied.
   const a=await call("upsertCapability",{...motion,contracts:[],wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
   const b=await call("upsertCapability",{...svg,contracts:[],wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
   const {contracts:_hardlight,...oldHardlight}=hardlight;
   await call("upsertCapability",oldHardlight);
   const {contracts:_type,...oldType}=typography;
   await call("upsertCapability",{...oldType,version:"custom-version"});
   const project=await call("createProject",{goal:"旧冻结落罩"});
   await call("upsertScene",{project_id:project.id,slug:"cover",title:"落罩",intent:"扬尘",dur_frames:60});
   const run=await call("createRun",{project_id:project.id});
   await call("planRunSteps",{run_id:run.id,steps:[{key:"make",title:"制作",capability_plan:{scene_id:"cover",query:{needs:[dust]},choices:[]}}]});
   const readFrozen=async()=>(await call("getRunFocus",{run_id:run.id,scene_id:"cover"})).capability_matching.goals[0];
   const frozen=await readFrozen();expect(frozen.results[0].gap).toBe("no-contract");
   await call("upsertCapability",{...motion,id:a.id,contracts:motionStock});
   await call("upsertCapability",{...svg,id:b.id,contracts:svgStock});
   const oldMotion=raw("forma-motion"),oldSvg=raw("forma-svg");
   app.reader.raw.close();app.raw.close();
   app=await createApplication(root,dir,false);
   expect(choices(await path(dust))).toEqual([["forma-motion/shelter-dust-trial"]]);
   expect(choices(await path(title))).toContainEqual(["forma-svg/planar-title"]);
   const list=await call<Registry>("listCapabilities");
   expect(list.capabilities.find(c=>c.id===a.id)?.contracts).toHaveLength(motion.contracts.length);
   expect(list.capabilities.find(c=>c.id===b.id)?.contracts).toHaveLength(svg.contracts.length);
   expect(list.capabilities.find(c=>c.slug==="hardlight-news")?.contracts).toHaveLength(hardlight.contracts.length);
   expect(list.capabilities.find(c=>c.slug==="director-video-typography")?.contracts).toBeUndefined();
   expect(raw("forma-motion")).toEqual(oldMotion);expect(raw("forma-svg")).toEqual(oldSvg);
   expect(raw("hardlight-news").contracts_json).toBeNull();
   const backup=JSON.parse((await call("exportAll",{include_logs:false})).json);
   expect(backup.capabilities.find((c:any)=>c.slug==="forma-motion").contracts).toEqual(motionStock);
   expect(backup.capabilities.find((c:any)=>c.slug==="forma-svg").contracts).toEqual(svgStock);
   expect(backup.capabilities.find((c:any)=>c.slug==="hardlight-news").contracts).toBeUndefined();
   expect(await readFrozen()).toEqual(frozen);

   // Exact default recognition is not a length or subset check.
   const altered=motionStock.map((c,i)=>i?c:{...c,gives:"用户改用自己的冲击偏移"});
   for(const override of [altered,motionStock.slice(0,2),motionStock.slice().reverse(),[]]){
     await call("upsertCapability",{...motion,id:a.id,contracts:override});
     expect((await path(dust)).routes).toEqual([]);
     expect((await call<Registry>("listCapabilities")).capabilities.find(c=>c.id===a.id)?.contracts).toEqual(override);
   }
   // A stale version or changed repository cannot inherit stock contracts.
   await call("upsertCapability",{...svg,id:b.id,repo_url:"https://example.invalid/other-svg",contracts:svgStock});
   expect((await path(title)).routes).toEqual([]);
   await call("upsertCapability",{...svg,id:b.id,version:"other-version",contracts:svgStock});
   expect((await path(title)).routes).toEqual([]);
   await call("upsertCapability",{...svg,id:b.id,contracts:svgStock});
   // A legacy ambiguous slug is neither silently selected nor augmented in
   // the public listing. Both raw records remain visible to resolve conflict.
   app.raw.query(`insert into capabilities(slug,name,description,version,repo_url,license,attribution,kind,interfaces_json,inputs,outputs,
     checks_json,triggers_json,contracts_json,status,notes,created_at,updated_at)
     select slug,name,description,version,repo_url,license,attribution,kind,interfaces_json,inputs,outputs,
     checks_json,triggers_json,contracts_json,status,notes,created_at,updated_at from capabilities where id=?`).run(b.id);
   const duplicates=(await call<Registry>("listCapabilities")).capabilities.filter(c=>c.slug==="forma-svg");
   expect(duplicates).toHaveLength(2);expect(duplicates.every(c=>c.contracts?.length===svgStock.length)).toBe(true);
   expect((await path(title)).routes).toEqual([]);
   await call("deleteCapability",{id:duplicates.find(c=>c.id!==b.id)!.id});
   expect(choices(await path(title))).toContainEqual(["forma-svg/planar-title"]);
   // A user-deleted row is never recreated by the read-time fallback.
   await call("deleteCapability",{id:b.id});expect((await path(title)).routes).toEqual([]);
   expect(await readFrozen()).toEqual(frozen);
 }finally{app.reader.raw.close();app.raw.close();}
},30000);
