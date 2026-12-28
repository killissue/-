import {TrialReview} from "../CreativeTrials";
import { useEffect, useRef, useState } from "react";
import { canCompareFramePreviews, type FramePreview, type FramePreviewInput } from "../../../shared/frame-preview";
import { around, type Span } from "../../../shared/live-preview";
import type { Asset, Timeline } from "../review/model";
import { PairPlayer, RangeEditor } from "./Player";
import { apiFetch } from "../control-auth";

export type Sources={projectId:number;runId:number; frame:number; asset:Asset|null; videos:Asset[]; timeline:Timeline;
  sketch?:{projectId:number;id:string;fps:number;total:number}};
type Source=FramePreviewInput["source"];

function Images({a,b,blind}:{a:string;b:string;blind?:boolean}) {
  const front=useRef<HTMLCanvasElement>(null),back=useRef<HTMLCanvasElement>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let stale=false;
    const load=async (src:string)=>{
      const img=new Image();
      img.src=src;
      await img.decode();
      return img;
    };
    // Only present complete pairs. Neither side can run ahead of the other.
    void Promise.all([load(a),load(b)]).then(images=>{
      if(stale) return;
      [front,back].forEach((ref,i)=>{
        const canvas=ref.current!, img=images[i]!;
        const scale=Math.min(1,640/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width=Math.round(img.naturalWidth*scale);
        canvas.height=Math.round(img.naturalHeight*scale);
        canvas.getContext("2d")!.drawImage(img,0,0,canvas.width,canvas.height);
      });
      setError(false);
    }).catch(()=>{if(!stale) setError(true);});
    return ()=>{stale=true;};
  },[a,b]);
  return <><figure><canvas ref={front} aria-label={blind?"A 取帧":"基准取帧"}/></figure>
    <figure><canvas ref={back} aria-label={blind?"B 取帧":"当前取帧"}/></figure>{error&&<span role="alert">图片解码失败</span>}</>;
}

