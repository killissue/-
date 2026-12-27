import {test,expect} from "bun:test";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {resolve} from "node:path";
import rough from "./fixtures/creative-tool-legacy/roughjs.json";
import manim from "./fixtures/creative-tool-legacy/manim.json";
import effectcraft from "./fixtures/creative-tool-legacy/effectcraft.json";
const root=resolve(import.meta.dir,"..");
const close=(app:Awaited<ReturnType<typeof createApplication>>)=>{app.reader.raw.close();app.raw.close()};
const goal=(effect:string,inputs:string[],output:string)=>({key:"make",subject:"真实创作目标",effect,dimension:"2d",mode:"authored",inputs,output,outcome:"使用已验证工具执行对应功能"});
test("fresh app registers three tools and routes typed effect, with missing inputs explicitly rejected",async()=>{
 const app=await createApplication(root,testDir("creative-tools-fresh"),true);
 try{
  const call=async(n:string,args:unknown={})=>(await app.call(n,args)).data as any;
  const caps=(await call("listCapabilities")).capabilities;
  for(const slug of ["roughjs","manim","effectcraft"])expect(caps.filter((c:any)=>c.slug===slug)).toHaveLength(1);
  for(const [g,slug] of [[goal("planar-graphics",["native-sketch-shape","rough-style"],"svg"),"roughjs"],[goal("ext:math-animation",["manim-scene-plan"],"mp4"),"manim"],[goal("ext:editable-motion-composition",["effectcraft-composition-plan"],"effectcraft-project"),"effectcraft"]] as const){
    const result=await call("findCapabilityPaths",{goal:g});
    expect(result.routes.some((r:any)=>r.plan.choices.some((c:any)=>c.slug===slug))).toBe(true);
    const selected=result.routes.find((r:any)=>r.plan.choices.some((c:any)=>c.slug===slug));
    expect(selected.checks[0].local_probe.detail.length).toBeGreaterThan(0);
    expect((await call("findCapabilityPaths",{goal:{...g,inputs:[]}})).routes).toEqual([]);
  }
 }finally{close(app)}
},30000);
test("upgrades only byte-equivalent old stock, preserving customised record, IDs and explicit deletion",async()=>{
 const dir=testDir("creative-tools-stock");let app=await createApplication(root,dir,false);
 let oldRough:number,oldManim:number,oldEffect:number;
 try{
  oldRough=((await app.call("upsertCapability",rough)).data as any).id;
  oldManim=((await app.call("upsertCapability",manim)).data as any).id;
  oldEffect=((await app.call("upsertCapability",{...effectcraft,notes:"用户自己的工具说明"})).data as any).id;
 }finally{close(app)}
 app=await createApplication(root,dir,true);
 try{
  const caps=((await app.call("listCapabilities",{})).data as any).capabilities;
  expect(caps.find((r:any)=>r.slug==="roughjs")).toMatchObject({id:oldRough!,version:"4.6.6",status:"wired"});
  expect(caps.find((r:any)=>r.slug==="manim")).toMatchObject({id:oldManim!,version:"0.22.1",status:"registered-manual"});
  expect(caps.find((r:any)=>r.slug==="effectcraft")).toMatchObject({id:oldEffect!,notes:"用户自己的工具说明",version:effectcraft.version});
  await app.call("deleteCapability",{id:oldManim!});
 }finally{close(app)}
 app=await createApplication(root,dir,true);
 try{expect(((await app.call("listCapabilities",{})).data as any).capabilities.some((x:any)=>x.slug==="manim")).toBe(false)}finally{close(app)}
},30000);
