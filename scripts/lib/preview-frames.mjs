import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export async function saveFramePreview(input,outPath,previousPath) {
  const request={...input};
  const server = new URL(process.env.DIRECTOR_URL??"http://127.0.0.1:18735");
  if(server.protocol!=="http:"||!["127.0.0.1","localhost"].includes(server.hostname)||server.username||server.password) throw new Error("只能调用本机 Forma");
  const before=previousPath?JSON.parse(await readFile(previousPath,"utf8")):null;
  if(before) {
    if(!Number.isSafeInteger(before.center)||!Array.isArray(before.stills)||typeof before.timelineKey!=="string") throw new Error("无效的基准清单");
    request.at={frame:before.center};
    request.radius=before.radius;
    request.length=before.length;
    request.sheet=before.sheet;
    request.loop_check=before.loop_check;
  }
  const response=await fetch(new URL("/api/frame-preview",server),{method:"POST",headers:await (await import("./control-auth.mjs")).controlAuthHeaders(server,{"Content-Type":"application/json"}),
    body:JSON.stringify(request),signal:AbortSignal.timeout(25_000)});
  const result=await response.json();
  if(!response.ok||!result.ok) throw new Error(result.error??"取帧失败");
  const current=result.data;
  if(before && (before.source!==current.source||before.timelineKey!==current.timelineKey||before.center!==current.center||before.preview_width!==current.preview_width||
    before.stills.length!==current.stills.length||current.stills.some((s,i)=>s.frame!==before.stills[i]?.frame))) {
    throw new Error("版本时间轴或取帧范围不同，拒绝把不同的帧当作对照");
  }
  const folder=resolve(outPath);
  await mkdir(folder);
  const manifest={...current,radius:request.radius??0,length:request.length,sheet:request.sheet,loop_check:request.loop_check,stills:[]};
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
  const loop=current.loop_diagnostics;
  const loopNote=loop?`<p>循环接缝差值 ${loop.seam_delta_pp}pp（片内p90 ${loop.interior_delta_p90_pp}pp）；相邻差分突变 ${loop.position_outlier||loop.movement_outlier?"建议复核":"未见明显离群"}。这是提示而非验收结论。</p>`:"";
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
  await writeFile(resolve(folder,"compare.html"),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>指定帧预览</title><style>body{background:#141923;color:white;font-family:system-ui;max-width:1400px;margin:20px auto;padding:0 16px}main{display:${request.sheet&&!before?"grid":"block"};grid-template-columns:repeat(auto-fit,minmax(min(100%,${current.preview_width??320}px),1fr));gap:12px}section div{display:flex;gap:8px}img{min-width:0;max-width:${current.preview_width??640}px;width:100%;flex:1;object-fit:contain}</style><h1>${escape(current.label)}</h1><p>${before?`左：${escape(before.version)}　右：`:""}${escape(current.version)}${before&&before.version===current.version?"（同一版本）":""}</p>${loopNote}<main>${rows.join("")}</main></html>\n`,{flag:"wx"});
  return {ok:true,version:current.version,center:current.center,frames:manifest.stills.map(s=>s.frame),...(loop&&{loop_diagnostics:loop}),output:folder};
}

// Only an explicit response to the current requirement can supply the comparison.
export async function annotationFrames(focus, getBatches) {
  const {annotation,source,target,run_id}=focus;
  if (!annotation || !target || target.kind==="audio") return;
  const frame=target.kind==="geometry" ? target.anchor.frame : target.frame;
  if (source?.status!=="ready" || !source.batch_id || !/\.mp4$/i.test(source.output?.ref??"") ||
      ![run_id,annotation.id,frame].every(n=>Number.isSafeInteger(n)&&n>=0)) return;
  let original;
  try {
    const root=resolve("work","annotation-frames");
    await mkdir(root,{recursive:true});
    const folder=await mkdtemp(resolve(root,run_id+"-"+annotation.id+"-"));
    const capture=(batch_id,ref,name,against)=>saveFramePreview({
      source:{kind:"video",run_id,batch_id,ref},at:{frame},radius:6
    },resolve(folder,name),against);
    original=await capture(source.batch_id,source.output.ref,"original");
    const batches=await getBatches();
    const index=batches.findIndex(batch=>batch.id===source.batch_id);
    const reply=index<0 ? null : batches.slice(index+1).findLast(batch=>
      batch.responds_to.includes(annotation.id) && batch.response_versions?.[annotation.id]===annotation.req_version);
    if (!reply) return {status:"ready",original};
    const outputs=reply.outputs.filter(out=>/\.mp4$/i.test(out.ref));
    if (outputs.length!==1 || outputs[0].ref===source.output.ref)
      return {status:"ready",original,comparison_error:"回应批次没有唯一的新 MP4"};
    const revised=await capture(reply.id,outputs[0].ref,"revised",resolve(original.output,"manifest.json"));
    return {status:"ready",original,revised,comparison:resolve(revised.output,"compare.html")};
  } catch (error) {
    return original ? {status:"ready",original,comparison_error:error.message} : {status:"unavailable",reason:error.message};
  }
}
