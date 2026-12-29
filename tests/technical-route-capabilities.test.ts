import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {capabilityCategoryOf} from "../shared/skill-kind";
import {TECHNICAL_ROUTE_CAPABILITIES} from "../server/src/actions/lib/presets";
import {capabilityContractSchema} from "../shared/capability-match";
const root=resolve(import.meta.dir,"..");
const three="forma-route-storybook-3d",paper="forma-route-paper-bake-2d", reference="forma-route-reference-toon-2d";
const close=(app:Awaited<ReturnType<typeof createApplication>>)=>{app.reader.raw.close();app.raw.close()};
test("route catalogue distinct from skills/functions, style references and families are valid",()=>{
 expect(capabilityCategoryOf("technical-route")).toBe("route");
 expect(capabilityCategoryOf("skill-pack")).toBe("skill");expect(capabilityCategoryOf("cli")).toBe("other");
 expect(TECHNICAL_ROUTE_CAPABILITIES.map(c=>c.slug)).toEqual([three,paper,reference]);
 const resources=new Set(JSON.parse(readFileSync(resolve(root,"library/guides/design-assets/catalog.json"),"utf8")).resources.map((r:{id:string})=>r.id));
 for(const item of TECHNICAL_ROUTE_CAPABILITIES){
  expect(item.kind).toBe("technical-route");expect(item.status).toBe("registered-manual");
  const main=item.contracts!.find(c=>c.effect==="ext:character-animation")!;
  expect(main.style_hints!.examples.some(x=>x.fit==="demonstrated")).toBe(true);
  expect(main.style_hints!.examples.some(x=>x.fit==="potential")).toBe(true);
  for(const style of main.style_hints!.examples){
   for(const r of style.resource_ids)expect(resources.has(r)).toBe(true);
   for(const ref of style.style_refs){const entry=JSON.parse(readFileSync(resolve(root,"library/design-systems",ref.system_id,"units",ref.id,"unit.json"),"utf8"));expect(entry.kind).toBe("style");}
  }
  expect(capabilityContractSchema.safeParse({...main,style_hints:{families:["无效类型"],examples:main.style_hints!.examples}}).success).toBe(false);
 }
});
test("actual app registers routes on clean and existing DB; planner connects 2D bake, distinguishes 3D, respects missing assets, preserves user edits and deletes",async()=>{
 const dir=testDir("registered-technical-routes");
 let app=await createApplication(root,dir,false);
 try { // Existing database containing a user function, before this upgrade.
  await app.call("upsertCapability",{slug:"my-function",name:"用户旧工具",description:"保留原件",version:"1",repo_url:"",license:"",attribution:"",kind:"cli",interfaces:[],inputs:"",outputs:"",checks:[],triggers:[],status:"registered-manual",notes:"原记录"});
 } finally{close(app)}
 app=await createApplication(root,dir,true);
 const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
 const all=()=>call("listCapabilities",{});
 const goal=(dimension:"2d"|"3d",inputs:string[])=>({key:"produce",subject:"角色故事镜头",effect:"ext:character-animation",dimension,mode:"authored",inputs,output:"mp4",outcome:"保留人物层级和原来的空间/平面关系"});
 const idsOf=(r:any)=>r.routes.flatMap((x:any)=>x.plan.choices.map((c:any)=>c.slug+"/"+c.route));
 try{
  const caps=(await all()).capabilities;
  const routeRows=caps.filter((c:any)=>c.kind==="technical-route");
  expect(routeRows.map((c:any)=>c.slug).sort()).toEqual([paper,three,reference].sort());
  expect(caps.find((c:any)=>c.slug==="my-function").description).toBe("保留原件");
  const s=await call("listCapabilities",{query:"纸面拼贴"});
  expect(s.capabilities.map((c:any)=>c.slug)).toContain(paper);
  const reference2d=await call("findCapabilityPaths",{goal:goal("2d",["reference-drawing-set","pose-shot-plan"])});
  expect(idsOf(reference2d)).toEqual([reference+"/character-animation-reference-2d"]);
  expect((await call("findCapabilityPaths",{goal:goal("2d",["pose-shot-plan"])})).routes).toEqual([]);
  expect((await call("findCapabilityPaths",{goal:goal("3d",["reference-drawing-set","pose-shot-plan"])})).routes).toEqual([]);
  const actual3d=await call("findCapabilityPaths",{goal:goal("3d",["story-stage-scene"])});
  expect(idsOf(actual3d)).toEqual([three+"/character-animation-3d"]);
  expect(actual3d.routes[0].checks[0].local_probe.state).toBe("files-found");
  const actual2d=await call("findCapabilityPaths",{goal:goal("2d",["paper-card-source","paper-card-spec","paper-shot-plan","paper-asset-set"])});
  expect(idsOf(actual2d)).toEqual([paper+"/bake-paper-cards",paper+"/character-animation-2d"]);
  expect(actual2d.routes[0].plan.query.needs.at(-1).inputs_from).toEqual([expect.objectContaining({format:"baked-paper-cards"})]);
  const missing=await call("findCapabilityPaths",{goal:goal("2d",["paper-card-source","paper-card-spec","paper-shot-plan"])});
  expect(missing.routes).toEqual([]);expect(missing.issues).toContainEqual(expect.objectContaining({code:"MISSING_INPUT",format:"paper-asset-set"}));
  const wrong=await call("findCapabilityPaths",{goal:goal("3d",["paper-card-source","paper-card-spec","paper-shot-plan","paper-asset-set"])});
  expect(wrong.routes).toEqual([]);
  const match=await call("matchCapabilityNeeds",{needs:[goal("3d",["story-stage-scene"])]});
  expect(match.results[0].candidates[0].contract.style_hints.families).toContain("插画图形");
  expect(match.results[0].candidates[0].slug).toBe(three);
  // Actual frozen run: the generated composition path survives existing plan validation.
  const project=await call("createProject",{name:"纸卡测试",goal:"纸片",script:"纸片移动，有明确结果。"});
  await call("upsertScene",{project_id:project.id,slug:"shot",title:"纸片",intent:"纸片移动",dur_frames:24});
  const run=await call("createRun",{project_id:project.id,title:"技术路线"});
  const plan={...actual2d.routes[0].plan,scene_id:"shot"};
  await call("planRunSteps",{run_id:run.id,steps:[{key:"produce",title:"二维路线",capability_plan:plan}]});
  const focus=await call("getRunFocus",{run_id:run.id,scene_id:"shot"});
  expect(focus.capability_matching.goals[0].choices.map((c:any)=>c.slug)).toEqual([paper,paper]);
  const paperRow=routeRows.find((c:any)=>c.slug===paper);
  await call("upsertCapability",{...paperRow,description:"用户本地自定义路线说明",status:"registered-manual"});
  await call("deleteCapability",{id:routeRows.find((c:any)=>c.slug===three).id});
  await call("deleteCapability",{id:routeRows.find((c:any)=>c.slug===reference).id});
 }finally{close(app)}
 app=await createApplication(root,dir,true);
 try{
  const caps=(await all()).capabilities;
  expect(caps.filter((c:any)=>c.slug===paper)).toHaveLength(1);
  expect(caps.find((c:any)=>c.slug===paper).description).toBe("用户本地自定义路线说明");
  expect(caps.some((c:any)=>c.slug===three)).toBe(false);
  expect(caps.some((c:any)=>c.slug===reference)).toBe(false);
 }finally{close(app)}
},30000);
