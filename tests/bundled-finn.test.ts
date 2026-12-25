import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import {expect,test} from "bun:test";
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {spawnSync} from "node:child_process";
import {createApplication} from "../runtime/application";
import {installBundledCapability} from "../runtime/bundled-capability";
import {FinnLight,FinnRhythm} from "../integrations/finn/finn.mjs";
const root=resolve(import.meta.dir,"..");
test("Finn standalone light and rhythm are discoverable, matching is structured and QHD remains manual",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"finn-registry-"));
 let app=await createApplication(root,dir,true);
 try{
 const call=async(name:string,args:Record<string,unknown>)=>(await app.call(name,args)).data as any;
 for(const q of ["Finn","kutzergast"])expect((await call("listCapabilities",{query:q})).capabilities.map((r:any)=>r.slug).sort()).toEqual(["finn-light-rhythm","finn-qhd"]);
 const rows=(await call("listCapabilities",{query:"QHD"})).capabilities;
 expect(rows).toHaveLength(1);expect(rows[0].status).toBe("registered-manual");
 const need=(key:string,effect:string,inputs:string[],output:string)=>({key,effect,subject:"光色",dimension:"2d",mode:"authored",outcome:"输出",inputs,output,priority:"required"});
 const r=await call("matchCapabilityNeeds",{needs:[need("light","ext:local-rim-light",["canvas-context","arc-geometry"],"canvas-draw"),need("qhd","ext:canvas-qhd-export",[],"mp4")]});
 expect(r.results[0].candidates[0]).toMatchObject({slug:"finn-light-rhythm",readiness:"check-local"});
 expect(r.results[1].candidates[0]).toMatchObject({slug:"finn-qhd",readiness:"needs-input"});
 await call("upsertCapability",{...rows[0],description:"本机修改保留"});
 app.reader.raw.close();app.raw.close();app=await createApplication(root,dir,true);
 expect((await call("listCapabilities",{query:"QHD"})).capabilities[0].description).toBe("本机修改保留");
 // Migration also keeps a registered manual entry when the archive itself is
 // unavailable. The doctor (not the registry) establishes install readiness.
 const fixture=join(dir,"fixture");mkdirSync(join(fixture,"scripts/capabilities"),{recursive:true});mkdirSync(join(fixture,"integrations/finn"),{recursive:true});
 for(const name of ["cli.mjs","render-qhd.cjs"])writeFileSync(join(fixture,"integrations/finn",name),"// test");
 writeFileSync(join(fixture,"scripts/capabilities/finn-qhd.json"),readFileSync(join(root,"scripts/capabilities/finn-qhd.json")));
 let installed=false;const marker=join(dir,"marker");mkdirSync(marker);
 await installBundledCapability("finn-qhd",fixture,marker,async(action)=>{
  if(action==="upsertCapability"){installed=true;return {data:{}}}return {data:{capabilities:[]}};
 });
 expect(installed).toBe(true);
 }finally{app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(dir,{recursive:true,force:true});}
});
test("Finn module works independently and preserves formula/state",()=>{
 expect(FinnRhythm.beat(0,120)).toEqual({travel:0,pulse:1});
 expect(FinnRhythm.beat(.5,120)).toEqual({travel:.5,pulse:1});
 expect(FinnRhythm.zoom(0)).toBe(1);expect(FinnRhythm.zoom(1)).toBeCloseTo(1.028,9);
 expect(FinnRhythm.zoom(.5)).toBe(FinnRhythm.zoom(.5));
 expect(()=>FinnRhythm.beat(0,0)).toThrow(/bpm/);
 let saves=0,restores=0;const stops:unknown[]=[];
 const ctx={save(){saves++},restore(){restores++},beginPath(){},arc(){},stroke(){},fillRect(){},createRadialGradient(){return {addColorStop(...args:unknown[]){stops.push(args)}}}};
 FinnLight.rim(ctx,0,0,5,0,1,2,"#FFFFFF");FinnLight.glow(ctx,0,0,5,"#ABCDEF99");
 expect(saves).toBe(2);expect(restores).toBe(2);expect(stops).toEqual([[0,"#ABCDEF99"],[1,"#ABCDEF00"]]);
 expect(()=>FinnLight.glow(ctx,0,0,5,"red")).toThrow(/#RRGGBB/);
});
test("Finn doctor and prepare verify source archives; new project does not overwrite old",()=>{
 const tmp=mkdtempSync(join(tmpdir(),"finn-prepare-"));const dest=join(tmp,"project");
 const cli=(...args:string[])=>spawnSync("node",[join(root,"integrations/finn/cli.mjs"),...args],{encoding:"utf8",cwd:root,timeout:15000});
 try{
  const d=cli("doctor");expect(d.status).toBe(0);expect(JSON.parse(d.stdout).archive_ready).toBe(true);
  const p=cli("prepare",dest);expect(p.status).toBe(0);const report=JSON.parse(p.stdout);
  expect(report.project.missing).toEqual([]);expect(report.project.ready).toBe(false);
  expect(existsSync(join(dest,"episode.js"))).toBe(true);expect(existsSync(join(dest,"finn.mjs"))).toBe(true);
  expect(cli("prepare",dest).status).not.toBe(0);
 }finally{rmSync(tmp,{recursive:true,force:true});}
},20000);

test("doctor reports truly missing and corrupt archives without creating a project",()=>{
 const tmp=mkdtempSync(join(tmpdir(),"finn-missing-"));const integration=join(tmp,"integrations/finn");
 const source=join(tmp,"library/guides/design-assets/kutzergast");
 mkdirSync(integration,{recursive:true});mkdirSync(source,{recursive:true});
 try{
  copyFileSync(join(root,"integrations/finn/cli.mjs"),join(integration,"cli.mjs"));
  symlinkSync(join(root,"node_modules"),join(tmp,"node_modules"),"junction");
  writeFileSync(join(source,"finn-light.zip"),"not the archived bytes");
  const cli=(...args:string[])=>spawnSync("node",[join(integration,"cli.mjs"),...args],{encoding:"utf8",cwd:tmp,timeout:15000});
  const d=cli("doctor");expect(d.status).toBe(0);const status=JSON.parse(d.stdout);
  expect(status.archive_ready).toBe(false);expect(status.archives.map((r:any)=>r.status)).toEqual(["missing","digest-mismatch"]);
  expect(status.edge1080_optional.required_for_qhd).toBe(false);
  const dest=join(tmp,"project");expect(cli("prepare",dest).status).not.toBe(0);expect(existsSync(dest)).toBe(false);
 }finally{rmSync(tmp,{recursive:true,force:true});}
},20000);
