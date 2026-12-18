import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sketchUsesAppearance } from "../shared/sketch-appearance.mjs";
import { sketchRenderFrames } from "../shared/sketch-duration.mjs";
import { chromium } from "playwright";
import { mediaTool, renderBrowser } from "./lib/media-tools.mjs";
import { traceLciTool } from "./lci-trace.mjs";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const [runNumber,key]=process.argv.slice(2);
const run_id=Number(runNumber);
assert(Number.isSafeInteger(run_id)&&run_id>0&&/^sketch-[\w-]+$/.test(key??""),"Usage: node scripts/render-sketch.mjs RUN_ID SKETCH_KEY");
const base=new URL(process.env.DIRECTOR_URL||"http://127.0.0.1:18735");
async function call(action,args) {
  const result=await fetch(new URL("/actions",base),{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args}),signal:AbortSignal.timeout(60_000),
  });
  const payload=await result.json();
  if(!result.ok||!payload.ok) throw new Error(payload.error||action);
  return payload.data;
}

const {runs:[run]}=await call("listRuns",{run_id});
const goal=run?.steps.find(step=>step.key===key);
assert.equal(run?.purpose,"sketch","草图预演只能交付到草图输出执行单");
assert(goal&&["pending","failed"].includes(goal.status),"草图目标需要处于待开始或可重试状态");
assert(!["done","failed"].includes(run.status),"当前执行单已结单");
assert(!run.steps.some(step=>step.status==="running"),"等待该执行单正在运行的目标完成");
const input=await call("getSketchRenderRequest",{run_id,key});
const renderFrames=sketchRenderFrames(input.sketch);
const useSvg=sketchUsesAppearance(input.sketch);
assert(renderFrames>0,"草图没有可导出的片段");
const dimensions={wide:[1920,1080],portrait:[1080,1920],square:[1080,1080]};
const [width,height]=dimensions[input.sketch.aspect];
const fixture=resolve(root,"experiments/dual-engine-shot");
const require=createRequire(resolve(fixture,"package.json"));
const {bundle}=require("@remotion/bundler");
const {openBrowser,selectComposition,renderMedia,renderStill}=require("@remotion/renderer");
const {version:remotionVersion}=JSON.parse(readFileSync(resolve(fixture,"node_modules/@remotion/renderer/package.json"),"utf8"));
const pixiManifest=resolve(root,"node_modules/pixi.js/package.json");
assert(existsSync(pixiManifest),"缺少 PixiJS，请在 PowerShell 运行 ./scripts/dependencies.ps1 -Install -Scope Core");
const {version:pixiVersion}=JSON.parse(readFileSync(pixiManifest,"utf8"));
const availableMotion=JSON.parse(readFileSync(resolve(root,"shared/basic-element-motion-default.json"),"utf8"));
const basicMotion=JSON.parse(run.task_pack_json).basic_element_motion??availableMotion;
assert.equal(basicMotion.engine,availableMotion.engine,"冻结草图的基础动效引擎不可用");
assert.equal(basicMotion.version,availableMotion.version,"冻结草图的 GSAP 版本不可用");
assert.equal(basicMotion.asset_sha256,createHash("sha256").update(readFileSync(resolve(root,availableMotion.asset))).digest("hex"),
  "冻结草图的 GSAP 文件已变化");
