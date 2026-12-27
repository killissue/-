import {test,expect} from "bun:test";
import {resolve,join} from "node:path";
import {writeFileSync} from "node:fs";
import {testDir} from "../scripts/lib/test-work.mjs";
import {validatePaperSpecs,resolvePaperBakeSources} from "../integrations/paper-bake/sources.mjs";
const here=resolve(import.meta.dir,"../integrations/paper-bake");
const card={id:"firefly",width:72,height:40,feetY:null,anchors:{center:[36,20]}};
test("paper baked sources use same native default or strictly bounded custom specifications",async()=>{
 const original=await resolvePaperBakeSources([],here);
 expect(original.specs.map((c:any)=>c.id)).toEqual(["bookmark","return-tag","stand-card"]);
 const dir=testDir("custom-paper-source"),json=join(dir,"specs.json");
 writeFileSync(json,JSON.stringify([card]));
 const custom=await resolvePaperBakeSources([join(dir,"out"),"--specs",json],here);
 expect(custom.specs).toEqual([card]);expect(custom.cardDirectory).toBe(join(dir,"cards"));
 expect((await resolvePaperBakeSources([join(dir,"out"),"--cards",join(dir,"art"),"--specs",json],here)).cardDirectory).toBe(join(dir,"art"));
 await expect(resolvePaperBakeSources(["result","--cards",dir],here)).rejects.toThrow("同时");
 await expect(resolvePaperBakeSources(["result","--specs",json,"--specs",json],here)).rejects.toThrow("重复");
 for(const bad of [[card,card],[{...card,id:"../escape"}],[{...card,width:9000}],[{...card,feetY:41}],[{...card,anchors:{center:[80,20]}}],[{...card,extra:"unsafe"}]]){
  expect(()=>validatePaperSpecs(bad)).toThrow();
 }
});
