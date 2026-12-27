import {expect,test} from "bun:test";
import {readFileSync,mkdtempSync,writeFileSync,existsSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {parsePlan,expectedFrames} from "../integrations/manim/plan.mjs";
import {capabilityContractSchema} from "../shared/capability-match";
const root=resolve(import.meta.dir,"..");
const sample=JSON.parse(readFileSync(join(root,"integrations/manim/example-plan.json"),"utf8"));
function plan(x:unknown){return parsePlan(Buffer.from(JSON.stringify(x)))}
test("Manim plan validates real bounded shape and exact duration budget",()=>{
 const result=plan(sample);
 expect(result.axes.show).toBe(true);
 expect(result.objects.map((o:{kind:string})=>o.kind)).toEqual(["polynomial","point","label","segment","label","circle"]);
 expect(expectedFrames(result)).toBe(140);
 expect(plan({...sample,quality:"standard"}).quality).toBe("standard");
});
test("Manim rejects raw code, unknown keys, non-finite or out-of-range primitives, repeated vertices, long plans",()=>{
 for(const value of [
  {...sample,python:"import os"}, {...sample,objects:[{kind:"script",text:"import os"}]},
  {...sample,objects:[{kind:"label",at:[0,0],text:"line\nbreak"}]},
  {...sample,objects:[{kind:"point",at:[Infinity,0]}]},
  {...sample,objects:[{kind:"point",at:[99,0]}]},
  {...sample,objects:[{kind:"line",from:[0,0],to:[1,2]}]},
  {...sample,objects:[{kind:"segment",from:[0,0],to:[0,0]}]},
  {...sample,objects:[{kind:"polygon",points:[[0,0],[1,0],[0,0]]}]},
  {...sample,objects:[{kind:"polynomial",coefficients:[0,0,100],domain:[-1,3]}]},
  {...sample,objects:[{kind:"circle",center:[0,0],radius:20}]},
  {...sample,objects:Array(24).fill({kind:"point",at:[0,0],revealFrames:200})},
 ])expect(()=>plan(value)).toThrow();
 expect(()=>parsePlan(Buffer.alloc(65537))).toThrow();
});
test("Manim registration matches declarative plan inputs and genuine media outputs",()=>{
 const d=JSON.parse(readFileSync(join(root,"scripts/capabilities/manim.json"),"utf8"));
 expect(d.status).toBe("registered-manual");
 expect(d.version).toBe("0.22.1");
 const c=capabilityContractSchema.parse(d.contracts[0]);
 expect(c.id).toBe("render-math-scene");
 expect(c.accepts).toEqual(["manim-scene-plan"]);
 expect(c.produces).toEqual(["mp4","png"]);
});
test("Manim probe stays unready without an actual executable, invalid plan fails before output creation",()=>{
 const dir=mkdtempSync(join(tmpdir(),"forma-manim-test-"));
 try{
   const executable=process.execPath;
   const cli=join(root,"integrations/manim/cli.mjs");
   const env={...process.env,FORMA_MANIM_BIN:join(dir,"does-not-exist")};
   const p=spawnSync(executable,[cli,"probe"],{cwd:root,env,encoding:"utf8",timeout:20000});
   expect(p.status).toBe(0);
   const result=JSON.parse(p.stdout);
   expect(result.ready).toBe(false);
   expect(result.version).toBeNull();
   const file=join(dir,"bad.json"),out=join(dir,"output");
   writeFileSync(file,JSON.stringify({...sample,python:"__import__('os').system('ignored')"}));
   const r=spawnSync(executable,[cli,"render","--input",file,"--output",out],{cwd:root,env,encoding:"utf8",timeout:20000});
   expect(r.status).not.toBe(0);
   expect(existsSync(out)).toBe(false);
 }finally{rmSync(dir,{recursive:true,force:true})}
},30000);

// Explicit optional integration: no install/network in the default test suite.
test.skipIf(process.env.FORMA_MANIM_TEST_RENDER!=="1")("real optional Manim renders exact 140 frames, independent still, and refuses overwrite",()=>{
 const dir=mkdtempSync(join(tmpdir(),"forma-manim-real-"));
 try{
  const executable=process.execPath,cli=join(root,"integrations/manim/cli.mjs"),input=join(root,"integrations/manim/example-plan.json"),output=join(dir,"render");
  const r=spawnSync(executable,[cli,"render","--input",input,"--output",output],{cwd:root,encoding:"utf8",timeout:180000});
  expect(r.status).toBe(0);
  const evidence=JSON.parse(readFileSync(join(output,"evidence.json"),"utf8"));
  expect(evidence.ok).toBe(true);expect(evidence.output.video.frames).toBe(140);
  expect(evidence.output.video.decodeVerified).toBe(true);expect(evidence.output.still.decodeVerified).toBe(true);
  for(const slot of ["video","still"]){
   const artifact=evidence.output[slot],hash=createHash("sha256").update(readFileSync(join(output,artifact.file))).digest("hex");
   expect(hash).toBe(artifact.sha256);
  }
  const old=readFileSync(join(output,"evidence.json"),"utf8");
  const again=spawnSync(executable,[cli,"render","--input",input,"--output",output],{cwd:root,encoding:"utf8",timeout:30000});
  expect(again.status).not.toBe(0);expect(readFileSync(join(output,"evidence.json"),"utf8")).toBe(old);
 }finally{rmSync(dir,{recursive:true,force:true})}
},220000);