const browserExecutable=renderBrowser([chromium.executablePath()]);
const ffmpeg=mediaTool("ffmpeg",root);
const ffprobe=mediaTool("ffprobe",root);
const tag=`sketch-run-${run_id}-${crypto.randomUUID().slice(0,8)}`;
const delivery=resolve(root,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables",tag);
const scratch=resolve(root,"work",tag);
mkdirSync(delivery);
mkdirSync(scratch,{recursive:true});
mkdirSync(resolve(scratch,"public"));
const artifacts=`deliverables/${tag}/`;
const output=resolve(delivery,"preview.mp4");
const still=resolve(delivery,"first-frame.png");
const src=resolve(scratch,"composition.jsx");
const poses=Object.fromEntries(["front","standing","walking"].map(pose=>[pose,"data:image/svg+xml;base64,"+
  readFileSync(resolve(root,"library/guides/design-assets/public-sign-figure",pose+".svg")).toString("base64")]));
writeFileSync(resolve(scratch,"input.json"),JSON.stringify({doc:input.sketch,poses,renderFrames,useSvg}));
const pathForImport=file=>JSON.stringify(resolve(root,file).replaceAll("\\","/"));
writeFileSync(src,`
import React, {useState} from "react";
import {AbsoluteFill,Composition,registerRoot,useCurrentFrame,useDelayRender} from "remotion";
import {PixiSketchPicture} from ${pathForImport("client/src/PixiSketchPicture.tsx")};
import {SketchPicture} from ${pathForImport("client/src/SketchPicture.tsx")};
import {sketchPoseSources} from ${pathForImport("client/src/pixi-sketch.ts")};
import {sketchFrameAt} from ${pathForImport("client/src/gsap-sketch.ts")};
import data from "./input.json";
const poses=sketchPoseSources(data.doc,data.poses);
function SvgFrame() {
  const frame=sketchFrameAt(data.doc,useCurrentFrame());
  return <AbsoluteFill><SketchPicture frame={frame} aspect={data.doc.aspect} characterSource={pose=>data.poses[pose]}
    style={{width:"100%",height:"100%"}}/></AbsoluteFill>;
}
function Frame() {
  const frame=sketchFrameAt(data.doc,useCurrentFrame());
  const {delayRender,continueRender,cancelRender}=useDelayRender();
  const [handle]=useState(()=>delayRender("等待 PixiJS 草图画布"));
  return <AbsoluteFill><PixiSketchPicture frame={frame} aspect={data.doc.aspect} width={${width}} height={${height}}
    poses={poses} onReady={()=>continueRender(handle)} onError={cancelRender}/></AbsoluteFill>;
}
registerRoot(()=><Composition id="Sketch" component={data.useSvg?SvgFrame:Frame} width={${width}} height={${height}} fps={data.doc.fps} durationInFrames={data.renderFrames}/>);
`);
if(run.status==="pending") await call("claimRun",{id:run_id,claimed_by:"Codex"});
if(run.status==="pending"||run.status==="claimed") await call("startRun",{id:run_id});
const engine=useSvg ? {name:"SVG (Forma)"} : {name:"PixiJS",version:pixiVersion};
const tool=`GSAP / ${engine.name} / Remotion / Chromium / FFmpeg`;
const progress=(status,note,evidence) => call("updateRunStep",{run_id,key,status,tool,note,...(evidence?{evidence}:{})});
await progress("running","按冻结的草图制作可播放预演。");

async function observe(tool,version,task_type,work,describeResult) {
  const finish=traceLciTool(run_id,{tool,version,task_type,environment:`${process.platform}-edge`,timing:"stage"},base.href);
  try {
    const result=await work();
    await finish("success",describeResult?.(result));
    return result;
  } catch(error) {
    await finish("failed",{error_code:"sketch_stage_failed"});
    throw error;
  }
}

async function mediaArtifact(file,parents=[]) {
  const ref=artifacts+file;
  const hash=createHash("sha256");
  for await (const chunk of createReadStream(resolve(delivery,file))) hash.update(chunk);
  const sha256=hash.digest("hex");
  return {ref,sha256,id:createHash("sha256").update(`${ref}:${sha256}`).digest("hex").slice(0,32),parents};
}

try {
  const media=await observe("remotion",remotionVersion,"sketch-render",async()=>{
    const serveUrl=await bundle({entryPoint:src,outDir:resolve(scratch,"bundle"),enableCaching:false,
      publicDir:resolve(scratch,"public"),webpackOverride:config=>{
        config.resolve.modules=[resolve(fixture,"node_modules"),resolve(root,"node_modules"),...(config.resolve.modules??["node_modules"])];
        config.resolve.alias={...config.resolve.alias,react:resolve(fixture,"node_modules/react"),"react-dom":resolve(fixture,"node_modules/react-dom")};
        return config;
      },
    });
    const browser=await observe("edge",null,"sketch-browser-start",()=>openBrowser("chrome",{browserExecutable,chromiumOptions:{gl:"angle"}}));
    try {
      const composition=await selectComposition({serveUrl,id:"Sketch",puppeteerInstance:browser,timeoutInMilliseconds:30000});
      await renderStill({serveUrl,composition,puppeteerInstance:browser,frame:0,imageFormat:"png",output:still,overwrite:false});
      await renderMedia({serveUrl,composition,puppeteerInstance:browser,outputLocation:output,overwrite:false,
        codec:"h264",muted:true,pixelFormat:"yuv420p",colorSpace:"bt709",concurrency:3,timeoutInMilliseconds:30000,logLevel:"warn"});
    } finally {await browser.close({silent:true});}
    return Promise.all([mediaArtifact("preview.mp4"),mediaArtifact("first-frame.png")]);
  }, results=>({evidence:results[0].ref,artifacts:results}));
  const proof=artifacts+"render.json";
  const {probe}=await observe("ffmpeg",null,"sketch-media-check",async()=>{
    const options={windowsHide:true,timeout:60_000};
    execFileSync(ffmpeg,["-v","error","-xerror","-i",output,"-f","null","-"],options);
    const probe=JSON.parse(execFileSync(ffprobe,["-v","error","-count_frames","-select_streams","v:0","-show_entries",
      "stream=width,height,r_frame_rate,nb_read_frames,duration","-of","json",output],{...options,encoding:"utf8"})).streams[0];
    assert.deepEqual([probe.width,probe.height,probe.r_frame_rate,Number(probe.nb_read_frames)],[width,height,`${input.sketch.fps}/1`,renderFrames]);
    writeFileSync(resolve(delivery,"render.json"),JSON.stringify({run_id,key,sketch_id:input.sketch_id,design_revision:input.design_revision,anchor:input.anchor,
      editable_frames:input.sketch.frames, rendered_frames:renderFrames,
      engine,motion_engine:{name:basicMotion.engine,version:basicMotion.version},
      remotion_version:remotionVersion,probe},null,2),{flag:"wx"});
    return {probe,artifact:await mediaArtifact("render.json",[media[0].id])};
  }, result=>({evidence:proof,artifacts:[result.artifact]}));
  const {batch_id}=await call("addRunBatch",{run_id,note:`「${input.title}」草图预演 · 修订 ${input.design_revision} · ${input.keyframe_count} 张关键帧。`,
    outputs:[{label:"草图首帧",ref:artifacts+"first-frame.png"},{label:"媒体检查",ref:proof},{label:"草图预演",ref:artifacts+"preview.mp4"}],
    checks:[{check:"草图预演可解码",result:"pass",note:`${width} × ${height}，${renderFrames} 帧`,evidence:proof}]});
  await progress("completed",`已交付草图预演 ${batch_id}。关键帧按提交修订重建。`,artifacts+"preview.mp4");
  console.log(JSON.stringify({run_id,key,batch_id,ref:artifacts+"preview.mp4",probe}));
} catch(error) {
  await progress("failed",String(error instanceof Error?error.message:error).slice(0,1900));
  throw error;
}
