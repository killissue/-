// Trusted, locally authored scenes. No source text is executed from a receipt.
import { renderCache } from "./lib/render-cache.mjs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { chromium } from "playwright";
import { build } from "vite";
import { z } from "zod";
import { renderBrowser } from "./lib/media-tools.mjs";
import { mediaTool, playbackChecks, verifyVideoOutput } from "./lib/video-output.mjs";
import { resolveMotionJob } from "./lib/motion-run.mjs";
import { audioSpectrum } from "./lib/audio-spectrum.mjs";

const [file,folder,...extra]=process.argv.slice(2);
if(!file||!folder||extra.length) throw Error("用法：node scripts/render-motion.mjs 参数.json 新输出目录");
const input=z.strictObject({
  run_id:z.number().int().positive().optional(),scene_id:z.string().min(1).max(160).optional(),
  quality:z.enum(["preview","final"]).optional(),
  scene:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  samples:z.number().int().min(1).max(32).optional(),scale:z.number().positive().max(1).optional(),
  bpm:z.number().positive().optional(),fps:z.number().int().positive().max(120).optional(),
  beats:z.number().positive().optional(),origin:z.number().finite().optional(),
  shutterSeconds:z.number().nonnegative().optional(),
  spectrum:z.string().min(1).optional(),audio:z.string().min(1).optional(),
  range:z.tuple([z.number().int().nonnegative(),z.number().int().positive()]).optional()
}).parse(JSON.parse(await readFile(file,"utf8")));
const {spec,receipt}=await resolveMotionJob(input);
const root=fileURLToPath(new URL("..",import.meta.url));
const entry=join(root,"client/src/motion",spec.scene+".scene.ts");
const result=await build({configFile:false,root,publicDir:false,logLevel:"error",
  build:{write:false,lib:{entry,formats:["iife"],name:"makeMotion",fileName:"motion"},
    rollupOptions:{output:{inlineDynamicImports:true}}}});
const code=(Array.isArray(result)?result[0]:result).output.find(c=>c.isEntry).code;
const output=resolve(folder);
const spectrum=spec.spectrum?JSON.parse(await readFile(spec.spectrum,"utf8")):
  spec.audio?await audioSpectrum(resolve(spec.audio),spec):undefined;
const executable=renderBrowser();
const browser=await chromium.launch({headless:true,executablePath:executable});
try {
  const page=await browser.newPage();
  await page.route("**/*",route=>route.abort());
  await page.addScriptTag({content:code});
  const info=await page.evaluate(([spec,spectrum])=>{
    const scene=window.makeMotion(spec,spectrum);
    window.paint=frame=>scene.paint(frame).toDataURL("image/png").split(",")[1];
    return scene.info;
  },[spec,spectrum]);
  const [start,end]=spec.range??[0,info.frames];
  if(start>=end||end>info.frames)throw Error("渲染区间超出全片");
  await mkdir(output);
  const cache=spec.scene==="resonance"&&spec.range&&!spec.audio&&!spec.spectrum&&(!receipt||receipt.quality==="preview")?
    await renderCache({root,browser:executable,renderer:"forma-motion",allowReuse:true,inputs:{
      bundle:createHash("sha256").update(code).digest("hex"),script:createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex"),
      spec,info,start,end,output:"silent-h264-bt709-crf14"
    }}):null;
  const hit=await cache?.restore(output,["scene.mp4"],{...info,frames:end-start});
  if(hit){
    try{
      const report={scene:spec.scene,...(receipt&&{execution:receipt}),...info,range:[start,end],spectrum:"none",
        media:hit.media,checks:await playbackChecks(join(output,"scene.mp4"),hit.media),cache:"reused-verified",cache_key:cache.key,drawn_frames:0};
      await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
    }catch(e){await rm(join(output,"scene.mp4"),{force:true});throw e;}
  }else{
    const pixels=cache?createHash("sha256"):null;
    const temporary=join(output,"rendering.mp4");
    const audio=spec.audio?["-protocol_whitelist","file","-ss",String(start/info.fps),"-i",resolve(spec.audio),"-map","0:v","-map","1:a:0",
      "-af","atrim=duration="+(end-start)/info.fps+",asetpts=PTS-STARTPTS","-c:a","aac","-b:a","256k","-ar","48000"]:[];
    const ff=spawn(mediaTool("ffmpeg"),["-v","error","-n","-f","image2pipe","-framerate",String(info.fps),
      "-c:v","png","-i","pipe:0",...audio,"-vf","scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709","-c:v","libx264","-crf","14",
      "-movflags","+faststart",temporary],{stdio:["pipe","ignore","inherit"]});
    const done=new Promise((ok,fail)=>{
      ff.once("error",fail);
      ff.once("close",status=>status===0?ok():fail(Error("视频编码失败 "+status)));
    });
    async function* frames() {
      for(let f=start;f<end;f++) {
        const data=await page.evaluate(frame=>window.paint(frame),f);
        if(!data) throw Error("空画面数据 "+f);
        const bytes=Buffer.from(data,"base64");
        pixels?.update(bytes);
        yield bytes;
      }
    }
    try {
      await Promise.all([pipeline(Readable.from(frames()),ff.stdin),done]);
      const media=await verifyVideoOutput(temporary,{...info,frames:end-start});
      const checks=await playbackChecks(temporary,media);
      const report={scene:spec.scene,...(receipt&&{execution:receipt}),...info,range:[start,end],spectrum:spec.spectrum?"file":spectrum?"audio":"none",media,checks};
      report.drawn_frames=end-start;
      if(cache){
        await rename(temporary,join(output,"scene.mp4"));
        try{
          report.cache=await cache.save(output,["scene.mp4"],pixels.digest("hex"),report);report.cache_key=cache.key;
          await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
        }catch(e){await rm(join(output,"scene.mp4"),{force:true});throw e;}
      }else{
        await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
        await rename(temporary,join(output,"scene.mp4"));
      }
      console.log(JSON.stringify(report));
    } finally {
      if(ff.exitCode===null) ff.kill();
      await done.catch(()=>{});
      await rm(temporary,{force:true});
    }
  }
} finally {await browser.close();}
