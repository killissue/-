import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {existsSync,readFileSync} from "node:fs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {creativeAdapterIndex,creativeAdapterSlugs} from "../shared/creative-adapter-index";
import {capabilityContractsSchema} from "../shared/capability-match";
test("all 21 remaining manual capabilities are independently registered and typed, with no forced renderer or installation",async()=>{
 expect(creativeAdapterSlugs).toHaveLength(21);
 const root=resolve(import.meta.dir,"..");
 const app=await createApplication(root,testDir("creative-22"),true);
 try{
  const call=async(n:string,args:unknown={})=>(await app.call(n,args)).data as any;
  const list=(await call("listCapabilities")).capabilities;
  expect(list.some((c:any)=>c.slug==="the-master-prompt")).toBe(false);
  expect(list.some((c:any)=>c.slug==="aura-clash-ui")).toBe(true);
  for(const slug of creativeAdapterSlugs){
   for(const f of creativeAdapterIndex[slug].files)expect(existsSync(resolve(root,f))).toBe(true);
   const m=JSON.parse(readFileSync(resolve(root,"scripts/capabilities",slug+".json"),"utf8"));
   const contracts=capabilityContractsSchema.parse(m.contracts);
   expect(contracts.length).toBeGreaterThan(0);
   const rows=list.filter((c:any)=>c.slug===slug);expect(rows).toHaveLength(1);
   const row=rows[0];expect(row.status).toBe(slug==="roughjs"?"wired":"registered-manual");
   expect(row.contracts).toEqual(contracts);
   const c=contracts[0]!;
   const needs=[{key:"test",subject:"真实可用功能",effect:c.effect,dimension:c.dimension,mode:c.mode,inputs:c.accepts,output:c.produces[0],outcome:"依契约验证输入输出"}];
   const match=await call("matchCapabilityNeeds",{needs});
   expect(match.results[0].candidates.some((r:any)=>r.slug===slug&&r.contract.id===c.id)).toBe(true);
  }
 }finally{app.reader.raw.close();app.raw.close()}
},60000);
