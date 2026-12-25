import { ExpressionReview } from "./ExpressionReview";
import { useEffect, useMemo, useRef, useState } from "react";
import { echoes, matches, notesFrom, type Sample } from "../../../shared/creative-review";
import { sampleVideo } from "./sample-video";
import type { Timeline } from "./model";
import "./creative-review.css";

function clock(n:number){
  return Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");
}
type Props={pack:string;timeline:Timeline;src?:string;start:number;seek:(frame:number)=>void};
export function CreativeReview({pack,timeline,src,start,seek}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const task=useRef<AbortController|null>(null);
  const rows=useMemo(()=>notesFrom(pack),[pack]);
  const repeated=useMemo(()=>echoes(rows),[rows]);
  const [samples,setSamples]=useState<Sample[]>([]);
  const [status,setStatus]=useState("");
  const [running,setRunning]=useState(false);

  const [opened,setOpened]=useState(false);
  const [all,setAll]=useState(false);
  const pairs=useMemo(()=>matches(samples),[samples]);
  useEffect(()=>()=>task.current?.abort(),[]);
  async function scan(){
    if(!src||running)return;
    const controller=new AbortController();
    task.current=controller;
    setRunning(true);setStatus("正在读取影片…");
    try{
      const result=await sampleVideo(src,controller.signal,setStatus);
      setSamples(result);setAll(false);setStatus("");
    }catch(error){
      setStatus(controller.signal.aborted?"抽帧已取消":String(error));
    }finally{setRunning(false);}
  }
  function locate(frame:number){
    dialog.current?.close();
    seek(frame);
  }
  function picture(sample:Sample){
    const frame=start+Math.round(sample.time*timeline.fps);
    const index=timeline.scenes.findIndex(s=>frame>=s.start&&frame<s.start+s.dur);
    return <button className="cr-shot" key={frame+"-"+sample.time} onClick={()=>locate(frame)}>
      <img src={sample.thumb} alt="" />
      <strong>{clock(frame/timeline.fps)} · {index<0?"定位画面":"第 "+(index+1)+" 场"}</strong>
      <span>{rows[index]?.title}</span>
    </button>;
  }
  return <>
    <button type="button" onClick={()=>{dialog.current?.showModal();setOpened(true);if(src&&!samples.length&&!running) void scan();}}>创作复盘</button>
    <dialog ref={dialog} className="creative-review" aria-label="创作复盘" onClose={()=>{task.current?.abort();setOpened(false);}}>
      <header><strong>创作复盘</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <p>先看创作意图。重复可以是呼应，留白可以是节奏。这里的观察不会影响验收。</p>
      {opened&&src&&<ExpressionReview src={src} timeline={timeline} start={start} rows={rows} locate={locate}/>}
      <details open={!src}><summary>分镜对照 · {rows.length} 场</summary>
        <p>对照旁白与画面，观众能从哪些变化中看出你的观点？</p>
        {repeated.map(([name,ids])=><p key={name}>第 {ids.map(i=>i+1).join("、")} 场使用相同描述 · {name}</p>)}
        {rows.map((row,i)=><details key={i}><summary>第 {i+1} 场　{row.title}</summary>
          {row.why&&<p>意图　{row.why}</p>}
          {row.sound&&<p>声音　{row.sound}</p>}
          {row.motion&&<p>画面　{row.motion}</p>}
          {timeline.scenes[i]&&<button onClick={()=>locate(timeline.scenes[i]!.start)}>定位场景</button>}
        </details>)}
        {!rows.length&&<p>执行单未绑定分镜，可直接看成片。</p>}
      </details>
      {src&&<section>
        <h3>成片构图</h3>
        <p>在本机均匀抽取最多 100 帧，比较画面中部的轮廓。可能漏掉短镜头，也可能把相同版式当成相似画面。点击缩略图可定位。</p>
        <button onClick={running?()=>task.current?.abort():scan}>{running?"取消抽帧":samples.length?"重新抽帧":"抽帧对照"}</button>
        <span role="status"> {status}</span>
        {!!samples.length&&<>
          <button onClick={()=>setAll(!all)}>{all?"查看相似构图":"展开全部抽帧"}</button>
          <p>{samples.length} 帧 · {pairs.length} 组相似构图</p>
          {all?<div className="cr-grid">{samples.map(picture)}</div>:pairs.map(({left,right})=>
            <div className="cr-pair" key={right.time}>
              <div className="cr-grid">{picture(left)}{picture(right)}</div>
            </div>)}
        </>}
      </section>}
    </dialog>
  </>;
}
