import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {capabilityContractsSchema} from "../shared/capability-match";
import manifest from "../scripts/capabilities/forma-choreography.json";
const root=resolve(import.meta.dir,"..");
const goal={key:"film",subject:"作者编排的二维影片",effect:"ext:motion-graphics-film",dimension:"2d",mode:"authored",output:"mp4",inputs:["analytic-scene","motion-render-spec"],outcome:"真实输出可编辑场景的完整短片"};
test("complete motion film route: actual inputs required; old stock extends read-only, explicit override and frozen receipt stay intact",async()=>{
 const dir=testDir("motion-film-supply");
 const app=await createApplication(root,dir,true);
 const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
 const stock=capabilityContractsSchema.parse(manifest.contracts.slice(0,6));
 const match=async(inputs=goal.inputs)=>(await call("matchCapabilityNeeds",{needs:[{...goal,inputs}]})).results[0];
 try{
  const row=(await call("listCapabilities",{query:manifest.slug})).capabilities.find((c:any)=>c.slug===manifest.slug);
  expect((await match([])).gap).toBe("needs-input");
  expect((await match(["analytic-scene"])).candidates[0].missing_inputs).toEqual(["motion-render-spec"]);
  expect((await match()).candidates[0]).toMatchObject({slug:manifest.slug,contract:{id:"render-authored-motion-film"}});
  expect((await call("findCapabilityPaths",{goal})).routes.some((r:any)=>r.plan.choices.some((c:any)=>c.route==="render-authored-motion-film"))).toBe(true);
  await call("upsertCapability",{...manifest,id:row.id,contracts:stock});
  const raw=app.raw.query("SELECT contracts_json FROM capabilities WHERE id=?").get(row.id);
  expect((await match()).candidates).toHaveLength(1);
  expect(app.raw.query("SELECT contracts_json FROM capabilities WHERE id=?").get(row.id)).toEqual(raw);
  expect(JSON.parse((await call("exportAll")).json).capabilities.find((c:any)=>c.slug===manifest.slug).contracts).toEqual(stock);
  await call("upsertCapability",{...manifest,id:row.id,contracts:[]});
  expect((await match()).gap).toBe("no-contract");
 } finally{app.reader.raw.close();app.raw.close();}
});
