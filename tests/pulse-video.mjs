// Render an isolated example with the real LiveScene, no server or imported footage.
import assert from "node:assert/strict";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";
import { renderBrowser } from "../scripts/lib/media-tools.mjs";
import { runFfmpeg, verifyVideoOutput, playbackChecks } from "../scripts/lib/video-output.mjs";

const rate=48000;
function synth({frames,fps,cues}) {
  const pcm=new Float32Array(Math.round(rate*frames/fps));
  const tau=Math.PI*2;
  let random=97;
  const noise=()=>((random=(Math.imul(1664525,random)+1013904223)>>>0)/2147483648-1);
  function note(at,length,fn) {
    const start=Math.round(at*rate);
    for(let i=0;i<length*rate&&start+i<pcm.length;i++){
      const t=i/rate;
      pcm[start+i]+=fn(t)*Math.min(1,t*800,(length-t)*30);
    }
  }
  const pitches=[220,329.63,440,554.37,659.26,880,1108.73,1318.51];
  for(let i=0;i<pcm.length/rate/.2;i++){
    const hz=pitches[[0,3,1,4,2,6,4,7][i%8]];
    note(i*.2,.94,t=>.05*Math.sin(tau*t*hz)*Math.exp(-7*t)*(.65+.35*Math.cos(tau*i/12)));
  }
  for(const {frame,seconds,gain,id} of cues) {
    assert.equal(seconds,frame/fps);
    let low=0;
    note(seconds-.36,.36,t=>{
      low=.85*low+.15*noise();
      return gain*t*t*(low*3+.33*Math.sin(tau*(140*t+600*t*t)));
    });
    note(seconds,1.8,t=>gain*(.62*Math.sin(tau*(51*t+5*(1-Math.exp(-34*t))))*Math.exp(-5*t)
      +.19*noise()*Math.exp(-38*t)+.14*Math.sin(tau*110*t)*Math.exp(-2.5*t)));
    const chord=id==="resolve"?[220,329.63,554.37,880]:[220,440,659.26];
    chord.forEach((hz,j)=>note(seconds+j*.028,1.9,t=>gain*.11*Math.sin(tau*hz*t)*Math.exp(-2.3*t)));
  }
  for(let i=0;i<pcm.length;i++) pcm[i]=.91*Math.tanh(pcm[i])*Math.min(1,(pcm.length-i)/(.55*rate));
  return new Uint8Array(pcm.buffer);
}

const dir=resolve(process.argv[2]??"work/pulse-video");
const entry=resolve("client/src/live/scenes/pulse.live.ts");
const result=await build({configFile:false,publicDir:false,logLevel:"error",build:{
  write:false,lib:{entry,name:"Pulse",formats:["iife"]},rollupOptions:{output:{exports:"named"}}}});
const code=(Array.isArray(result)?result[0]:result).output.find(x=>x.isEntry).code;
await mkdir(dir);
const scratch=join(dir,"frames");
await mkdir(scratch);
const browser=await chromium.launch({executablePath:renderBrowser()});
try {
  const page=await browser.newPage();
  await page.route("**/*",route=>route.abort());
  await page.addScriptTag({content:code});
  const spec=await page.evaluate(()=>{
    const scene=window.Pulse.default();
    const {width,height,frames,fps,controls}=scene;
    const values=Object.fromEntries(controls.map(c=>[c.key,c.initial]));
    const canvas=document.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    const state=scene.initial(values);
    window.render=f=>{
      scene.draw(ctx,f,values,state);
      return canvas.toDataURL("image/jpeg",.98).split(",")[1];
    };
    return {width,height,frames,fps,cues:window.Pulse.audioCues};
  });
  const seek=new Map();
  for(const f of [299,239,165,114,113,42,41,0])seek.set(f,await page.evaluate(f=>window.render(f),f));
  for(let f=0;f<spec.frames;f++) {
    const data=await page.evaluate(f=>window.render(f),f);
    if(seek.has(f)) assert.ok(seek.get(f)===data,"跳帧与顺序画面不一致 "+f);
    await writeFile(join(scratch,f+".jpg"),Buffer.from(data,"base64"));
  }
  const raw=join(scratch,"pulse.f32"), video=join(dir,"PULSE.mp4");
  await writeFile(raw,synth(spec));
  await runFfmpeg(["-nostdin","-v","error","-n","-framerate",String(spec.fps),"-i",join(scratch,"%d.jpg"),
    "-f","f32le","-ar",String(rate),"-ac","1","-i",raw,"-c:v","libx264","-crf","15","-pix_fmt","yuv420p",
    "-c:a","aac","-b:a","160k","-movflags","+faststart",video]);
  const media=await verifyVideoOutput(video,spec);
  const checks=await playbackChecks(video,media);
  assert.equal(checks.tracks.length,1);
  const report={media,checks,cues:spec.cues,seekFrames:[...seek.keys()]};
  await writeFile(join(dir,"report.json"),JSON.stringify(report,null,2));
  console.log(report);
} finally {
  await browser.close();
  await rm(scratch,{recursive:true,force:true});
}
