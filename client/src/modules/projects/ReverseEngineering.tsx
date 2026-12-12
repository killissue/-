import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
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
        <video key={clip.id} className="w-full rounded-md" style={{maxHeight:"55vh",background:"#161616"}} aria-label="参考视频预览"
          src={`/api/reverse-video/file?project=${projectId}&id=${clip.id}`} controls preload="metadata" playsInline
          onTimeUpdate={event=>setTime(event.currentTarget.currentTime)}/>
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
      </>}
    </section>
    <div className="flex flex-wrap items-center gap-2">
      <GhostButton disabled={download.isPending||!clips.length} onClick={()=>download.mutate()}>导出蒸馏草稿</GhostButton>
      <span className="text-xs" style={{color:"var(--dim)"}}>收集下方文稿、片段、阶段观察和标记；不导出原视频，也不自动入库。</span>
      {download.isError&&<p role="alert">{download.error.message}</p>}
    </div>
  </section>;
}
