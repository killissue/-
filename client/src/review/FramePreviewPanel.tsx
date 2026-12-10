import { useRef, useState } from "react";
import { canCompareFramePreviews, type FramePreview, type FramePreviewInput } from "../../../shared/frame-preview";
import { timecode, type Asset } from "./model";
import "./frame-preview.css";

type Sketch={id:string;projectId:number};
export function FramePreviewPanel({ runId, asset, frame, sketch }:{
  runId:number;asset:Asset|null;frame:number;sketch?:Sketch;
}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [current,setCurrent]=useState<FramePreview|null>(null),[base,setBase]=useState<FramePreview|null>(null);
  const [baselineRadius,setBaselineRadius]=useState(0),[currentRadius,setCurrentRadius]=useState(0);
  const guard=useRef(false);
  const video=asset?.type==="video" && /^(?:deliverables|viz3d-run)\/.+\.mp4$/i.test(asset.ref)?asset:null;
  if(!video&&!sketch&&!current) return null;
  async function capture(kind:"video"|"sketch",radius:number,compare=false) {
    if(guard.current) return;
    const source:FramePreviewInput["source"]|null=kind==="video"&&video
      ?{kind,run_id:runId,batch_id:video.batchId,ref:video.ref}
      :kind==="sketch"&&sketch?{kind,project_id:sketch.projectId,sketch_id:sketch.id}:null;
    if(!source) return;
    const at=compare&&base?base.center:frame;
    guard.current=true;setBusy(true);setError("");
    try {
      const response=await fetch("/api/frame-preview",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({source,at:{frame:at},radius} satisfies FramePreviewInput),signal:AbortSignal.timeout(22_000)});
      const result=await response.json() as {ok?:boolean;data?:FramePreview;error?:string};
      if(!response.ok||!result.ok||!result.data) throw new Error(result.error??"取帧失败");
      if(base && !canCompareFramePreviews(base,result.data)) setError("版本的时间轴或帧组不同，不能并排。原基准仍保留。");
      setCurrent(result.data);setCurrentRadius(radius);
    } catch(error) {setError(error instanceof Error?error.message:"取帧失败");}
    finally {guard.current=false;setBusy(false);}
  }
  const comparable=Boolean(current&&base&&canCompareFramePreviews(base,current));
  return <details className="review-frame-preview">
    <summary>指定帧预览</summary>
    <div className="review-frame-buttons">
      {video?<><button type="button" disabled={busy} onClick={()=>void capture("video",0)}>取当前帧</button>
        <button type="button" disabled={busy} onClick={()=>void capture("video",6)}>前后各 6 帧</button></>:null}
      {sketch?<><button type="button" disabled={busy} onClick={()=>void capture("sketch",0)}>取草图当前帧</button>
        <button type="button" disabled={busy} onClick={()=>void capture("sketch",6)}>草图前后各 6 帧</button></>:null}
      {current&&!base?<button type="button" disabled={busy} onClick={()=>{setBase(current);setBaselineRadius(currentRadius);}}>固定为对照基准</button>:null}
      {base?<><button type="button" disabled={busy||(base.source==="video"?!video:!sketch)}
        onClick={()=>void capture(base.source,baselineRadius,true)}>按基准时间重抓</button>
        <button type="button" disabled={busy} onClick={()=>{setBase(null);setError("");}}>取消对照</button></>:null}
    </div>
    {busy?<p role="status">正在取帧…</p>:null}
    {error?<p role="alert">{error}</p>:null}
    {current?<p className="review-muted">{current.source==="sketch"?"设计画布 SVG（不是正式渲染）":"原始 MP4 帧"} · {current.label} · {current.scene} · {current.version}
      {base?<><br/>基准：{base.label} · {base.version}{comparable&&base.version===current.version?"（同一版本）":""}</>:null}
    </p>:null}
    {current?<div className="review-frame-images">
      {current.stills.map((still,i)=><div key={still.frame} className="review-frame-pair" data-paired={comparable}>
        {comparable?<img src={base!.stills[i]!.image} alt={`基准第 ${still.frame} 帧`}/>:null}
        <img src={still.image} alt={`当前第 ${still.frame} 帧`}/>
        <span>{timecode(still.frame,current.fps)} · 第 {still.frame} 帧（从 0 开始）</span>
      </div>)}
    </div>:null}
  </details>;
}