export function Recorded({projectId,runId,frame,asset,videos,timeline,sketch}:Sources) {
  const ordered=[...videos].sort((a,b)=>a.batchIndex-b.batchIndex);
  const b=ordered.find(x=>x.key===asset?.key && ordered.some(v=>v.batchIndex<x.batchIndex))??ordered.at(-1);
  const [before,selectBefore]=useState(ordered.reverse().find(x=>x.ref!==b?.ref && x.batchIndex<=(b?.batchIndex??0))?.key??b?.key??"");
  const [after,selectAfter]=useState(b?.key??"");
  const [earlier,selectEarlier]=useState("");
  const {fps,total}=sketch??timeline;
  const [span,setSpan]=useState(()=>{
    const scene=!sketch&&timeline.scenes.find(s=>frame>=s.start&&frame<s.start+s.dur);
    const low=scene?scene.start:0;
    const cut=around(frame-low,scene?scene.dur:total,fps);
    return {start:cut.start+low,end:cut.end+low};
  });
  const [pair,setPair]=useState<[FramePreview,FramePreview]|null>(null);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const task=useRef<AbortController|null>(null);
  const pinned=useRef<{key:string;data:FramePreview}|null>(null);
  function video(key:string):Source {
    const v=videos.find(x=>x.key===key);
    if(!v) throw new Error("请选择已登记的 MP4");
    return {kind:"video",run_id:runId,batch_id:v.batchId,ref:v.ref};
  }
  async function capture(clip:Span) {
    task.current?.abort();
    const signal=(task.current=new AbortController()).signal;
    setError("");setBusy(true);setPair(null);
    const get=async(source:Source)=>{
      const response=await apiFetch("/api/frame-preview",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({source,at:{frame:clip.start},length:clip.end-clip.start} satisfies FramePreviewInput),
        signal:AbortSignal.any([signal,AbortSignal.timeout(25_000)])});
      const result=await response.json() as {ok:boolean;error?:string;data:FramePreview};
      if(!response.ok||!result.ok) throw new Error(result.error||"区间取样失败");
      return result.data;
    };
    try {
      if(!sketch && videos.find(x=>x.key===before)?.ref===videos.find(x=>x.key===after)?.ref) throw Error("请选择两份不同的视频");
      const draft=sketch?{kind:"sketch" as const,project_id:sketch.projectId,sketch_id:sketch.id}:undefined;
      const src=draft?{...draft,...(earlier?{revision:Number(earlier)}:{})}:video(before);
      const key=JSON.stringify([clip,src]);
      const a=pinned.current?.key===key?pinned.current.data:await get(src);
      if(signal.aborted) return;
      pinned.current={key,data:a};
      const current=await get(draft??video(after));
      if(signal.aborted) return;
      if(!canCompareFramePreviews(a,current)||a.fps!==fps||a.stills.length!==clip.end-clip.start)
        throw new Error("时间轴或帧号不一致，无法同步对照");
      setPair([a,current]);
    } catch(e) {if(!signal.aborted) setError((e as Error).message);}
    finally {if(!signal.aborted) setBusy(false);}
  }
  useEffect(()=>{
    if(!sketch)void capture(span);
    return ()=>task.current?.abort();
  },[]);
  const [voting,setVoting]=useState(false);
  const left=videos.find(v=>v.key===before),right=videos.find(v=>v.key===after);
  const options=videos.map(v=><option key={v.key} value={v.key}>第 {v.batchIndex+1} 批 · {v.label}</option>);
  return <>
    <p>{sketch?"填写旧修订号，与当前草图同步对照。":"左右画面同步播放，区间需在同一镜头内。"}</p>
    <fieldset className="lp-stack" disabled={busy}>
      <div className="lp-row">
        {sketch?<label>基准草图修订 <input type="number" min={1} placeholder="当前" value={earlier}
          onChange={e=>{selectEarlier(e.target.value);setPair(null);}}/></label>:<>
          <label>修改前 <select value={before} onChange={e=>{selectBefore(e.target.value);setPair(null);setError('');}}>{options}</select></label>
          <label>修改后 <select value={after} onChange={e=>{selectAfter(e.target.value);setPair(null);setError('');}}>{options}</select></label>
        </>}
      </div>
      <RangeEditor span={span} total={total} fps={fps} change={next=>{setSpan(next);void capture(next);}}/>
      <div className="lp-row">
        <button type="button" className="lp-action" onClick={()=>void capture(span)}>{sketch?(pinned.current?"刷新当前草图":"对照草图"):"更新对照"} · {span.start}–{span.end-1} 帧</button>
        {sketch&&pinned.current&&<button type="button" onClick={()=>{pinned.current=null;setPair(null);setError("");selectEarlier("");}}>清除基准</button>}
      </div>
    </fieldset>
    {busy&&<p role="status">正在核对原始帧和时间戳…</p>}
    {error&&<p role="alert">{error}</p>}
    {pair&&!sketch&&left?.batchId&&right?.batchId&&<>
      <button type="button" className="lp-action" onClick={()=>setVoting(true)}>片段盲评</button>
      {voting&&<TrialReview project={projectId} initial="version" source={{type:"video",model:"",clip:{
        run_id:runId,base:{batch:left.batchId,ref:left.ref},variant:{batch:right.batchId,ref:right.ref},...span,fps}}}
        close={()=>setVoting(false)} display={swap=><div className="lp-dialog">
          <PairPlayer span={span} fps={fps} initial={frame} display={{
            a:"",b:"",draw:t=><Images blind a={pair[swap?1:0].stills[t-span.start]!.image}
              b={pair[swap?0:1].stills[t-span.start]!.image}/>
          }}/></div>}/>}
    </>}
    {pair&&!voting&&<PairPlayer span={span} fps={fps} initial={frame} display={{
      a:"修改前 · "+pair[0].version,b:"修改后 · "+pair[1].version,
      draw:t=><Images a={pair[0].stills[t-span.start]!.image} b={pair[1].stills[t-span.start]!.image}/>
    }}/>}
  </>;
}
