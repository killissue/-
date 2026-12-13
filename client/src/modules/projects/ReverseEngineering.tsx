import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { motionKit } from "../../../../server/src/motion-kit";
import type { ReverseSource } from "../../../../shared/reverse-engineering";
import type { ReverseClip } from "../../../../server/src/reverse-video";
import { GhostButton, copyText, downloadText, useInvalidate } from "../../app/shared";

async function request<T>(url:string, init?:RequestInit):Promise<T> {
  const response=await fetch(url,init);
  const body=await response.json().catch(()=>null);
  if (!response.ok || !body?.ok) throw new Error(body?.error ?? "参考视频请求失败");
  return body.data as T;
}

export function ReverseEngineering({projectId,title,onOpenPlan}:{projectId:number;title:string;onOpenPlan:()=>void}) {
  const url=`/api/reverse-video?project=${projectId}`;
  const list=useQuery({queryKey:["reverse-reference",projectId],queryFn:()=>request<ReverseClip[]>(url)});
  const [selected,setSelected]=useState("");
  const [time,setTime]=useState(0);
  const [copied,setCopied]=useState(false);
  const [start,setStart]=useState("0");
  const [end,setEnd]=useState<string|null>(null);
  const invalidate=useInvalidate();
  const segment=useMutation({mutationFn:(source:{id:string;start:number;end:number})=>request<{id:number}>(
    `/api/reverse-video/segment?project=${projectId}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source})}),
    onSuccess:()=>invalidate()});
  const download=useMutation({mutationFn:()=>request<unknown>(`/api/reverse-video/export?project=${projectId}`),
    onSuccess:data=>downloadText(`蒸馏草稿-${projectId}.json`,JSON.stringify(data,null,2))});
  const fileInput=useRef<HTMLInputElement>(null);
  const upload=useMutation({mutationFn:(file:File)=>{
    const body=new FormData();body.append("file",file);
    return request<ReverseClip>(url,{method:"POST",body});
  },onSuccess:async clip=>{setSelected(clip.id);setTime(0);setStart("0");setEnd(null);segment.reset();await list.refetch();}});
  const clips=list.data ?? [];
  const clip=clips.find(item=>item.id===selected) ?? clips[0];
  const marker=clip && `逆向项目 #${projectId} · ${clip.title} · ${time.toFixed(2)}s · 参考 ${clip.id.slice(0,12)}`;
  const stop=end===null ? clip?.duration ?? 0 : Number(end);
  return <section className="mb-4 grid gap-4" aria-label="视频逆向工程">
    <header>
      <p className="review-eyebrow">视频逆向工程</p>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-sm" style={{color:"var(--dim)"}}>先看片和定位证据，再拆解能迁移的做法。这里的参考片不是成片，不会自动改任何项目风格。</p>
    </header>
    <section className="grid gap-3 rounded-lg border p-4" aria-label="逆向工程参考片">
      <h3 className="text-base font-semibold">导入参考视频</h3>
      <input ref={fileInput} type="file" accept=".mp4,.webm,video/mp4,video/webm" hidden aria-label="选择参考视频文件"
        onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if (file) upload.mutate(file);}} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="app-button is-primary" disabled={upload.isPending} onClick={()=>fileInput.current?.click()}>
          {upload.isPending?"正在核验参考片…":"选择参考视频"}
        </button>
        <span className="text-xs" style={{color:"var(--dim)"}}>MP4 / WebM · 最多 12 MiB，最长 3 分钟 · 只存工作台本地</span>
      </div>
      {(upload.isError||list.isError) && <p role="alert">{upload.error?.message ?? list.error?.message}</p>}
      {clip && <>
        <label className="grid gap-1 text-sm">参考片
          <select className="max-w-full" aria-label="当前参考片" value={clip.id} onChange={event=>{setSelected(event.target.value);setTime(0);setCopied(false);setStart("0");setEnd(null);segment.reset();}}>
            {clips.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <ReferencePlayer key={projectId+clip.id} projectId={projectId} clip={clip} onTime={setTime}/>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{time.toFixed(2)} / {clip.duration.toFixed(2)} 秒 · {clip.width} × {clip.height}</span>
          <GhostButton onClick={async()=>{if(marker){setCopied(await copyText(marker));}}}>复制证据时刻</GhostButton>
          {copied && <span role="status">已复制</span>}
        </div>
        <div className="grid gap-2 rounded border p-3">
          <p className="text-sm font-semibold">分段写入视觉规划</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs">片段起点（秒）<input className="w-24" aria-label="片段起点（秒）" type="number" min="0" step=".01" value={start} onChange={e=>setStart(e.target.value)}/></label>
            <GhostButton onClick={()=>setStart(String(Math.floor(time*100)/100))}>设当前为起点</GhostButton>
            <label className="grid gap-1 text-xs">片段终点（秒）<input className="w-24" aria-label="片段终点（秒）" type="number" min="0" step=".01" value={end??Math.floor(clip.duration*100)/100} onChange={e=>setEnd(e.target.value)}/></label>
            <GhostButton onClick={()=>setEnd(String(Math.floor(time*100)/100))}>设当前为终点</GhostButton>
          </div>
          <div className="flex flex-wrap gap-2">
            <GhostButton disabled={segment.isPending||!start||end===""||Number(start)<0||stop>clip.duration||stop-Number(start)<.1}
              onClick={()=>segment.mutate({id:clip.id,start:Number(start),end:stop})}>加入视觉规划</GhostButton>
            <GhostButton onClick={onOpenPlan}>打开视觉规划</GhostButton>
          </div>
          {segment.isSuccess&&<p role="status">已创建场景卡。用场景标记指出要着重分析的位置。</p>}
          {segment.isError&&<p role="alert">{segment.error.message}</p>}
        </div>
        <MotionStudy key={JSON.stringify([projectId,clip.id,start,end])} projectId={projectId}
          source={{id:clip.id,start:Number(start),end:stop}} valid={!!start && stop<=clip.duration && Number(start)>=0}/>
      </>}
    </section>
    <div className="flex flex-wrap items-center gap-2">
      <GhostButton disabled={download.isPending||!clips.length} onClick={()=>download.mutate()}>导出蒸馏草稿</GhostButton>
      <span className="text-xs" style={{color:"var(--dim)"}}>收集下方文稿、片段、阶段观察和标记；不导出原视频，也不自动入库。</span>
      {download.isError&&<p role="alert">{download.error.message}</p>}
    </div>
  </section>;
}

type Format="mp4"|"webm";
function ReferencePlayer({projectId,clip,onTime}:{projectId:number;clip:ReverseClip;onTime:(seconds:number)=>void}) {
  const [format,setFormat]=useState<Format|null>(null);
  const [failed,setFailed]=useState(false);
  const player=useRef<HTMLVideoElement>(null);
  const cursor=useRef(0);
  const resume=useRef(false);
  const pending=useRef(false);
  const preview=useMutation({
    mutationFn:(target:Format)=>request<{format:Format}>(`/api/reverse-video/preview?project=${projectId}`,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:clip.id,format:target})}),
    onSuccess:data=>{setFailed(false);setFormat(data.format)},
    onSettled:()=>{pending.current=false}
  });
  function convert() {
    const video=player.current;
    if (!video || pending.current) return;
    pending.current=true;
    resume.current=!video.paused;
    video.pause();
    const preferMp4=video.canPlayType('video/mp4; codecs="avc1.42E01E"');
    preview.mutate(format==="mp4"||(!format&&!preferMp4)?"webm":"mp4");
  }
  function unavailable() {
    if(format) setFailed(true);
    else if(!preview.isError) convert();
  }
  const src=`/api/reverse-video/file?project=${projectId}&id=${clip.id}`+(format?"&preview="+format:"");
  return <>
    <video key={src} ref={player} className="w-full rounded-md" aria-label="参考视频预览" src={src}
      style={{display:"block",maxHeight:"55vh",minHeight:150,objectFit:"contain",background:"#161616"}}
      controls preload="auto" playsInline onError={unavailable}
      onLoadedMetadata={event=>{
        const video=event.currentTarget;
        if(!video.videoWidth||!video.videoHeight) return unavailable();
        if(cursor.current>0) video.currentTime=Math.min(cursor.current,clip.duration);
        if(resume.current) void video.play().catch(()=>{});
      }}
      onTimeUpdate={event=>{
        const video=event.currentTarget;
        if(video.videoWidth && !pending.current){cursor.current=video.currentTime;onTime(video.currentTime)}
      }}/>
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <GhostButton disabled={preview.isPending} onClick={convert}>{format?"换一种兼容格式":"切换兼容播放"}</GhostButton>
      {format&&<GhostButton disabled={preview.isPending} onClick={()=>{resume.current=false;setFormat(null);setFailed(false);preview.reset()}}>返回原片</GhostButton>}
      {preview.isPending?<span role="status">正在本地生成兼容预览…</span>
        :preview.isError?<span role="alert">{preview.error.message}</span>
        :failed?<span role="alert">浏览器无法显示该格式，请换一种兼容格式。</span>
        :format?<span role="status">兼容播放 · {format.toUpperCase()}，分析仍用原片</span>
        :<span>黑屏或只有声音时可切换，保留原片。</span>}
    </div>
  </>;
}

