// Trusted local scenes only. HTTP requests can never choose or execute an entry point.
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
const spec=z.strictObject({
  scene:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  start:z.number().int().nonnegative(),end:z.number().int().positive(),
  base:params.optional(),trials:z.array(params).min(1).max(5),
  run_id:z.number().int().positive().optional(),
  save:z.strictObject({trial:z.number().int().min(1),expected:z.number().int().nonnegative()}).optional(),
  verify:z.boolean().default(true),
  stills_only:z.boolean().default(false).describe("仅渲染最多六个实拍姿态，先验证构图，不编码视频或保存为已通过试演"),
}).parse(JSON.parse(await readFile(file,"utf8")));
const output=resolve(folder);
const scenePath=join(root,"client/src/live/scenes",spec.scene+".live.ts");
const source=await readFile(scenePath,"utf8");
const hash=createHash("sha256").update(source).digest("hex");
async function action(fields) {
  const server=new URL(process.env.DIRECTOR_URL??"http://127.0.0.1:18735");
  if(server.protocol!=="http:"||!["127.0.0.1","localhost"].includes(server.hostname)||server.username||server.password)
    throw new Error("只能调用本机 Forma");
  const r=await fetch(new URL("/api/live-preview",server),{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({run_id:spec.run_id,scene:spec.scene,...fields}),signal:AbortSignal.timeout(15000)});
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
if(await readFile(scenePath,"utf8")!==source) throw new Error("构建期间源码变化，请重试");
await mkdir(output);
await writeFile(join(output,spec.scene+".live.ts"),source);
const exe=process.env.DIRECTOR_DEBUG_BROWSER;
const browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{channel:"msedge"})});
try {
  const page=await browser.newPage();
  await page.route("**/*",route=>route.abort());
  await page.addScriptTag({content:code});
  const info=await page.evaluate(({start,end,base,trials})=>{
    const {create,Sampler,checkedValues,defaults,checkSpan}=window.SceneAPI;
    const scene=create();
    checkSpan({start,end},scene.frames,scene.fps);
    const baseline=checkedValues(scene,{...defaults(scene),...base});
    const cases=trials.map(v=>checkedValues(scene,{...baseline,...v}));
    const left=new Sampler(scene),right=new Sampler(create());
    left.update(baseline);
    const pair=document.createElement("canvas");
    pair.width=2*left.width;pair.height=left.height+(left.height%2);
    window.live={left,right,pair,cases};
    return {fps:scene.fps,frames:scene.frames,width:pair.width,height:pair.height,base:baseline,
      cases,assets:scene.assets??[],controls:scene.controls,environment:navigator.userAgent};
  },{start,end,base,trials:spec.trials});
  const reports=[];
  for(const [index,values] of info.cases.entries()) {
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
      const verification=spec.verify?await page.evaluate(({frames,values})=>{
        const {create,Sampler}=window.SceneAPI;const fresh=new Sampler(create());fresh.update(values);
        const expected=new Map(frames.map(t=>[t,fresh.at(t).toDataURL()]));
        const order=[...frames].reverse().concat(frames[0]);
        try{for(const t of order)if(window.live.right.redrawAt(t).toDataURL()!==expected.get(t))throw Error("静帧重复取帧不一致，帧 "+t);}
        finally{fresh.dispose();}
        return {frames:order,identical:true,cache_bypassed:true};
      },{frames,values}):null;
      const html=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'"><title>局部静帧比较</title><style>body{background:#171b21;color:#fff;font:14px system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px}img{width:100%;display:block}</style><h1>静帧对照：左基准，右候选</h1><main>${stills.map(x=>`<section><p>帧 ${x.frame}</p><img src="${x.file}" alt="帧 ${x.frame}"></section>`).join("")}</main>`;
      const sheet=prefix+"-sheet.html";await writeFile(join(output,sheet),html);
      reports.push({trial:index+1,values,stills,sheet,render_ms:Math.round(performance.now()-time),verification,verified_samples:spec.verify,full_interval_verified:false});
      continue;
    }
    const scratch=join(output,"frames-"+index);
    await mkdir(scratch);
    const time=performance.now();
    try {
      for(let t=start;t<end;t++) {
        const jpeg=await page.evaluate(({index,t})=>{
          const {left,right,cases,pair}=window.live;
          const ctx=pair.getContext("2d");
          right.update(cases[index]);
          ctx.clearRect(0,0,pair.width,pair.height);
          ctx.drawImage(left.at(t),0,0);
          ctx.drawImage(right.at(t),left.width,0);
          return pair.toDataURL("image/jpeg",.95).split(",")[1];
        },{index,t});
        const data=Buffer.from(jpeg,"base64");
        await writeFile(join(scratch,(t-start)+".jpg"),data);
        if(t===start||t===Math.floor((start+end)/2)||t===end-1)
          await writeFile(join(output,prefix+"-f"+t+".jpg"),data);
      }
      const stats=await page.evaluate(()=>({a:window.live.left.stats,b:window.live.right.stats}));
      const render_ms=Math.round(performance.now()-time);
      const difference=spec.verify ? await page.evaluate(({start,end,values})=>{
        const {create,Sampler}=window.SceneAPI;
        const cold=new Sampler(create());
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
      },{start,end,values}):null;
      const video=join(output,prefix+".mp4");
      await runFfmpeg(["-nostdin","-loglevel","error","-n","-framerate",String(info.fps),"-i",join(scratch,"%d.jpg"),
        "-c:v","libx264","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",video]);
      const media=await verifyVideoOutput(video,{fps:info.fps,frames:end-start,width:info.width,height:info.height});
      reports.push({trial:index+1,values,render_ms,media,stats,difference,verified:spec.verify,video:prefix+".mp4"});
    } finally {await rm(scratch,{recursive:true,force:true});}
  }
  const report={scene:spec.scene,run_id:spec.run_id,baseline_revision:previous?.latest,hash,start,end,...info,reports};
  await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
  if(spec.save) {
    const {fps,frames,assets,environment}=info;
    const receipt={source,hash,fps,frames,assets,environment,start,end,base:info.base,values:info.cases[spec.save.trial-1]};
    const saved=await action({action:"save",expected:spec.save.expected,receipt});
    report.revision=saved.revision;
    await writeFile(join(output,"report.json"),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report,null,2));
} finally {await browser.close();}
