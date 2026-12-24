import {expect,test} from "bun:test";
import {writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
import {inspectLoopVideo,loopPixelDiagnostics} from "../scripts/lib/loop-diagnostics.mjs";
const w=96,h=54,n=48,bytes=w*h*3;
// Synthetic silent geometry fixture: periodic analytic circle position; bad
// candidate is only a truncated half-cycle, with otherwise smooth motion.
function sample(i:number,period:number){
 const a=new Uint8Array(bytes);
 const x=48+24*Math.sin(i*2*Math.PI/period),y=27+10*Math.cos(i*2*Math.PI/period);
 for(let j=0;j<h;j++)for(let k=0;k<w;k++){
  const d=Math.hypot(k-x,j-y),f=(j*w+k)*3;
  if(d<8){a[f]=240;a[f+1]=153;a[f+2]=82;}else{a[f]=18;a[f+1]=25;a[f+2]=40;}
 }
 return a;
}
test("seam diagnostics distinguish a continuous analytic cycle from a cut even when both decode",async()=>{
 const folder=testDir("loop-ruler");
 const good=Array.from({length:n},(_,i)=>sample(i,n));
 const bad=Array.from({length:n},(_,i)=>sample(i,n*2));
 expect(loopPixelDiagnostics(good).position_outlier).toBe(false);
 expect(loopPixelDiagnostics(bad).position_outlier).toBe(true);
 for(const [name,frames] of [["good",good],["bad",bad]] as const){
  const raw=resolve(folder,name+".rgb"),mp4=resolve(folder,name+".mp4");writeFileSync(raw,Buffer.concat(frames));
  await runFfmpeg(["-v","error","-nostdin","-f","rawvideo","-pix_fmt","rgb24","-s",w+"x"+h,"-r","24","-i",raw,"-frames:v",String(n),"-c:v","libx264","-pix_fmt","yuv420p","-threads","1",mp4]);
  const actual=await inspectLoopVideo(mp4,n);
  expect(actual.frames).toBe(n);
  expect(actual.position_outlier).toBe(name==="bad");
  const sub=await inspectLoopVideo(mp4,10,4);expect(sub.frames).toBe(10);
  await expect(inspectLoopVideo(mp4,n-1)).rejects.toThrow("帧数");
 }
});
