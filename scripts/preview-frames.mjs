import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const [requestPath,outPath,...extra]=process.argv.slice(2);
const previousPath=extra[0]==="--against"?extra[1]:undefined;
if(!requestPath||!outPath||!(extra.length===0||extra.length===2&&previousPath)) {
  console.error("用法：node scripts/preview-frames.mjs <请求.json> <新输出目录> [--against <之前的manifest.json>]");
  process.exit(2);
}
const server = new URL(process.env.DIRECTOR_URL??"http://127.0.0.1:18735");
if(server.protocol!=="http:"||!["127.0.0.1","localhost"].includes(server.hostname)||server.username||server.password) throw new Error("只能调用本机导演台");
const request = JSON.parse(await readFile(requestPath,"utf8"));
const before=previousPath?JSON.parse(await readFile(previousPath,"utf8")):null;
if(before) {
  if(!Number.isSafeInteger(before.center)||!Array.isArray(before.stills)||typeof before.timelineKey!=="string") throw new Error("无效的基准清单");
  request.at={frame:before.center};
  request.radius=before.radius;
  request.length=before.length;
}
const response=await fetch(new URL("/api/frame-preview",server),{method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify(request),signal:AbortSignal.timeout(25_000)});
const result=await response.json();
if(!response.ok||!result.ok) throw new Error(result.error??"取帧失败");
const current=result.data;
if(before && (before.source!==current.source||before.timelineKey!==current.timelineKey||before.center!==current.center||
  before.stills.length!==current.stills.length||current.stills.some((s,i)=>s.frame!==before.stills[i]?.frame))) {
  throw new Error("版本时间轴或取帧范围不同，拒绝把不同的帧当作对照");
}
const folder=resolve(outPath);
await mkdir(folder);
const manifest={...current,radius:request.radius??0,length:request.length,stills:[]};
const safeImage=/^data:image\/(jpeg|svg\+xml);base64,([a-z0-9+/]+={0,2})$/i;
for(const still of current.stills) {
  const data=safeImage.exec(still.image);
  if(!data) throw new Error("无效的预览图片");
  const file=`frame-${still.frame}.${data[1]==="jpeg"?"jpg":"svg"}`;
  await writeFile(resolve(folder,file),Buffer.from(data[2],"base64"),{flag:"wx"});
  manifest.stills.push({frame:still.frame,seconds:still.seconds,file});
}
await writeFile(resolve(folder,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
const escape=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const rows=[];
for(const [i,still] of current.stills.entries()) {
  let prior="";
  if(before) {
    const name=before.stills[i].file;
    if(typeof name!=="string"||!/^frame-[0-9]+\.(jpg|svg)$/.test(name)) throw new Error("无效的基准图片引用");
    const bytes=await readFile(resolve(dirname(previousPath),name));
    prior=`<img alt="基准" src="data:image/${name.endsWith(".jpg")?"jpeg":"svg+xml"};base64,${bytes.toString("base64")}">`;
  }
  rows.push(`<section><h2>第 ${still.frame} 帧 · ${still.seconds.toFixed(3)} 秒</h2><div>${prior}<img alt="当前" src="${escape(still.image)}"></div></section>`);
}
await writeFile(resolve(folder,"compare.html"),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>指定帧预览</title><style>body{background:#141923;color:white;font-family:system-ui;max-width:1400px;margin:20px auto;padding:0 16px}section div{display:flex;gap:8px}img{min-width:0;max-width:640px;flex:1;object-fit:contain}</style><h1>${escape(current.label)}</h1><p>${before?`左：${escape(before.version)}　右：`:""}${escape(current.version)}${before&&before.version===current.version?"（同一版本）":""}</p>${rows.join("")}</html>\n`,{flag:"wx"});
console.log(JSON.stringify({ok:true,version:current.version,center:current.center,frames:manifest.stills.map(s=>s.frame),output:folder}));
