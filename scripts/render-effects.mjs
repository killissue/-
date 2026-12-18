import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { mediaTool, renderBrowser } from "./lib/media-tools.mjs";
import { directorCall, within } from "./lib/director-api.mjs";
import { effectRecipePath, effectRecipeSchema } from "../shared/effect-tuning.ts";

const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const delivery=realpathSync(resolve(root,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables"));
const endpoint=process.env.DIRECTOR_URL||"http://127.0.0.1:18735";
const call=(action,args)=>directorCall(action,args,endpoint);
const run_id=Number(process.argv[2]);
const key=process.argv[3]??"fx-render";
assert(Number.isSafeInteger(run_id)&&run_id>0&&/^[a-z][a-z0-9._-]{0,63}$/i.test(key)&&process.argv.length<=4,
  "Usage: node scripts/render-effects.mjs RUN_ID [GOAL_KEY]");
const {runs:[run]}=await call("listRuns",{run_id});
assert(run?.status==="running"&&run.steps.some(step=>step.key===key&&["pending","failed"].includes(step.status))&&
  !run.steps.some(step=>step.parent_key===key),`执行单未就绪，请确认小目标 ${key} 可开始`);
const source=run.batches.at(-1);
const ref=source?.outputs.find(file=>effectRecipePath.test(file.ref))?.ref;
const baseline=source?.outputs.find(file=>/^deliverables\/.+\.mp4$/i.test(file.ref))?.ref;
assert(ref&&baseline,"此批次需要特效配方和基线视频");
const disk=reference=>{
  const location=realpathSync(resolve(delivery,reference.slice("deliverables/".length)));
  assert(within(delivery,location),"交付文件越出本机产物目录");
  return location;
};
const declared=effectRecipeSchema.parse(JSON.parse(readFileSync(disk(ref),"utf8")));
const design=await call("getDesignSpace",{project_id:run.project_id});
const selected=design.state.segments.find(segment=>segment.id===declared.segment_id)?.effect_tuning;
const recipe={...declared,values:selected?.ref===ref?selected.values:declared.values};
const pack=JSON.parse(run.task_pack_json);
assert.deepEqual([recipe.fps,recipe.frames],[pack.fps,pack.scenes.reduce((sum,scene)=>sum+scene.dur,0)],"配方必须对应冻结执行单的全片时钟");
const batchName=`amber-effects-${run_id}-${randomUUID().slice(0,8)}`;
const folder=resolve(delivery,batchName);
mkdirSync(folder);
const outputRef=file=>`deliverables/${batchName}/${file}`;
const movie=resolve(folder,"amber-effects.mp4");
const ffmpeg=mediaTool("ffmpeg",root);
const ffprobe=mediaTool("ffprobe",root);
const executablePath=renderBrowser([chromium.executablePath()]);
const invoke=(tool,args)=>execFileSync(tool,args,{windowsHide:true,timeout:30_000,encoding:"utf8",maxBuffer:1_000_000});
const progress=(status,note,evidence,progress)=>call("updateRunStep",{run_id,key,status,note,evidence,progress,
  tool:"Three.js / three.quarks / React Three Fiber / react-postprocessing / FFmpeg"});
await progress("running","在 Forma 启动实际 Three.js 场景，锁定输出尺寸、整数帧和试调参数。");
let browser;
let encoder;
try {
  browser=await chromium.launch({executablePath,headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1500,height:1150}});
  page.setDefaultTimeout(16_000);
  const pageErrors=[];
  page.on("pageerror",error=>pageErrors.push(error.message));
  await page.goto(new URL(`/?module=runs&run=${run_id}&fx=1&fxBatch=${encodeURIComponent(source.id)}`,endpoint).href);
  const canvas=page.locator(".fx-canvas-host canvas");
  const slider=page.getByRole("slider",{name:"镜头帧"});
  await canvas.waitFor();
  await page.addStyleTag({content:".fx-tuning{display:block}.fx-canvas-host{inline-size:960px;block-size:540px;border:0;border-radius:0}"});
  const valuesText=({rebound,particles,bloom})=>`${rebound}/${particles}/${bloom}`;
  const selector=".fx-canvas-host canvas";
  async function ready(frame,values) {
    await page.waitForFunction(({selector,frame,expect})=>{
      const canvas=document.querySelector(selector);
      return canvas?.width===960&&canvas.height===540&&canvas.dataset.renderFrame===String(frame)&&canvas.dataset.renderValues===expect;
    },{selector,frame,expect:valuesText(values)});
  }
  async function seek(frame,values=recipe.values) {
    await slider.evaluate((input,value)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,String(value));
      input.dispatchEvent(new Event("input",{bubbles:true}));
    },frame);
    await ready(frame,values);
  }
  async function shot() {
    const data=await canvas.evaluate(element=>({png:element.toDataURL("image/png").split(",")[1],particles:Number(element.dataset.liveParticles)}));
    const buffer=Buffer.from(data.png,"base64");
    return {buffer,particles:data.particles,digest:createHash("sha256").update(buffer).digest("hex")};
  }
  async function setParameter(name,value) {
    const input=page.getByLabel(name,{exact:true});
    await input.fill(String(value));
    await input.press("Enter");
    await input.blur();
  }
  const checkFrame=Math.min(recipe.frames-1,recipe.burst_frame+10);
  await seek(checkFrame);
  const hero=await shot();
  assert(hero.particles>0,"Quarks 运行时未产生可见火花");
  await seek(0);
  await seek(checkFrame);
  assert.equal((await shot()).digest,hero.digest,"时间轴来回定位的画面发生漂移");
  await setParameter("泛光强度",0);
  await ready(checkFrame,{...recipe.values,bloom:0});
  const noBloom=await shot();
  assert.notEqual(noBloom.digest,hero.digest,"泛光改变未反映到实际画面");
  await setParameter("火花数量",0);
  await ready(checkFrame,{...recipe.values,particles:0,bloom:0});
  assert.equal((await shot()).particles,0,"粒子参数未反映到实际画面");
  await page.getByRole("button",{name:"恢复已存参数",exact:true}).click();
  await ready(checkFrame,recipe.values);
  assert.equal((await shot()).digest,hero.digest,"恢复参数后画面不一致");
  writeFileSync(resolve(folder,"effects-check.png"),hero.buffer,{flag:"wx"});
  writeFileSync(resolve(folder,"bloom-off.png"),noBloom.buffer,{flag:"wx"});

  encoder=spawn(ffmpeg,["-nostdin","-v","error","-n","-f","image2pipe","-framerate",String(recipe.fps),"-vcodec","png","-i","pipe:0",
    "-i",disk(baseline),"-map","0:v:0","-map","1:a:0?","-c:v","libx264","-preset","fast","-pix_fmt","yuv420p","-colorspace","bt709",
    "-color_primaries","bt709","-color_trc","bt709","-c:a","copy","-movflags","+faststart",movie],{windowsHide:true,stdio:["pipe","ignore","pipe"]});
  let encodingError="";
  encoder.stderr.on("data",chunk=>{encodingError=(encodingError+chunk).slice(-1600);});
  let pipeError;
  encoder.stdin.on("error",error=>{pipeError=error;});
  const encoded=once(encoder,"close");
  for(let frame=0;frame<recipe.frames;frame++) {
    await seek(frame);
    if(pipeError||encoder.exitCode!==null) throw new Error(encodingError||pipeError?.message||"FFmpeg 已提前退出");
    const image=await shot();
    if(!encoder.stdin.write(image.buffer)) await Promise.race([once(encoder.stdin,"drain"),encoded]);
    if((frame+1)%24===0||frame===recipe.frames-1) {
      await progress("running",`已采集 ${frame+1} / ${recipe.frames} 帧`,undefined,{done:frame+1,total:recipe.frames,unit:"帧"});
      console.log(`已采集 ${frame+1} / ${recipe.frames} 帧`);
    }
  }
  encoder.stdin.end();
  const [result]=await encoded;
  assert.equal(result,0,encodingError);
  invoke(ffmpeg,["-nostdin","-v","error","-xerror","-i",movie,"-f","null","-"]);
  const {streams}=JSON.parse(invoke(ffprobe,["-v","error","-count_frames","-show_streams","-of","json",movie]));
  const video=streams.find(stream=>stream.codec_type==="video");
  assert.deepEqual([video.width,video.height,video.r_frame_rate,Number(video.nb_read_frames)],[960,540,`${recipe.fps}/1`,recipe.frames]);
  assert(Math.abs(Number(video.duration)-recipe.frames/recipe.fps)<.001,"输出时长与配方不一致");
  assert.deepEqual(pageErrors,[]);
  writeFileSync(resolve(folder,"preview.fx.json"),JSON.stringify(recipe,null,2),{flag:"wx"});
  const proof=outputRef("effect-check.json");
  writeFileSync(resolve(folder,"effect-check.json"),JSON.stringify({
    run_id,source_batch:source.id,media:{width:video.width,height:video.height,frames:Number(video.nb_read_frames),duration:Number(video.duration),fps:recipe.fps},
    engine:"Three.js / three.quarks / React Three Fiber / react-postprocessing / Tweakpane",
    at_frame:checkFrame,liveParticles:hero.particles,digest:hero.digest,bloom_off_digest:noBloom.digest,
    replay_matches:true,particle_zero_confirmed:true,page_errors:pageErrors,
  },null,2),{flag:"wx"});
  const batch=await call("addRunBatch",{run_id,expected_previous_batch_id:source.id,full_timeline:true,
    note:"特效试验。采集原生实时场景，另存同帧的开关对照。",
    outputs:[
      {label:"特效调参配方",ref:outputRef("preview.fx.json")},
      {label:"同帧效果检查",ref:proof},
      {label:"同帧 · 含泛光",ref:outputRef("effects-check.png")},
      {label:"同帧 · 关闭泛光",ref:outputRef("bloom-off.png")},
      {label:"琥珀火花 · 特效样片",ref:outputRef("amber-effects.mp4")},
    ],
    checks:[
      {check:"120 帧的 5 秒样片",result:"pass",note:"960×540，完整解码并核对帧数和时长。",evidence:proof},
      {check:"同帧可复现的粒子与泛光",result:"pass",note:`第 ${checkFrame} 帧回放一致。泛光开关改变像素，火花设为 0 时存活数为 0。`,evidence:proof},
    ]});
  await progress("completed",`完成 ${recipe.frames} 帧采集和解码检查，已登记 ${batch.batch_id}。`,proof);
  console.log(JSON.stringify({run_id,batch:batch.batch_id,folder:batchName,frame:checkFrame,liveParticles:hero.particles}));
} catch(error) {
  await progress("failed",String(error.message??error).slice(0,1900)).catch(console.error);
  throw error;
} finally {
  if(encoder&&encoder.exitCode===null) encoder.kill();
  await browser?.close();
}
