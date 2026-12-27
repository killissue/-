import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {capabilityPathInput,findCapabilityPaths,type capabilityPathResult} from "../shared/capability-paths";
import {type CapabilityProvider,capabilityContractsSchema,capabilityMatchInput,matchCapabilityNeeds} from "../shared/capability-match";
import {z} from "zod";
import motion from "../scripts/capabilities/forma-motion.json";
import matter from "../scripts/capabilities/matter-js.json";
import svg from "../scripts/capabilities/forma-svg.json";
import forma from "../scripts/capabilities/forma-3d.json";
const providers=[motion,matter,svg,forma].map(p=>({...p,status:p.status as CapabilityProvider['status'],contracts:capabilityContractsSchema.parse(p.contracts)}));
const impact={key:"impact",subject:"玻璃罩",effect:"ext:impact-sync" as const,dimension:"2d" as const,mode:"authored" as const,output:"impact-track",outcome:"接触联动",inputs:["rigid-body-config"]};
const query=(goal:unknown,exclude:string[]=[])=>capabilityPathInput.parse({goal,exclude});
const direct=(goal:unknown,exclude:string[]=[])=>findCapabilityPaths(query(goal,exclude),providers);
test("four real production cases: link contact, report missing 3D and fiber contracts, use independent SVG",()=>{
 const result=direct(impact);expect(result.routes).toHaveLength(1);
 const route=result.routes[0]!;
 expect(route.plan.query.needs.map(n=>[n.effect,n.output])).toEqual([["contact-motion","contact-events"],["ext:impact-sync","impact-track"]]);
 expect(route.plan.choices.map(c=>c.slug)).toEqual(["matter-js","forma-motion"]);
 expect(route.plan.query.needs[1]?.inputs_from).toEqual([{need:route.plan.query.needs[0]!.key,format:"contact-events"}]);
 expect(route.checks).toMatchObject([{readiness:"check-install",wait_for:[]},{readiness:"check-local",wait_for:[route.plan.query.needs[0]!.key]}]);
 expect(route.status).toBe("needs-runtime-check");
 expect(direct({...impact,inputs:["contact-events"]}).routes[0]!.plan.choices.map(c=>c.slug)).toEqual(["forma-motion"]);
 expect(direct(impact,["matter-js"]).routes).toEqual([]);
 expect(direct(impact,["matter-js"]).issues).toContainEqual(expect.objectContaining({code:"MISSING_INPUT",format:"contact-events"}));
 expect(direct({...impact,subject:"锻铁",dimension:"3d"}).routes).toEqual([]);
 expect(direct({...impact,subject:"布料",effect:"persistent-deformation",mode:"simulation",dimension:"3d"}).issues[0]?.code).toBe("NO_CONTRACT");
 expect(direct({...impact,subject:"文字",effect:"caption-overlay",output:"svg",inputs:["caption-text"]}).routes[0]?.plan.choices[0]?.slug).toBe("forma-svg");
});
const make=(id:string,accepts:string[],produces:string[],effect='ext:synthetic')=>({id,effect,dimension:"2d",mode:"authored",accepts,produces,gives:id,applies_when:id,boundary:id,check:id});
const fake=(contracts:unknown)=>[{slug:"fixture",name:"fixture",version:"1",status:"wired" as const,contracts:capabilityContractsSchema.parse(contracts)}];
test("all ports required; shared exact dependency only once; no cycles, unsupported conversion or unbounded scan",()=>{
 const goal={...impact,effect:"ext:finish",output:"result",inputs:["seed"]};
 const c=[make("common",["seed"],["shared"]),make("a",["shared"],["left"]),make("b",["shared"],["right"]),make("final",["left","right"],["result"],"ext:finish")];
 const r=findCapabilityPaths(query(goal),fake(c));expect(r.routes).toHaveLength(1);expect(r.routes[0]!.plan.choices.map(ch=>ch.route)).toEqual(["common","a","b","final"]);
 const notes=r.routes[0]!.plan.query;expect(matchCapabilityNeeds(capabilityMatchInput.parse(notes),fake(c)).results.every(x=>x.gap===null)).toBe(true);
 expect(findCapabilityPaths(query(goal),fake([make("final",["result"],["result"],"ext:finish")])).issues[0]?.code).toBe("CYCLE");
 expect(findCapabilityPaths(query(goal),fake([...c.slice(0,3),make("final",["left","unknown"],["result"],"ext:finish")])).issues).toContainEqual(expect.objectContaining({code:"MISSING_INPUT",format:"unknown"}));
 const long=[make("one",["seed"],["a"]),make("two",["a"],["b"]),make("three",["b"],["c"]),make("four",["c"],["d"]),make("final",["d"],["result"],"ext:finish")];
 const limited=findCapabilityPaths(query(goal),fake(long));expect(limited.routes).toEqual([]);expect(limited.incomplete).toBe(true);expect(limited.issues.some(i=>i.code==="DEPTH_LIMIT")).toBe(true);
});
test("route enumeration is bounded and returns at most three, prioritizing fewer manual dependencies",()=>{
 const goal={...impact,effect:"ext:finish",output:"result",inputs:["seed"]};
 const many=Array.from({length:5},(_,i)=>make("candidate-"+i,["seed"],["result"],"ext:finish"));
 const limited=findCapabilityPaths(query(goal),fake(many));
 expect(limited.routes).toHaveLength(3);expect(limited.incomplete).toBe(true);
 const root=fake([make("final",["port"],["result"],"ext:finish")]);
 const producers=Array.from({length:110},(_,i)=>({slug:"producer-"+i,name:"fixture",version:"1",status:"wired" as const,
   contracts:capabilityContractsSchema.parse([make("port",["missing"],["port"])])}));
 const exhausted=findCapabilityPaths(query(goal),[...root,...producers]);
 expect(exhausted.routes).toEqual([]);expect(exhausted.expanded).toBe(100);
 expect(exhausted.incomplete).toBe(true);expect(exhausted.issues.some(i=>i.code==="SEARCH_LIMIT")).toBe(true);
});
test("real action uses only registered definitions and its result is accepted by the existing frozen run plan",async()=>{
 const root=resolve(import.meta.dir,"..");const app=await createApplication(root,testDir("path-action"),false);
 const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
 try{
   await call("upsertCapability",{...motion,wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});await call("upsertCapability",matter);
   const before=await call("listCapabilities",{});
   const result=await call("findCapabilityPaths",{goal:impact}) as z.output<typeof capabilityPathResult>;
   expect(result.routes).toHaveLength(1);expect(await call("listCapabilities",{})).toEqual(before);
   expect(result.routes[0]!.checks.find(c=>c.slug==="forma-motion")?.local_probe?.state).toBe("files-found");
   expect(result.routes[0]!.status).toBe("needs-runtime-check");
   const p=await call("createProject",{name:"落罩寻路",goal:"玻璃罩碰撞",script:"落罩后回弹"});
   await call("upsertScene",{project_id:p.id,slug:"cover",title:"落罩",intent:"接触联动",dur_frames:60});
   const run=await call("createRun",{project_id:p.id});
   await call("planRunSteps",{run_id:run.id,steps:[{key:"make",title:"制作",capability_plan:{...result.routes[0]!.plan,scene_id:"cover"}}]});
   const focus=await call("getRunFocus",{run_id:run.id,scene_id:"cover"});
   expect(focus.capability_matching.goals[0].choices.map((c:any)=>c.slug)).toEqual(["matter-js","forma-motion"]);
   expect(focus.capability_matching.goals[0].choices.every((c:any)=>c.usage===null)).toBe(true);
   const row=before.capabilities.find((c:any)=>c.slug==="matter-js");await call("upsertCapability",{...matter,id:row.id,contracts:[]});
   expect((await call("findCapabilityPaths",{goal:impact})).routes).toEqual([]);
 }finally{app.raw.close();}
},20000);
