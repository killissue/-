import {expect,test} from "bun:test";
import {readFileSync,existsSync} from "node:fs";
import {box,cylinder,measure,motionAt,partAt,renderBlueprint} from "../library/guides/design-assets/code-animation-l36/drafting.mjs";
import {lamp,filter} from "../library/guides/design-assets/code-animation-l36/examples.mjs";
import {searchResources} from "../scripts/ai-search.mjs";
test("drafting uses model dimensions and is time rather than frame based",()=>{
  expect(measure([0,0,0],[3,4,12])).toBe(13);
  expect(motionAt(3.4).explode).toBeCloseTo(1);
  expect(motionAt(5.5).explode).toBeCloseTo(0);
  expect(motionAt(4,{explodeStart:3,explodeDuration:1,returnStart:5}).explode).toBeCloseTo(1);
  expect(()=>motionAt(1,{drawDuration:0})).toThrow();
  expect(renderBlueprint(lamp,24/24)).toBe(renderBlueprint(lamp,30/30));
  const base=lamp.parts[0]!, original=JSON.stringify(base.vertices);
  expect(partAt(base,1)[0]![2]).toBe(base.vertices[0]![2]-18);
  expect(JSON.stringify(base.vertices)).toBe(original);
});
test("same renderer works on a distinct model and portrait; bad geometry is rejected",()=>{
  for(const [scene,mm] of [[lamp,130],[filter,90]] as const){
    for(const [width,height] of [[1280,720],[720,1280]]){
      const a=renderBlueprint(scene,1,{width,height}),b=renderBlueprint(scene,3.6,{width,height}),c=renderBlueprint(scene,5.8,{width,height});
      expect(a).not.toBe(b);expect(b).not.toBe(c);expect(b).toContain(mm+" mm");expect(b).not.toMatch(/(?:NaN|Infinity)/);
      expect(b).toContain("FIG. 02 / EXPLODED");
      const view=b.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/)!;
      const W=Number(view[1]), H=Number(view[2]);
      for(const m of b.matchAll(/\b(?:x|y|cx|cy)="(-?[0-9.]+)"/g)){
        const n=Number(m[1]);
        expect(n).toBeGreaterThanOrEqual(-1);
        expect(n).toBeLessThanOrEqual(Math.max(W,H)+1);
      }
    }
  }
  expect(()=>box("x","bad",[0,0,0],[1,-1,2])).toThrow();
  expect(()=>cylinder("x","bad",[0,0],-1,0,1)).toThrow();
  expect(()=>renderBlueprint({...lamp,parts:[lamp.parts[0],lamp.parts[0]]},3)).toThrow();
});
test("each existing blueprint card identifies the same optional working source",()=>{
  const c=JSON.parse(readFileSync("library/guides/design-assets/catalog.json","utf8")).resources;
  for(const key of ["k29","l36","x17"]){
    const id="code-animation-"+key, item=c.find((r:any)=>r.id===id);
    expect(searchResources(c,id,10).results.some((r:any)=>r.id===id)).toBe(true);
    for(const f of item.files)expect(existsSync("library"+f.ref)).toBe(true);
    expect(item.files.some((f:any)=>f.ref.endsWith("/drafting.mjs"))).toBe(true);
  }
});
