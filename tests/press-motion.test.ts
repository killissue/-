import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {channels,readSpectrum,motionTrack,profile,spectrumArray,progress} from "../shared/press-motion";
import {ExposureBuffer,exposureFrames} from "../shared/motion-optics";
import {motionCamera} from "../shared/motion-camera";
import {analyse} from "../scripts/lib/audio-spectrum.mjs";
import {capabilityMatchResult} from "../shared/capability-match";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {removeTestDirectory} from "./fixtures/remove-test-directory";

test("拍位、延迟与秒制弹簧不随输出帧率漂移",()=>{
  const a=motionTrack(),b=motionTrack({fps:24,origin:12});
  expect(a.frameAt(20)).toBe(576);
  expect(a.frameAt(29)).toBeCloseTo(835.2);
  expect(a.secondsAt(profile.cues.open)).toBeCloseTo(10.3776);
  expect(a.at(a.frameAt(12.1)).spring(12,"tap",2)).toBe(0);
  expect(a.at(a.frameAt(12.4)).spring(12,"tap")).toBeGreaterThan(1);
  expect(a.at(751).spring(26)).toBeCloseTo(b.at(b.frameAt(a.beatAt(751))).spring(26));
  expect(a.at(a.frameAt(12)).wave(13,0)).toBe(0);
  expect(a.at(60).wave(0,1150)).toBeCloseTo(1);
  expect(()=>motionTrack({bpm:0})).toThrow();
  for(const key of ["io","out","out5","in","ioq","sm","expo","io5"] as const){
    expect(progress(-1,0,2,key)).toBe(0);
    expect(progress(2,0,2,key)).toBe(1);
  }
});

test("外层 2 → 128，内层错峰，五圈独立锚点，倒放与跳帧一致",()=>{
  const track=motionTrack(),array=spectrumArray();
  const sample=(beat:number)=>{
    const vertices:number[][]=[];
    array(track.at(track.frameAt(beat)),v=>vertices.push([v.x,v.z,v.fill,v.rise,v.wave]));
    return vertices;
  };
  const count=(beat:number)=>new Set(sample(beat).map(v=>v[0])).size;
  expect(count(13)).toBe(2);
  expect(count(15.1)).toBe(128);
  expect(sample(15.63)).toHaveLength(128);
  expect(sample(15.65)).toHaveLength(240);
  const late=sample(20);
  expect(late).toHaveLength(484);
  expect(late.every(v=>v[2]===1)).toBe(true);
  expect(Math.hypot(late[0]![0]!,late[0]![1]!)).toBeCloseTo(640);
  expect(Math.hypot(late[483]![0]!,late[483]![1]!)).toBeCloseTo(328);
  // At bend start the last split is still moving. Check continuity of velocity.
  const x=(b:number)=>sample(b)[0]![0]!;
  expect(x(14.6)-x(14.59999)).toBeCloseTo(x(14.60001)-x(14.6),4);
  expect(sample(20)).toEqual(late);
  expect(()=>spectrumArray({counts:[30]})).toThrow();
});

test("外部频谱按时间和频段同时插值，越界静音，数据截断会报错",()=>{
  const s={fps:60,frames:2,bands:2,data:btoa(String.fromCharCode(0,255,255,0))};
  const get=readSpectrum(s);
  expect(get(0,.25)).toBeCloseTo(.25);
  expect(get(1/120,.82)).toBeCloseTo(.5);
  expect(get(1/60,0)).toBe(1);
  expect(get(.1,1)).toBe(0);
  expect(motionTrack({spectrum:s}).at(1).energy(0,.02)).toBe(0);
  expect(()=>readSpectrum({...s,frames:5})).toThrow();
});

