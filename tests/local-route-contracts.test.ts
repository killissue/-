import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {readdirSync,renameSync} from "node:fs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {Actions} from "../server/src/actions";
import type {z} from "zod";

const root=resolve(import.meta.dir,"..");
const guide={key:"guide",subject:"网页排版",dimension:"any",mode:"authored",effect:"ext:web-guide-lookup",
  outcome:"查找可用指南",inputs:["guide-query"],output:"guide-index"};
const delivery={...guide,key:"delivery",subject:"成片",effect:"ext:local-video-delivery",outcome:"本机交付",
  inputs:["mp4"],output:"local-video-ref"};

test("guide lookup and local delivery share planning without auto-writing or overriding user choices",async()=>{
  const dir=testDir("local-route-contracts"),deliverablesDir=resolve(dir,"delivery");
  const app=await createApplication(root,resolve(dir,"data"),true,{deliverablesDir});
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown)=>
    (await app.call(name,args)).data as z.output<(typeof Actions)[N]["response"]>;
  try{
    const lookup=await call("findCapabilityPaths",{goal:guide});
    expect(lookup.routes[0]?.checks[0]).toMatchObject({slug:"modern-web-guidance",local_probe:{state:"files-found"}});
    expect((await call("listGuides",{query:"animation"})).guides.length).toBeGreaterThan(0);
    expect((await call("listGuides",{query:"nonexistent-topic-987654"})).guides).toHaveLength(0);
    const local=await call("findCapabilityPaths",{goal:delivery});
    expect(local.routes[0]?.checks[0]).toMatchObject({slug:"muse-file-distribution",local_probe:{state:"files-found"}});
    const composed=await call("findCapabilityPaths",{goal:{...delivery,inputs:["mp4-segments"]}});
    expect(composed.routes[0]?.plan.choices.map(c=>c.route)).toEqual(["assemble-video","deliver-video"]);
    expect(readdirSync(deliverablesDir)).toEqual([]);
    renameSync(deliverablesDir,resolve(dir,"moved"));
    const missing=await call("findCapabilityPaths",{goal:delivery});
    expect(missing.routes[0]?.checks[0]?.local_probe?.state).toBe("missing");
    const items=(await call("listCapabilities",{})).capabilities;
    const localRecord=items.find(c=>c.slug==="muse-file-distribution")!;
    await call("upsertCapability",{...localRecord,contracts:[],wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
    expect((await call("findCapabilityPaths",{goal:delivery})).routes).toHaveLength(0);
    const knowledge=items.find(c=>c.slug==="modern-web-guidance")!;
    await call("upsertCapability",{...knowledge,contracts:undefined,version:"custom",wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
    expect((await call("findCapabilityPaths",{goal:guide})).routes).toHaveLength(0);
  }finally{app.reader.raw.close();app.raw.close();}
});

test("restoring a custom distribution service does not convert it to the local adapter",async()=>{
  const dir=testDir("custom-distribution");
  const app=await createApplication(root,resolve(dir,"data"),false,{deliverablesDir:resolve(dir,"out")});
  try{
    const {CHAIN_CAPABILITIES}=await import("../server/src/actions/lib/presets");
    const old=CHAIN_CAPABILITIES.find(row=>row.slug==="muse-file-distribution")!;
    await app.call("upsertCapability",{...old,version:"custom-2",notes:"自定义交付"});
    const backup=(await app.call("exportAll",{include_logs:false})).data as {json:string};
    await app.call("importAll",{json:backup.json});
    const result=(await app.call("listCapabilities",{query:old.slug})).data as z.output<typeof Actions.listCapabilities.response>;
    expect(result.capabilities[0]).toMatchObject({kind:old.kind,version:"custom-2",notes:"自定义交付"});
    expect(result.capabilities[0]?.contracts?.length??0).toBe(0);
  }finally{app.reader.raw.close();app.raw.close();}
});
