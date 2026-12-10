import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {auditPaperBeats} from "./beats.mjs";
const plan=JSON.parse(readFileSync(new URL("./sample.json",import.meta.url)));
const copy=()=>structuredClone(plan);
const evidence=()=>({fps:24,frames:192,videoSha256:"f".repeat(64),events:Object.fromEntries(
  plan.shots.flatMap(s=>s.events.map(e=>[e.id,{frame:e.frame,changedPixels:30,anchorErrorPx:2}]))
)});
test("可规划，不误报为成片验收",()=>assert.equal(auditPaperBeats(plan).status,"plan-pass"));
test("相机、字幕、装饰和镜头分界不刷掉主画面停滞",()=>{
  const p=copy(); p.shots[1].events.splice(0,1,...["camera","caption","decoration"].map((kind,i)=>({id:kind,kind,frame:50+i*15})));
  assert.ok(auditPaperBeats(p).issues.some(i=>i.code==="principal-picture-gap"&&i.from===35&&i.to===107));
});
test("核对片头、结尾和剪点区间",()=>{
  const p=copy();p.shots[0].events=[];p.shots[3].events=[];
  const r=auditPaperBeats(p);
  assert.ok(r.issues.some(i=>i.from===0));assert.ok(r.issues.some(i=>i.to===192));
  const q=copy();q.shots[0].end=47;
  assert.ok(auditPaperBeats(q).issues.some(i=>i.code==="invalid-shot"));
});
test("像素证据定位到动作帧，技术通过仍不等于审美通过",()=>{
  const e=evidence();
  assert.equal(auditPaperBeats(plan,e).status,"technical-pass");
  assert.equal(auditPaperBeats(plan,e).creativeReview,"pending");
  e.events.tear.changedPixels=0;e.events.grab.frame=108;
  assert.equal(auditPaperBeats(plan,e).issues.filter(i=>i.code==="missing-render-evidence").length,2);
});
test("穿帮接触、无哈希或错误帧数不能通过",()=>{
  const e=evidence();e.events.grab.anchorErrorPx=4;e.frames=191;e.videoSha256="";
  assert.deepEqual(auditPaperBeats(plan,e).issues.map(i=>i.code),["invalid-video-evidence","contact-off-anchor"]);
});