type Kit=ReturnType<typeof motionKit>;
async function downloadKit(kit:Kit) {
  const {ZipWriter,BlobWriter,TextReader}=await import("@zip.js/zip.js");
  const writer=new ZipWriter(new BlobWriter("application/zip"),{useWebWorkers:false});
  for (const [path,text] of Object.entries(kit.files))
    await writer.add(kit.slug+"/"+path,new TextReader(text));
  const url=URL.createObjectURL(await writer.close());
  const a=document.createElement("a");
  a.href=url;
  a.download=kit.slug+"-draft.zip";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function MotionStudy({projectId,source,valid}:{projectId:number;source:ReverseSource;valid:boolean}) {
  const [region,setRegion]=useState([0,0,100,100]);
  const [caseId,setCaseId]=useState("");
  const [license,setLicense]=useState("");
  const [copied,setCopied]=useState(false);
  const post=<T,>(proposal?:unknown)=>request<T>(`/api/reverse-video/motion?project=${projectId}`,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source,region,proposal})});
  const study=useMutation({mutationFn:()=>post<{key:string;preview:string;kit:Kit|null}>(),gcTime:0});
  const proposal=useMutation({mutationFn:()=>post<{id:number}>({key:study.data?.key,caseId:Number(caseId),license})});
  const download=useMutation({mutationFn:downloadKit});
  const kit=study.data?.kit;
  const length=source.end-source.start;
  const [x,y,w,h]=region;
  const allowed=valid&&length>=.5&&length<=3.000001;
  const inFrame=x!>=0&&y!>=0&&w!>=5&&h!>=5&&x!+w!<=100&&y!+h!<=100;
  function reset(){study.reset();proposal.reset();download.reset();setCopied(false)}
  return <section className="grid min-w-0 gap-3 rounded border p-3" aria-label="轨迹复演">
    <h3 className="font-semibold">轨迹复演</h3>
    <p className="text-sm">沿用上方起止时间，选取 0.5–3 秒。适合纯色背景上的单个主体，观察框需包住完整路径，边缘留白。</p>
    <div className="flex flex-wrap items-end gap-3">
      {["左","上","宽","高"].map((name,i)=><label key={name} className="grid gap-1 text-xs">{name}（%）
        <input type="number" min={i<2?0:5} max="100" className="w-20" value={region[i]} disabled={study.isPending}
          onChange={e=>{reset();setRegion(region.map((n,j)=>j===i?Number(e.target.value):n))}}/>
      </label>)}
      <GhostButton disabled={!allowed||!inFrame||study.isPending||proposal.isPending}
        onClick={()=>{reset();study.mutate()}}>{study.isPending?"正在追踪…":"重建并对照"}</GhostButton>
    </div>
    {!allowed&&<p className="text-xs">请把片段长度调到 0.5–3 秒以内。</p>}
    {!inFrame&&<p role="alert">观察框不能越界，宽高至少为 5%。</p>}
    {study.isError&&<p role="alert">{study.error.message}</p>}
    {study.data&&<>
      <iframe className="w-full rounded" style={{height:520}} sandbox="allow-scripts" title="原片、重建与迁移同步试演" srcDoc={study.data.preview}/>
      {!kit?<p role="alert">留出帧均方根误差超过 1.5 px 或最大误差超过 3 px。请调整观察框或缩短片段后重试。</p>:<>
        <div className="flex flex-wrap items-center gap-2">
          <GhostButton disabled={download.isPending} onClick={()=>download.mutate(kit)}>导出动作草稿 ZIP</GhostButton>
          <span className="text-xs">含轨迹、源码、离线预览和测试，不含原片。通过误差检查后仍需独立迁移验收。</span>
        </div>
        {download.isError&&<p role="alert">{download.error.message}</p>}
        <details>
          <summary>关联已确认的优势案件，提交入库建议</summary>
          <div className="mt-2 grid gap-2 text-sm">
            <p>用下方编号作为试验变量，完成同片段原题与异题的四份对照。两份候选均需人工保留并确认案件。</p>
            <code className="break-all text-xs">{kit.variable}</code>
            <div className="flex flex-wrap items-end gap-2">
              <GhostButton onClick={async()=>setCopied(await copyText(kit.variable))}>{copied?"已复制":"复制试验变量"}</GhostButton>
              <label className="grid gap-1">案件编号<input type="number" className="w-24" min="1" value={caseId} onChange={e=>setCaseId(e.target.value)}/></label>
              <label className="grid gap-1">来源许可<input maxLength={200} value={license} onChange={e=>setLicense(e.target.value)}/></label>
              <GhostButton disabled={!license.trim()||!(Number(caseId)>0)||proposal.isPending||proposal.isSuccess}
                onClick={()=>proposal.mutate()}>提交入库建议</GhostButton>
            </div>
            {proposal.isError&&<p role="alert">{proposal.error.message}</p>}
            {proposal.data&&<p role="status">建议 #{proposal.data.id} 已提交，等待审核。</p>}
          </div>
        </details>
      </>}
    </>}
  </section>;
}
