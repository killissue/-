import { useEffect, useState } from "react";
import { spokenBeats, moments, reviewQuestion, type Beat } from "../../../shared/expression-review";
import type { Sample, SceneNote } from "../../../shared/creative-review";
import { sampleVideo } from "./sample-video";
import type { Timeline } from "./model";

function time(t:number){
  return Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
}
type Props={src:string;timeline:Timeline;start:number;rows:SceneNote[];locate:(frame:number)=>void};
export function ExpressionReview({src,timeline,start,rows,locate}:Props){
  const [lines,setLines]=useState<Beat[]|null>(null);
  const [index,setIndex]=useState(0);
  const [pictures,setPictures]=useState<Sample[]>([]);
  const [error,setError]=useState("");
  const [silent,setSilent]=useState(false);
  const fps=timeline.fps;
  useEffect(()=>{
    const request=new AbortController();
    const path=new URL(src,location.origin);
    if(path.origin!==location.origin||!/^\/deliverables\/.+\.(mp4|webm)$/i.test(path.pathname)){
      setLines([]);return;
    }
    path.pathname=path.pathname.replace(/\.(mp4|webm)$/i,".srt");
    fetch(path,{signal:request.signal}).then(async r=>{
      if(!r.ok||Number(r.headers.get("content-length"))>2000000)return [];
      const text=await r.text();
      return text.length<=2000000?spokenBeats(text,Infinity):[];
    }).then(v=>{if(!request.signal.aborted)setLines(v);}).catch(()=>{if(!request.signal.aborted)setLines([]);});
    return ()=>request.abort();
  },[src]);
  const beats=lines?.length?lines:timeline.scenes.map((s,i)=>({
    start:Math.max(0,(s.start-start)/fps),end:(s.start+s.dur-start)/fps,
    text:rows[i]?.sound||rows[i]?.why||s.title
  })).filter(b=>b.end>b.start);
  const beat=beats[index];
  const from=beat?.start,to=beat?.end;
  const ready=lines!==null;
  useEffect(()=>{
    if(!ready||from===undefined||to===undefined)return;
    const request=new AbortController();
    setPictures([]);setError("");
    sampleVideo(src,request.signal,()=>{},moments({start:from,end:to,text:""}))
      .then(v=>{
        if(!request.signal.aborted){
          if(v.length===3)setPictures(v);
          else setError("当前文字时间超出片段范围，请以原片为准。");
        }
      }).catch(()=>{if(!request.signal.aborted)setError("未取得连续画面，请回看原片。");});
    return ()=>request.abort();
  },[src,from,to,ready]);
  if(!ready||!beat)return null;
  return <section className="cr-expression">
    <h3>画面与文案　<small>{lines?.length?"同名字幕":"分镜计划"} · {beats.length} 段</small></h3>
    <div className="cr-move">
      <button disabled={!index} onClick={()=>setIndex(index-1)}>上一段</button>
      <select aria-label="定位文案" value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {beats.map((b,i)=><option key={i} value={i}>{i+1}　{time(b.start+start/fps)}　{silent?"":b.text.slice(0,31)}</option>)}
      </select>
      <button disabled={index===beats.length-1} onClick={()=>setIndex(index+1)}>下一段</button>
    </div>
    {!silent&&<p>{beat.text}</p>}
    <div className="cr-sequence">
      {pictures.map((s,i)=><button key={i} onClick={()=>locate(start+Math.round(s.time*fps))}>
        <img src={s.thumb} alt={["前段","中段","后段"][i]} style={silent?{clipPath:"inset(0 0 16% 0)"}:undefined}/>
        {time(s.time+start/fps)}
      </button>)}
    </div>
    {!pictures.length&&<p role="status">{error||"正在提取画面…"}</p>}
    <button onClick={()=>setSilent(!silent)}>{silent?"显示文案":"遮住文案与底部字幕"}</button>
    <p>{silent?"仅遮挡画面下方 16%。忽略文字后，哪一步变化仍然看得懂？":reviewQuestion(beat.text)}</p>
  </section>;
}
