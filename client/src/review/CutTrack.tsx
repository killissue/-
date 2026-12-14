import { useEffect, useRef, type PointerEvent } from "react";
import type { RulerEdit } from "./TimelineStrip";
import { timecode } from "./model";
import { reviewEditSampleTime } from "../../../shared/review-video-edit";

// One muted decoder per timeline, independent of the visible player. Sample
// the edited timebase so repeated, trimmed and inserted sources stay in order.
function Frames({clips, total, fps, width}: Pick<RulerEdit,"clips"|"total"|"fps"> & {width:number}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx || !total) return;
    let count=1, tile=1;
    node.width=1;
    node.height = 108;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    let index = 0, src = "", seekTo = 0;
    function sample() {
      if (index >= count) { release(); return; }
      const frame = Math.floor((index+.5)*total/count);
      const clip = clips.find(c => frame < c.offset+c.end-c.start);
      if (!clip) return;
      seekTo = reviewEditSampleTime(clip.start+frame-clip.offset,fps);
      if (src !== clip.href) {
        src = clip.href;
        video.src = src;
      } else video.currentTime = seekTo;
    }
    function release() {
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
    }
    video.onloadedmetadata = () => {
      if (index===0) {
        const ratio=video.videoWidth/Math.max(video.videoHeight,1);
        count=Math.max(1,Math.min(48,total,Math.round(width/Math.max(35,Math.min(98,ratio*58)))));
        tile=Math.min(300,Math.max(1,Math.round(width/count*108/58)));
        node.width=count*tile;
        sample();
      } else video.currentTime = seekTo;
    };
    video.onerror = release;
    video.onseeked = () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) { release(); return; }
      const scale = Math.min(tile/w,108/h);
      ctx.drawImage(video,index*tile+(tile-w*scale)/2,(108-h*scale)/2,w*scale,h*scale);
      index++;
      sample();
    };
    const start = window.setTimeout(()=>{src=clips[0]!.href; video.src=src;},100);
    return () => { clearTimeout(start); release(); };
  },[clips,total,fps,width]);
  return <canvas ref={canvas} aria-hidden="true"/>;
}

export function CutTrack({edit,width}:{edit:RulerEdit; width:number}) {
  const {selection,head,fps,clips,total,locked} = edit;
  const drag = useRef<{id:number; start:number; x:number; moved:boolean}|null>(null);
  const pct = (frame:number) => 100*frame/total+"%";
  const at = (event:PointerEvent<HTMLDivElement>) => {
    const box=event.currentTarget.getBoundingClientRect();
    return Math.min(total,Math.max(0,Math.round((event.clientX-box.left)*total/box.width)));
  };
  const handle = (side:"start"|"end") => {
    if (!selection) return null;
    const first = side==="start";
    const min = first ? 0 : selection.start+1;
    const max = first ? selection.end-1 : total;
    // The thumbs sit outside the selection, including for one-frame cuts.
    return <input type="range" className={"cut-grip cut-"+side}
      style={{left:first?"calc(0% - var(--grip))":pct(min),width:"calc("+pct(max-min)+" + var(--grip))"}}
      min={min} max={max} step={1} value={selection[side]} disabled={locked || min===max}
      aria-label={first?"选段开始":"选段结束"} aria-valuetext={timecode(selection[side],fps)}
      title={(first?"起点":"终点")+" · 左右键微调一帧"}
      onPointerDown={edit.pause}
      onChange={e=>edit.boundary(side,Number(e.currentTarget.value))}/>;
  };
  return <div className="review-track-row cut-track-row">
    <span className="review-track-label" aria-hidden="true"/>
    <div className="cut-track">
      <div className="cut-film" onPointerDown={e=>{
        if (locked || !e.isPrimary || e.button!==0) return;
        edit.pause();
        drag.current={id:e.pointerId,start:at(e),x:e.clientX,moved:false};
        e.currentTarget.setPointerCapture(e.pointerId);
      }} onPointerMove={e=>{
        const d=drag.current;
        if (!d || d.id!==e.pointerId || locked) return;
        const end=at(e);
        if (end===d.start || (!d.moved && Math.abs(e.clientX-d.x)<4)) return;
        d.moved=true;
        edit.selectRange({start:Math.min(d.start,end),end:Math.max(d.start,end)},end>d.start?end-1:end);
      }} onPointerUp={e=>{
        const d=drag.current;
        if (!d || d.id!==e.pointerId || locked) return;
        if (!d.moved) {
          const pos=Math.min(total-1,d.start);
          const clip=clips.find(c=>pos<c.offset+c.end-c.start);
          if (clip && clips.length>1) edit.selectRange({start:clip.offset,end:clip.offset+clip.end-clip.start},clip.offset);
          else edit.seek(d.start);
        }
        drag.current=null;
      }} onLostPointerCapture={()=>{drag.current=null}}>
        <Frames clips={clips} total={total} fps={fps} width={width}/>
        {clips.map((clip,i)=>{
          const size=clip.end-clip.start;
          const pick=()=>edit.selectRange({start:clip.offset,end:clip.offset+size},clip.offset);
          return <button key={i} type="button" disabled={locked} aria-label={"选择第 "+(i+1)+" 段 "+clip.label}
            title={clip.label+" · "+ +(size/fps).toFixed(2)+" 秒"} style={{left:pct(clip.offset),width:pct(size)}}
            onClick={e=>{if (!e.detail) pick();}}>
            {clips.length>1 && size*width/total>30 && <span>{i+1}</span>}
          </button>;
        })}
        {selection && <div className="cut-highlight" style={{left:pct(selection.start),width:pct(selection.end-selection.start)}}/>}
        <div className="cut-needle" style={{left:pct(head)}}/>
      </div>
      {handle("start")}{handle("end")}
    </div>
  </div>;
}
