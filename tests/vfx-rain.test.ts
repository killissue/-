import {expect,test} from "bun:test";
import {compileRain,projectRainToPaper} from "../shared/vfx/rain";
import {createRainLineLayer} from "../client/src/story-stage/vfx-rain-adapter";
import sample from "../examples/vfx-rain-baseline/rain.json";
test("rain uses one deterministic absolute clock; finite emission and one analytic contact per particle",()=>{
 const a=compileRain(sample),b=compileRain(sample);
 expect(a.at(0)).toEqual([]);expect(a.at(143)).toEqual([]);
 const samples=Array.from({length:a.frames},(_,i)=>a.at(i));
 for(const i of [90,12,63,2,143,42,90])expect(b.at(i)).toEqual(samples[i]!);
 expect(new Set(a.contacts.map(x=>x.id)).size).toBe(sample.count);
 for(const c of a.contacts){
  expect(c.position.y).toBeCloseTo(sample.floorY,9);
  expect(c.frame).toBe(Math.ceil(c.exactFrame));
  expect(a.at(c.frame).some(p=>p.id===c.id)).toBe(false);
 }
 for(const frame of samples)for(const d of frame){expect(d.head.y).toBeGreaterThanOrEqual(0);expect(d.tail.y).toBeGreaterThanOrEqual(d.head.y)}
 expect(()=>a.at(144)).toThrow();expect(()=>compileRain({...sample,end:0})).toThrow();expect(()=>compileRain({...sample,floorY:4})).toThrow();
});
test("paper projection and actual Three geometry consume identical drop ids and count",()=>{
 const a=compileRain(sample),layer=createRainLineLayer(sample.count);
 const f=a.at(60),paper=projectRainToPaper(f,{origin:[200,400],pixelsPerUnit:50,depthShear:[.1,.12]});
 expect(paper.map(x=>x.id)).toEqual(f.map(x=>x.id));
 layer.update(f);expect(layer.object.geometry.drawRange.count).toBe(f.length*2);
 const p=layer.object.geometry.getAttribute("position");
 expect(p.getX(1)).toBeCloseTo(f[0]!.head.x,5);expect(p.getY(1)).toBeCloseTo(f[0]!.head.y,5);expect(p.getZ(1)).toBeCloseTo(f[0]!.head.z,5);
 layer.update(a.at(0));expect(layer.object.geometry.drawRange.count).toBe(0);layer.dispose();
});

import {readFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {loadDesignRegistry} from "../server/src/design-registry";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
test("existing VFX system becomes independent domain without moving original skill, and new capabilities find real typed links",async()=>{
 const root=resolve(import.meta.dir,".."),reg=loadDesignRegistry();
 expect(reg.issues).toEqual([]);
 const sys=reg.systems.find(x=>x.id==="video-vfx")!;
 expect(sys.name).toBe("特效与画面合成");expect(sys.extends).toEqual(["core"]);
 expect(reg.systems.some(x=>x.id==="skeletal-motion")).toBe(true);
 const u=reg.units.filter(x=>x.system_id==="video-vfx");
 expect(u.find(x=>x.manifest.id==="skills/video-vfx-builder")?.manifest.status).toBe("candidate");
 expect(u.length).toBe(11);
 for(const unit of u){expect(existsSync(resolve(root,unit.manifest.runtime!.entry!))).toBe(true);}
 for(const unit of u){
  for(const link of (unit.manifest.body?.capability_refs??[]) as string[]){
   const [slug,id]=link.split("/");
   const cap=JSON.parse(readFileSync(resolve(root,"scripts/capabilities",slug+".json"),"utf8"));
   expect(cap.contracts.some((c:{id:string})=>c.id===id)).toBe(true);
  }
 }
 const app=await createApplication(root,testDir("vfx-system"),true);
 try{
  const call=async(n:string,args:unknown={})=>(await app.call(n,args)).data as any;
  const caps=(await call("listCapabilities")).capabilities;
  expect(caps.filter((c:any)=>c.slug==="forma-vfx-rain")).toHaveLength(1);
  const goal=(dimension:string,inputs:string[],output:string)=>({key:"rain",subject:"同一场雨",effect:"ext:rain-render-layer",dimension,mode:"authored",inputs,output,outcome:"使用共享事件与指定适配器"});
  const p=(await call("findCapabilityPaths",{goal:goal("2d",["rain-plan","paper-projection"],"paper-rain-segments")}));
  expect(p.routes[0].plan.choices.map((c:any)=>c.route)).toEqual(["sample-rain","paper-rain"]);
  const q=(await call("findCapabilityPaths",{goal:goal("3d",["rain-plan","three-scene"],"three-rain-geometry")}));
  expect(q.routes[0].plan.choices.map((c:any)=>c.route)).toEqual(["sample-rain","three-rain"]);
  expect((await call("findCapabilityPaths",{goal:goal("3d",["rain-plan","paper-projection"],"three-rain-geometry")})).routes).toEqual([]);
  const found=await call("listDesignUnits",{system_id:"video-vfx",limit:100});
  expect(found.units.some((u:any)=>u.id==="algorithms/rain-events")).toBe(true);
 }finally{app.reader.raw.close();app.raw.close()}
},30000);
