import { useEffect, useRef, useState, type ReactNode } from "react";
import { checkSpan, type Span } from "../../../shared/live-preview";

export function RangeEditor({span,fps,total,change}:{span:Span;fps:number;total:number;change:(span:Span)=>void}) {
  const [start,setStart]=useState(String(span.start)),[last,setLast]=useState(String(span.end-1));
  const [error,setError]=useState("");
  return <div className="lp-row">
    <label>起帧 <input type="number" min="0" max={total-1} value={start} onChange={e=>setStart(e.target.value)}/></label>
    <label>末帧 <input type="number" min="0" max={total-1} value={last} onChange={e=>setLast(e.target.value)}/></label>
    <button type="button" onClick={()=>{
      try {
        if(start===""||last==="") throw new Error("请输入完整帧号");
        change(checkSpan({start:Number(start),end:Number(last)+1},total,fps));
        setError("");
      } catch(e){setError((e as Error).message);}
    }}>应用区间</button>
    <span>含末帧 · 最长 3 秒</span>
    {error&&<span role="alert">{error}</span>}
  </div>;
}

type Display={a:string;b:string;draw:(frame:number)=>ReactNode};
export function PairPlayer({span,fps,initial,display}:{span:Span;fps:number;initial:number;display:Display}) {
  const [frame,setFrame]=useState(Math.max(span.start,Math.min(initial,span.end-1)));
  const [playing,setPlaying]=useState(false);
  const [slow,setSlow]=useState(false);
  const [zoom,setZoom]=useState(false);
  const [focus,setFocus]=useState("50% 50%");
  const clock=useRef(frame);
  clock.current=frame;
  useEffect(()=>{
    if(!playing) return;
    const first=performance.now(), origin=clock.current;
    let handle:number;
    function next(now:number) {
      const elapsed=Math.max(0,now-first)*fps*(slow?.5:1)/1000;
      setFrame(span.start+(origin-span.start+Math.floor(elapsed))%(span.end-span.start));
      handle=requestAnimationFrame(next);
    }
    handle=requestAnimationFrame(next);
    return ()=>cancelAnimationFrame(handle);
  },[span.start,span.end,fps,playing,slow]);
  function move(to:number) {
    setPlaying(false);
    setFrame(Math.min(span.end-1,Math.max(span.start,to)));
  }
  return <div className="lp-player">
    <div className="lp-labels"><span>A　{display.a}</span><span>B　{display.b}</span></div>
    <div className="lp-pair" data-zoom={zoom} style={{"--lp-focus":focus} as React.CSSProperties}
      onPointerDown={e=>{
        const el=(e.target as HTMLElement).closest("figure");
        if(!el) return;
        const rect=el.getBoundingClientRect();
        setFocus(((e.clientX-rect.left)/rect.width*100)+"% "+((e.clientY-rect.top)/rect.height*100)+"%");
        setZoom(true);
      }}>
      {display.draw(frame)}
    </div>
    <input className="lp-scrub" type="range" aria-label="试演帧" min={span.start} max={span.end-1}
      value={frame} onChange={e=>move(e.target.valueAsNumber)}/>
    <div className="lp-row">
      <button type="button" className="lp-action" onClick={()=>setPlaying(!playing)}>{playing?"暂停循环":"循环播放"}</button>
      <button type="button" onClick={()=>move(frame-1)} disabled={frame===span.start}>上一帧</button>
      <button type="button" onClick={()=>move(frame+1)} disabled={frame===span.end-1}>下一帧</button>
      <button type="button" aria-pressed={slow} onClick={()=>setSlow(!slow)}>半速</button>
      <button type="button" aria-pressed={zoom} onClick={()=>{setFocus("50% 50%");setZoom(!zoom);}}>{zoom?"还原画面":"放大 2×"}</button>
      <output>第 {frame} 帧 · {span.start}–{span.end-1} · {fps} fps · {((span.end-span.start)/fps).toFixed(2)} 秒</output>
    </div>
  </div>;
}
