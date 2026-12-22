import { test, expect } from "bun:test";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { impactTrack, linkShots, particleField } from "../shared/motion-score";
import { motionContactsSchema } from "../shared/motion-handoff";
import { capabilityMatchResult } from "../shared/capability-match";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { removeTestDirectory } from "./fixtures/remove-test-directory";

test("全片落点可乱序传入，重叠响应叠加，跳帧不重复音效",()=>{
  const contacts=motionContactsSchema.parse({fps:24,scene_id:"anvil",source_revision:"r1",timing_key:"0".repeat(64),
    points:[{id:"late",frame:72},{id:"a",frame:48},{id:"b",frame:48}]});
  const track=impactTrack(contacts,{a:{strength:.5,light:0},b:{shake:0,sound:0},late:{burst:0}});
  expect(track.at(47)).toEqual({dx:0,dy:0,light:0,burst:0});
  const hit=track.at(48);
  expect(hit).toEqual({dx:.5,dy:-.5,light:1,burst:1.5});
  expect(track.at(72).burst).toBeLessThan(.01);
  expect(track.at(48)).toEqual(hit);
  expect(track.audioCues).toEqual([{id:"a",frame:48,seconds:2,gain:.5},{id:"late",frame:72,seconds:3,gain:1}]);
  expect(()=>impactTrack(contacts,{other:{}})).toThrow();
  expect(()=>impactTrack(contacts,{a:{decaySeconds:0}})).toThrow();
  expect(()=>impactTrack({fps:30,points:[{id:"a",frame:0},{id:"a",frame:1}]})).toThrow();
});

test("切点从前镜头按绝对帧取形，即使先访问后镜头",()=>{
  const shot=linkShots(90,f=>({x:f*2,hue:35}),(dt,origin)=>({...origin,x:origin.x+dt*3}));
  expect(shot(91)).toEqual({x:183,hue:35});
  expect([89,90,91].map(f=>shot(f).x)).toEqual([178,180,183]);
  expect(()=>linkShots(-1,()=>0,()=>1)).toThrow();
});

test("固定种子允许倒放，拖尾不会取到零帧以前",()=>{
  function sample(seed:number){
    const draw=particleField(5,seed,(_,random)=>random(),(p,f)=>({x:p+f,y:f}));
    return (frame:number)=>{
      const points:number[][]=[];
      draw(frame,2,(_,head,tail)=>points.push([head.x,tail.y]));
      return points;
    };
  }
  const a=sample(3),b=sample(3);
  const later=a(50);
  expect(a(1).every(row=>row[1]===0)).toBe(true);
  expect(later).toEqual(a(50));
  expect(b(50)).toEqual(later);
  expect(sample(4)(50)).not.toEqual(later);
  expect(()=>a(-1)).toThrow();
});

test("旧项目可检索三条编排路线，拒绝物理求解，删除后不复活",async()=>{
  const root=resolve(import.meta.dir,".."), dir=testDir("motion-score");
  writeFileSync(resolve(dir,"initialized.json"),"{}");
  let app=await createApplication(root,dir);
  const close=()=>{app.reader.raw.close();app.raw.close();};
  const needs=["impact-sync","visual-handoff","analytic-particles"].map((key,i)=>({
    key,subject:"光环",effect:"ext:"+key,dimension:"2d",mode:"authored",outcome:"保持光环的运动",
    inputs:[["contact-events","pose-sampler","particle-path"][i]!],
  }));
  const query=async(items:unknown[])=>capabilityMatchResult.parse((await app.call("matchCapabilityNeeds",{needs:items})).data).results;
  try{
    const rows=await query(needs);
    expect(rows.map(r=>r.candidates[0]?.contract.id)).toEqual(["impact","inherit","particles"]);
    expect(rows.every(r=>r.candidates[0]?.readiness==="check-local")).toBe(true);
    expect((await query([{...needs[0],inputs:[]}]))[0]?.gap).toBe("needs-input");
    expect((await query([{...needs[2],mode:"simulation"}]))[0]?.gap).toBe("incompatible");
    const data=(await app.call("listCapabilities",{query:"forma-motion"})).data as {capabilities:{id:number;slug:string}[]};
    const entry=data.capabilities.find(c=>c.slug==="forma-motion")!;
    await app.call("deleteCapability",{id:entry.id});
    close();app=await createApplication(root,dir);
    expect((await query(needs)).every(r=>r.gap==="no-contract")).toBe(true);
  }finally{close();await removeTestDirectory(dir);}
});
