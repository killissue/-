import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { MotionMarks, referenceSecond } from "../MotionMarks";
import { motionFps, motionKinds, type MotionAnalysis, type MotionReference } from "../../../shared/motion-reference";
import { mediaHref, type Asset } from "./model";

type Target = { asset: Asset; fps: number; endFrame: number; seek: (frame:number)=>void };
type Point = MotionAnalysis["points"][number];

function ComparePlayers({reference,asset,fps,endFrame,seek}: {reference: MotionReference}&Target) {
  const [point,setPoint]=useState<Point|null>(null);
  const [clipFailed,setClipFailed]=useState(false);
  const original=useRef<HTMLVideoElement>(null);
  const proposed=useRef<HTMLVideoElement>(null);
  const collection=useQuery({ queryKey:["collections","reference",reference.collection_id],
    queryFn:()=>api.getCollection({id:reference.collection_id}),retry:false });
  const file=!collection.isError&&collection.data?.kind==="video"&&collection.data.available?collection.data.media.file:null;
  const href=mediaHref(asset.ref,location.origin);
  const {analysis}=reference;
  const target=(marker:Point)=>reference.target_start_frame+Math.round(marker.frame*fps/motionFps);
  const within=(marker:Point)=>target(marker)>=asset.start&&target(marker)<endFrame;
  const move=(video:HTMLVideoElement|null,time:number)=>{
    if(!video?.readyState) return;
    video.pause();
    video.currentTime=Math.min(time,Math.max(0,video.duration-0.001));
  };
  return <>
    <div className="motion-pair">
      <figure><figcaption>收藏参考 · {reference.title}</figcaption>
        {file&&!clipFailed?<video ref={original} controls muted playsInline preload="metadata" aria-label="参考视频"
          src={`/collection-media/${file}`} onError={()=>setClipFailed(true)}
          onLoadedMetadata={()=>move(original.current,point?referenceSecond(analysis,point):analysis.range.start)}/>
          : collection.isPending?<p role="status">正在读取收藏视频…</p>:<p>收藏视频无法读取，仍可查看已保存的关键帧。</p>}
      </figure>
      <figure><figcaption>当前交付 · {asset.label}</figcaption>
        {href?<video ref={proposed} aria-label="当前交付对照视频" src={href} controls muted playsInline preload="metadata"
          onLoadedMetadata={()=>move(proposed.current,point?(target(point)-asset.start)/fps:Math.max(0,(reference.target_start_frame-asset.start)/fps))}/>:null}
      </figure>
    </div>
    <p className="motion-subtle">点候选标记，同时定位参考视频和审片时间轴；证据帧只定位参考视频。</p>
    <MotionMarks analysis={analysis} available={within} {...(file&&!clipFailed ? {
      onReviewFrame:(frame:number)=>move(original.current,referenceSecond(analysis,{frame})),
    } : {})} onLocate={marker=>{
      setPoint(marker);
      move(original.current,referenceSecond(analysis,marker));
      move(proposed.current,(target(marker)-asset.start)/fps);
      seek(target(marker));
    }}/>
    {analysis.points.some(marker=>!within(marker))?<p className="motion-subtle">超出当前交付范围的标记只能查看参考。可换到覆盖该帧的批次。</p>:null}
    {point?<p className="motion-subtle" role="status">已定位 {motionKinds[point.kind]} · 成片第 {target(point)} 帧</p>:null}
  </>;
}

export function MotionCompare({projectId,runId,...target}: {projectId:number;runId:number}&Target) {
  const [directLink]=useState(()=>{
    const query=new URLSearchParams(location.search);
    return query.get("motion")==="1"&&Number(query.get("run"))===runId;
  });
  const [open,setOpen]=useState(directLink);
  const [chosen,setChosen]=useState("");
  const segmentId=useId();
  const disclosure=useRef<HTMLDetailsElement>(null);
  const linked=useRef(false);
  const view=useQuery({queryKey:["design-space",projectId],queryFn:()=>api.getDesignSpace({project_id:projectId}),enabled:open});
  useEffect(()=>{
    if(directLink&&open&&view.isSuccess&&!linked.current) {
      linked.current=true;
      disclosure.current?.scrollIntoView({block:"start"});
    }
  },[directLink,open,view.isSuccess]);
  const options=view.data?.state.segments.flatMap(part=>part.motion_reference
    ? [{id:part.id,title:part.title,reference:part.motion_reference}] : [])??[];
  const active=options.find(option=>option.id===chosen)
    ?? options.find(option=>option.reference.target_start_frame>=target.asset.start&&option.reference.target_start_frame<target.endFrame)??options[0];
  return <details ref={disclosure} className="motion-disclosure review-motion" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>参考动作对照</summary>
    {open?<div className="motion-compare">
      {view.isError?<p role="alert">{view.error.message}</p>
        : view.isPending?<p role="status">正在读取设计段落…</p>
          : !active?<p>在「媒体与草图收藏」拆解一段视频，再把它挂到此项目的设计段落。</p>
            : <>
              <div className="motion-field"><label htmlFor={segmentId}>设计段落</label><select id={segmentId} value={active.id} onChange={event=>setChosen(event.target.value)}>
                {options.map(option=><option key={option.id} value={option.id}>{option.title}</option>)}
              </select></div>
              <ComparePlayers key={`${active.id}:${active.reference.analysis.id}:${target.asset.key}`} reference={active.reference} {...target}/>
            </>}
    </div>:null}
  </details>;
}
