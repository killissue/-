// Run from any directory with Node.js.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { position } from "../runtime/trajectory.mjs";
const read = path => JSON.parse(readFileSync(new URL(path,import.meta.url),"utf8"));
const track = read("../parameters/motion.json");
const {samples,check} = read("./evidence.json");
assert.equal(samples.length,track.frames);
const errors = [], held = [];
for (const [frame,x,y] of samples) {
  const t = frame/track.fps;
  const [u,v] = position(track,t);
  const error = Math.hypot((u-x)*check.width,(v-y)*check.height);
  errors.push(error);
  if (frame%4===2 && frame<track.frames-1) {
    assert(!track.keys.some(k=>k[0]===frame));
    held.push(error);
  }
  const [a,b]=position(track,t/2,{origin:[1-samples[0][1],samples[0][2]],scale:[-1,1],speed:2});
  assert(Math.abs(1-a-u)<1e-6 && Math.abs(b-v)<1e-6);
}
const rms = Math.sqrt(held.reduce((s,x)=>s+x*x,0)/held.length);
assert.equal(held.length,check.heldOut);
assert(rms<=1.5 && Math.max(...errors)<=3,"轨迹超出误差限制");
console.log({frames:track.frames,heldOutRms:rms,max:Math.max(...errors),mirrorAndRetime:true});
