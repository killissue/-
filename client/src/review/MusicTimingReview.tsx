import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { musicFrame, musicKindLabel, musicPointId, musicUseLabel, type MusicReference } from "../../../shared/music-timing";
import { api } from "../api";
import { useRhythmPreview } from "../RhythmPreview";
import "../music-timing.css";

type Timeline = {fps:number;start:number;end:number;seek:(frame:number)=>void;playing:boolean;pause:()=>void};
function MusicReviewPoints({reference,fps,start,end,seek,playing,pause}:{reference:MusicReference}&Timeline) {
  const preview=useRhythmPreview();
  useEffect(()=>{
    if(playing) preview.audio.current?.pause();
  },[playing,preview.audio]);
  return <>
    <div className="music-summary"><strong>{reference.title}</strong><span>{reference.bpm===null?"拍速待确认":`约 ${reference.bpm} BPM`} · 设计参考</span></div>
    <audio ref={preview.audio} aria-label="已选节拍的参考音乐" src={`/music-media/${reference.key}`} controls preload="metadata"
      onPlay={pause} onTimeUpdate={preview.check}/>
    {preview.error?<p role="alert">{preview.error}</p>:null}
    <ul className="music-points" aria-label="已选节拍标记">{reference.marks.map(mark=>{
      const frame=musicFrame(reference.start_frame,mark.ms,fps);
      const covered=frame>=start&&frame<end;
      return <li key={musicPointId(mark)}>
        <span><strong>{musicUseLabel[mark.use]}</strong><small>{musicKindLabel[mark.kind]} · {(mark.ms/1000).toFixed(3)} 秒 · 第 {frame} 帧</small></span>
        <button className="app-button" type="button" aria-label={`定位${musicUseLabel[mark.use]}第 ${frame} 帧`} disabled={!covered} onClick={()=>{
          preview.audio.current?.pause();seek(frame);
        }}>定位</button>
        <button className="app-button" type="button" aria-label={`试听参考音乐第 ${frame} 帧`} onClick={()=>{
          pause();if(covered)seek(frame);preview.play(mark);
        }}>试听参考</button>
      </li>;
    })}</ul>
  </>;
}

export function MusicTimingReview({projectId,runId,...timeline}:{projectId:number;runId:number}&Timeline) {
  const [direct]=useState(()=>{
    const params=new URLSearchParams(location.search);
    return Number(params.get("run"))===runId&&params.get("rhythm")==="1";
  });
  const [open,setOpen]=useState(direct);
  const [choice,setChoice]=useState("");
  const link=useRef<HTMLDetailsElement>(null);
  const scrolled=useRef(false);
  const labelId=useId();
  const data=useQuery({queryKey:["design-space",projectId],queryFn:()=>api.getDesignSpace({project_id:projectId}),enabled:open});
  useEffect(()=>{
    if(direct&&open&&data.isSuccess&&!scrolled.current){
      scrolled.current=true;
      link.current?.scrollIntoView({block:"start"});
    }
  },[direct,open,data.isSuccess]);
  const sections=data.data?.state.segments.flatMap(section=>section.music_reference?.marks.length
    ? [{id:section.id,title:section.title,reference:section.music_reference}]:[])??[];
  const current=sections.find(section=>section.id===choice)??sections[0];
  return <details className="music-timing" ref={link} open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>音乐节拍参考</summary>
    {open?<div className="music-timing-body">
      {current?<>
        {sections.length>1?<div><label htmlFor={labelId}>设计段落</label><select id={labelId} value={current.id} onChange={event=>setChoice(event.target.value)}>
          {sections.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></div>:null}
        <MusicReviewPoints key={`${current.id}:${current.reference.key}`} reference={current.reference} {...timeline}/>
      </>:data.isError?<p role="alert">{data.error.message}</p>:data.isPending?<p role="status">正在读取节拍参考…</p>
        :<p>在设计空间选择拍点与声音起点后，这里可以试听并定位。</p>}
    </div>:null}
  </details>;
}