test("不同音频分离低高频，不把静音归一化成满幅",()=>{
  const tone=(hz:number)=>readSpectrum(analyse(Float32Array.from({length:24000},(_,i)=>Math.sin(i*hz*2*Math.PI/48000))));
  const low=tone(94),high=tone(6000),silent=tone(0);
  expect(low(.25,.13)).toBeGreaterThan(.8);
  // The initial transient decays by 0.86 per spectrum frame.
  expect(low(.25,.86)).toBeCloseTo(.86**15,2);
  expect(low(.36,.86)).toBeLessThan(.05);
  expect(high(.25,.87)).toBeGreaterThan(.7);
  expect(high(.36,.13)).toBeLessThan(.1);
  expect(silent(0,.5)).toBe(0);
});

test("同一焦平面不漂移，离焦随采样变化，快门采样不跨切点",()=>{
  const lens={distance:2400,focus:2400,aperture:34};
  const a=motionCamera(lens,0,32),b=motionCamera(lens,17,32);
  expect(a(64,75,0)).toEqual(b(64,75,0));
  expect(a(64,75,500)).not.toEqual(b(64,75,500));
  expect(a(0,0,2400)).toBeNull();
  const angle=360*profile.shutterSeconds*60;
  expect(angle).toBeCloseTo(154.285714,5);
  expect(exposureFrames(48,32,angle,48,120).every(x=>x>=48)).toBe(true);
  const sum=new ExposureBuffer(4),out=new Uint8ClampedArray(4);
  sum.add(new Uint8ClampedArray([255,255,255,255]));
  sum.add(new Uint8ClampedArray([0,0,0,255]));
  sum.resolve(out);
  expect([...out]).toEqual([188,188,188,255]);
});

test("工作台真实匹配：频谱到响应、阵列到镜头，并排除物理模拟",async()=>{
  const dir=testDir("choreography"),app=await createApplication(resolve(import.meta.dir,".."),dir);
  const needs=[
    {key:"music",dimension:"audio",effect:"ext:audio-spectrum",inputs:["audio-file"],output:"spectrum"},
    {key:"light",effect:"ext:audio-reactive",inputs_from:[{need:"music",format:"spectrum"}]},
    {key:"bands",effect:"ext:array-morph",inputs:["tempo"],output:"world-anchors"},
    {key:"view",effect:"spatial-shot",inputs_from:[{need:"bands",format:"world-anchors"}]},
    {key:"clock",effect:"ext:beat-spring",inputs:["tempo"]},
    {key:"shutter",effect:"ext:motion-exposure",inputs:["analytic-scene"]},
  ].map(n=>({subject:"声场",mode:"authored",dimension:"3d",outcome:"逐层响应音乐",...n}));
  const query=async(rows:unknown[])=>capabilityMatchResult.parse((await app.call("matchCapabilityNeeds",{needs:rows})).data).results;
  try{
    const rows=(await query(needs)).map(r=>r.candidates.find(c=>c.slug==="forma-choreography"));
    expect(rows.map(r=>r?.contract.id)).toEqual(["analyse","react","array","camera","beat-track","exposure"]);
    expect(rows.map(r=>r?.readiness)).toEqual(["check-local","waiting-upstream","check-local","waiting-upstream","check-local","check-local"]);
    expect((await query([{...needs[0],mode:"simulation"}]))[0]?.gap).toBe("incompatible");
  }finally{app.reader.raw.close();app.raw.close();await removeTestDirectory(dir);}
});

test("同一动作配方可用于产品拆解，零件错峰后仍可跳帧复现",()=>{
  const parts=channels({
    lift:{rest:10,staggerBeats:.25,actions:[
      {kind:"ramp",start:0,end:1,amount:-6},
      {kind:"spring",start:1,response:"tap",amount:80}
    ]},
    flash:{rest:0,actions:[{kind:"wave",amount:1,start:2,spacing:100,speed:400}]}
  });
  const track=motionTrack({fps:30,bpm:120});
  expect(parts(track.at(15),0).lift).toBe(4);
  expect(parts(track.at(15),4).lift).toBe(10);
  expect(parts(track.at(45),2).flash).toBeCloseTo(1);
  const later=parts(track.at(60),1);
  expect(parts(track.at(0),1).lift).toBe(10);
  expect(parts(track.at(60),1)).toEqual(later);
});
