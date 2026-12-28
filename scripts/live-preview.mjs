// Trusted local scenes only. HTTP requests can never choose or execute an entry point.
import { renderCache } from "./lib/render-cache.mjs";
import { shotSource, shotRuntime } from "./lib/shot-source.mjs";
import { renderBrowser } from "./lib/media-tools.mjs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir,readFile,writeFile,rm } from "node:fs/promises";
import { resolve,join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, normalizePath } from "vite";
import { chromium } from "playwright";
import { z } from "zod";
import { runFfmpeg,verifyVideoOutput } from "./lib/video-output.mjs";

const root=fileURLToPath(new URL("..",import.meta.url));
const [file,folder,...extra]=process.argv.slice(2);
if(!file||!folder||extra.length) throw new Error("用法：node scripts/live-preview.mjs 试验.json 新输出目录");
const params=z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/),z.number().finite());
const input=JSON.parse(await readFile(file,"utf8"));
let plan;
if(input?.shot_change) {
  const envelope=z.strictObject({shot_change:z.record(z.string(),z.unknown()),plan_hash:z.string().regex(/^[a-f0-9]{64}$/)}).parse(input);
  plan=await localRequest("/actions",{action:"planShotChange",args:envelope.shot_change});
  if(plan.status!=="checked"||plan.execution?.plan_hash!==envelope.plan_hash||
     plan.environment_hash!==shotRuntime(root).environment_hash)
    throw Error("计划或运行环境已变化，请重新预检 "+(plan.missing??[]).join("、"));
}
const spec=z.strictObject({
  scene:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  title:z.string().regex(/^[\p{Script=Han}A-Za-z0-9]{1,7}$/u).optional(),
  start:z.number().int().nonnegative(),end:z.number().int().positive(),
  base:params.optional(),trials:z.array(params).min(1).max(5),
  run_id:z.number().int().positive().optional(),
  save:z.strictObject({trial:z.number().int().min(1),expected:z.number().int().nonnegative()}).optional(),
  verify:z.boolean().default(true),
  stills_only:z.boolean().default(false).describe("仅渲染最多六个实拍姿态，先验证构图，不编码视频或保存为已通过试演"),
}).parse(plan?{scene:plan.preview.scene,start:plan.preview.start,end:plan.preview.end,
  base:plan.preview.base,trials:plan.preview.trials,...(plan.preview.title!==undefined&&{title:plan.preview.title})}:input);
if(spec.title!==undefined&&(spec.scene!=="wind-title"||spec.run_id||spec.save))throw Error("标题仅用于独立风吹标题或冻结镜头试演；不可写入旧版入口");
async function verifySource() {
  if(plan&&(await shotSource(root,spec.scene)!==plan.preview.source_hash||shotRuntime(root).environment_hash!==plan.environment_hash))
    throw Error("本机源码与冻结镜头不一致，请核对后重新建单");
}
await verifySource();
const output=resolve(folder);
const managed=plan&&process.env.DIRECTOR_SHOT_MANAGED==="1";
function orphaned() {
  const pid=Number(process.env.DIRECTOR_SHOT_PARENT_PID);
  if(!managed||!Number.isSafeInteger(pid)||pid<=0)return false;
  try {process.kill(pid,0);return false;}catch(e){return e.code==="ESRCH";}
}
function cancelled() {
  if(orphaned())throw Error("管理服务已退出，停止旧试演");
  if(managed&&existsSync(join(output,"..","cancel")))throw Error("已取消试演");
}
const scenePath=join(root,"client/src/live/scenes",spec.scene+".live.ts");
const source=await readFile(scenePath,"utf8");
const hash=createHash("sha256").update(source).digest("hex");
function action(fields) {
  return localRequest("/api/live-preview",{run_id:spec.run_id,scene:spec.scene,...fields});
}
async function localRequest(path,body) {
  const server=new URL(process.env.DIRECTOR_URL??"http://127.0.0.1:18735");
  if(server.protocol!=="http:"||!["127.0.0.1","localhost"].includes(server.hostname)||server.username||server.password)
    throw new Error("只能调用本机 Forma");
  const r=await fetch(new URL(path,server),{method:"POST",headers:await (await import("./lib/control-auth.mjs")).controlAuthHeaders(server,{"Content-Type":"application/json"}),
    body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(15000)});
  const reply=await r.json();
  if(!r.ok||!reply.ok) throw new Error(reply.error||"试演版本请求失败");
  return reply.data;
}
const previous=spec.run_id?await action({action:"read"}):null;
if(spec.stills_only&&spec.save)throw Error("静帧试演不作为整段已验证候选保存");
if(spec.save&&(!previous||spec.save.expected!==previous.latest||spec.save.trial>spec.trials.length))
  throw new Error("请核对执行单、最新试演版本与候选序号");
if(previous?.receipt&&previous.receipt.hash!==hash&&!spec.base) throw new Error("源码已更新，须显式指定新基准参数");
const base=spec.base??previous?.receipt?.values??{};
const {start,end}=spec;
// Trial-only, opt-in. A cold pixel comparison is mandatory for every candidate.
const boundedIntervals=spec.verify&&process.env.DIRECTOR_SHOT_INTERVAL_CACHE==="1";
const entry=normalizePath(join(root,"work/director-local-preview.js"));
const local=path=>JSON.stringify(normalizePath(resolve(root,path)));
const result=await build({
  configFile:false,root,publicDir:false,logLevel:"error",
  plugins:[{name:"director-local-preview",enforce:"pre",resolveId(id){if(normalizePath(id)===entry)return "\0"+entry;},
    load(id){if(id==="\0"+entry) return [
      "import create from "+local(scenePath),
      "import { Sampler } from "+local("client/src/live/sampler.ts"),
      "import { checkedValues, defaults, checkSpan } from "+local("shared/live-preview.ts"),
      "export { create, Sampler, checkedValues, defaults, checkSpan }",
    ].join(";\n");}}],
  build:{write:false,minify:false,lib:{entry,formats:["iife"],name:"SceneAPI",fileName:"session"},
    rollupOptions:{output:{inlineDynamicImports:true}}},
});
const code=(Array.isArray(result)?result[0]:result).output.find(chunk=>chunk.isEntry).code;
const digestCode=createHash("sha256").update(code).digest("hex");
const scriptDigest=createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
if(await readFile(scenePath,"utf8")!==source) throw new Error("构建期间源码变化，请重试");
await verifySource();
await mkdir(output);
await writeFile(join(output,spec.scene+".live.ts"),source);
const exe=plan?renderBrowser():process.env.DIRECTOR_DEBUG_BROWSER;
const browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{channel:"msedge"})});
try {
  const page=await browser.newPage();
  await page.route("**/*",route=>route.abort());
  await page.addScriptTag({content:code});
  const info=await page.evaluate(({start,end,base,trials,boundedIntervals,title})=>{
    const {create,Sampler,checkedValues,defaults,checkSpan}=window.SceneAPI;
    const scene=create(title);
    checkSpan({start,end},scene.frames,scene.fps);
    const baseline=checkedValues(scene,{...defaults(scene),...base});
    const cases=trials.map(v=>checkedValues(scene,{...baseline,...v}));
    const left=new Sampler(scene),right=new Sampler(create(title),640,boundedIntervals);
    left.update(baseline);
    const pair=document.createElement("canvas");
    pair.width=2*left.width;pair.height=left.height+(left.height%2);
    window.live={left,right,pair,cases};
    return {fps:scene.fps,frames:scene.frames,width:pair.width,height:pair.height,base:baseline,
      cases,assets:scene.assets??[],controls:scene.controls,environment:navigator.userAgent};
  },{start,end,base,trials:spec.trials,boundedIntervals:boundedIntervals&&!spec.stills_only,title:spec.title});
  const reports=[];
  for(const [index,values] of info.cases.entries()) {
    if(managed&&index<Number(process.env.DIRECTOR_SHOT_COMPLETED||0))continue;
    cancelled();
    const prefix="trial-"+(index+1);
    if(spec.stills_only){
      const count=Math.min(6,end-start),frames=count===1?[start]:Array.from({length:count},(_,i)=>start+Math.round(i*(end-start-1)/(count-1)));
      const time=performance.now(),stills=[];
      for(const t of frames){
        const jpeg=await page.evaluate(({index,t})=>{
          const {left,right,cases,pair}=window.live;right.update(cases[index]);const c=pair.getContext("2d");
          c.clearRect(0,0,pair.width,pair.height);c.drawImage(left.at(t),0,0);c.drawImage(right.at(t),left.width,0);
          return pair.toDataURL("image/jpeg",.95).split(",")[1];
        },{index,t});
        const filename=prefix+"-f"+t+".jpg";await writeFile(join(output,filename),Buffer.from(jpeg,"base64"));stills.push({frame:t,file:filename});
      }
      const verification=spec.verify?await page.evaluate(({frames,values,title})=>{
        const {create,Sampler}=window.SceneAPI;const fresh=new Sampler(create(title));fresh.update(values);
        const expected=new Map(frames.map(t=>[t,fresh.at(t).toDataURL()]));
        const order=[...frames].reverse().concat(frames[0]);
        try{for(const t of order)if(window.live.right.redrawAt(t).toDataURL()!==expected.get(t))throw Error("静帧重复取帧不一致，帧 "+t);}
        finally{fresh.dispose();}
        return {frames:order,identical:true,cache_bypassed:true};
      },{frames,values,title:spec.title}):null;
      const html=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'"><title>局部静帧比较</title><style>body{background:#171b21;color:#fff;font:14px system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px}img{width:100%;display:block}</style><h1>静帧对照：左基准，右候选</h1><main>${stills.map(x=>`<section><p>帧 ${x.frame}</p><img src="${x.file}" alt="帧 ${x.frame}"></section>`).join("")}</main>`;
      const sheet=prefix+"-sheet.html";await writeFile(join(output,sheet),html);
      reports.push({trial:index+1,values,stills,sheet,render_ms:Math.round(performance.now()-time),verification,verified_samples:spec.verify,full_interval_verified:false});
      continue;
    }
    const names=[prefix+".mp4",...[...new Set([start,Math.floor((start+end)/2),end-1])].map(t=>prefix+"-f"+t+".jpg")];
    const cache=spec.verify&&exe&&["fiber","shelter"].includes(spec.scene)&&!spec.save?await renderCache({
      root,browser:exe,renderer:"live-canvas",allowReuse:true,inputs:{code:digestCode,scene:spec.scene,
        source_hash:plan?.preview.source_hash,start,end,base:info.base,values,fps:info.fps,width:info.width,height:info.height,
        renderer_script:scriptDigest,output:"silent-pair-h264-crf16",names,interval:boundedIntervals}
    }):null;
    const hit=await cache?.restore(output,names,{fps:info.fps,frames:end-start,width:info.width,height:info.height});
    if(hit){
      const {stats:cached_stats,...proof}=hit.report;
      const report={...proof,trial:index+1,values,media:hit.media,render_ms:0,drawn_frames:[0,0],cached_stats,
        cache:"reused-verified",cache_key:cache.key,video:names[0]};
      reports.push(report);
      await verifySource();cancelled();
      if(managed)console.log(JSON.stringify(report));
      continue;
    }
    const pixels=cache?createHash("sha256"):null;
    if(managed)console.log(JSON.stringify({trial:index+1,phase:"rendering"}));
    const before=await page.evaluate(()=>[window.live.left.stats,window.live.right.stats]);
    const scratch=join(output,"frames-"+index);
    await mkdir(scratch);
    const time=performance.now();
    try {
      for(let t=start;t<end;t++) {
        cancelled();
        const rendered=await page.evaluate(({index,t,signature})=>{
          const {left,right,cases,pair}=window.live;
          const ctx=pair.getContext("2d");
          right.update(cases[index]);
          ctx.clearRect(0,0,pair.width,pair.height);
          ctx.drawImage(left.at(t),0,0);
          ctx.drawImage(right.at(t),left.width,0);
          return {jpeg:pair.toDataURL("image/jpeg",.95).split(",")[1],png:signature?pair.toDataURL():null};
        },{index,t,signature:!!pixels});
        if(pixels)pixels.update(rendered.png);
        const data=Buffer.from(rendered.jpeg,"base64");
        await writeFile(join(scratch,(t-start)+".jpg"),data);
        if(t===start||t===Math.floor((start+end)/2)||t===end-1)
          await writeFile(join(output,prefix+"-f"+t+".jpg"),data);
      }
      const stats=await page.evaluate(()=>({a:window.live.left.stats,b:window.live.right.stats}));
      const render_ms=Math.round(performance.now()-time);
      // Snapshot the render pass only. Exclude previous candidates and verification redraws.
      const drawn_frames=[stats.a.draws-before[0].draws,stats.b.draws-before[1].draws];
      if(managed)console.log(JSON.stringify({trial:index+1,phase:"verifying"}));
      const difference=spec.verify ? await page.evaluate(({start,end,values,title})=>{
        const {create,Sampler}=window.SceneAPI;
        const cold=new Sampler(create(title));
        cold.update(values);
        const changed=[];
        const anchors=[...new Set([start,Math.floor((start+end)/2),end-1])];
        const anchorPng=new Map();
        // Independent forward replay, including the unrendered lead-in.
        for(let t=0;t<end;t++) {
          const expected=cold.at(t);
          if(t<start)continue;
          const actual=expected.toDataURL();
          if(anchors.includes(t))anchorPng.set(t,actual);
          if(actual!==window.live.right.at(t).toDataURL())throw new Error("局部与顺序重算结果不同，帧 "+t);
          if(actual!==window.live.left.at(t).toDataURL())changed.push(t);
        }
        // Reorder and actually redraw, not merely hit the cached pixels.
        const order=[anchors.at(-1),anchors[0],anchors.at(-1),anchors[1]??anchors[0],anchors[0]];
        try{for(const t of order){
          if(window.live.right.redrawAt(t).toDataURL()!==anchorPng.get(t))throw new Error("非顺序重复取帧不一致，帧 "+t);
        }}finally{cold.dispose();}
        return {frames:changed.length,first:changed[0]??null,last:changed.at(-1)??null,repeat_seek:{frames:order,identical:true,cache_bypassed:true}};
      },{start,end,values,title:spec.title}):null;
      cancelled();
      if(managed)console.log(JSON.stringify({trial:index+1,phase:"encoding"}));
      const video=join(output,prefix+".mp4");
      await runFfmpeg(["-nostdin","-loglevel","error","-n","-framerate",String(info.fps),"-i",join(scratch,"%d.jpg"),
        "-c:v","libx264","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",video]);
      const media=await verifyVideoOutput(video,{fps:info.fps,frames:end-start,width:info.width,height:info.height});
      await verifySource();cancelled();
      const completed={trial:index+1,values,render_ms,media,stats,drawn_frames,difference,verified:spec.verify,video:prefix+".mp4"};
      if(cache){
        completed.cache=await cache.save(output,names,pixels.digest("hex"),completed);
        completed.cache_key=cache.key;
      }
      reports.push(completed);
      await verifySource();
      cancelled();
      if(managed)console.log(JSON.stringify(reports.at(-1)));
    } finally {await rm(scratch,{recursive:true,force:true});}
  }
  const report={scene:spec.scene,...(spec.title!==undefined&&{title:spec.title}),interval_cache:boundedIntervals&&!spec.stills_only?"shadow-verified":"suffix",run_id:spec.run_id??plan?.execution.shot_change.run_id,
    ...(plan&&{execution:plan.execution,environment_hash:plan.environment_hash,source_hash:plan.preview.source_hash,global_span:plan.global_span}),baseline_revision:previous?.latest,hash,start,end,...info,reports};
  await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
  if(spec.save) {
    const {fps,frames,assets,environment}=info;
    const receipt={source,hash,fps,frames,assets,environment,start,end,base:info.base,values:info.cases[spec.save.trial-1]};
    const saved=await action({action:"save",expected:spec.save.expected,receipt});
    report.revision=saved.revision;
    await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
  }
  if(!managed)console.log(JSON.stringify(report,null,2));
} finally {
  await browser.close();
  // A killed service cannot clean its own managed scratch. Only remove the
  // specific generated directory when our parent has actually exited.
  if(orphaned()&&/^shot-trial-[a-zA-Z0-9]{6}$/.test(output.split(/[\\/]/).at(-2)??"")&&
     output.split(/[\\/]/).at(-1)==="output")
    await rm(join(output,".."),{recursive:true,force:true,maxRetries:3});
}
