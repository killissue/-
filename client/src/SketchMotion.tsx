import {useEffect,useRef,useState,type PointerEvent} from "react";
import type {MotionReference,SketchDocument,SketchMotion} from "../../shared/design-sketch";
import {progressAt,verticalPosition,type motionIntervals} from "../../shared/sketch-motion";
import {applyScripts} from "../../shared/sketch-scripts";
import {blendShape,sketchFrameAt} from "../../shared/sketch-playback";
import {SketchPicture} from "./SketchPicture";

type Interval=ReturnType<typeof motionIntervals>[number];
type Curve=SketchMotion["curve"];
const presets:Record<string,Curve>={"匀速":[0,0,1,1],"渐快":[.55,.05,.8,.55],"渐慢":[.2,.7,.4,1],"慢起慢停":[.65,0,.35,1]};
const bounded=(n:number)=>Math.min(1,Math.max(0,Math.round(n*100)/100));

function CurveGraph({curve,set}:{curve:Curve;set:(curve:Curve,final:boolean)=>void}){
  const drag=useRef<{pointer:number;offset:0|2;start:Curve}|null>(null);
  const x=(v:number)=>14+v*200,y=(v:number)=>148-v*134;
  function move(event:PointerEvent<SVGSVGElement>,final:boolean){
    const current=drag.current,matrix=event.currentTarget.getScreenCTM();
    if(!current||event.pointerId!==current.pointer||!matrix)return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const next:Curve=[...current.start];
    next[current.offset]=bounded((p.x-14)/200);
    next[current.offset+1]=bounded((148-p.y)/134);
    if(final)drag.current=null;
    set(next,final);
  }
  return <svg viewBox="0 0 228 174" className="motion-graph" aria-label="时间与进度曲线"
    onPointerMove={e=>move(e,false)} onPointerUp={e=>move(e,true)}
    onPointerCancel={()=>{if(drag.current)set(drag.current.start,false);drag.current=null}}>
    {[0,.25,.5,.75,1].map(v=><path key={v} d={`M14 ${y(v)}H214 M${x(v)} 14V148`} stroke="currentColor" opacity=".14"/>)}
    <path d="M14 148L214 14" stroke="currentColor" strokeDasharray="4 4" opacity=".38"/>
    <path d={`M14 148 C${x(curve[0])} ${y(curve[1])},${x(curve[2])} ${y(curve[3])},214 14`}
      stroke="var(--accent)" strokeWidth="3.5" fill="none"/>
    {([0,2] as const).map(k=><g key={k} stroke="#bb633c">
      <line x1={k?214:14} y1={k?14:148} x2={x(curve[k])} y2={y(curve[k+1]!)} strokeWidth="1.7"/>
      <circle cx={x(curve[k])} cy={y(curve[k+1]!)} r={6} fill="#fff9f0" strokeWidth={3}/>
      <circle cx={x(curve[k])} cy={y(curve[k+1]!)} r={14} fill="transparent" stroke="none" data-handle={k/2+1}
        onPointerDown={e=>{if(drag.current)return;e.preventDefault();e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);
          drag.current={pointer:e.pointerId,offset:k,start:curve}}}/>
    </g>)}
    <text x="14" y="169">起点</text><text x="110" y="169" textAnchor="middle">时间 →</text><text x="214" y="169" textAnchor="end">终点</text>
  </svg>;
}

function HeightGraph({interval,motion,duration}:{interval:Interval;motion:SketchMotion;duration:number}){
  const from=interval.from,to={...interval.to,motion};
  // With zero height, verticalPosition gives the lower edge used for ground contact.
  const samples=Array.from({length:201},(_,i)=>verticalPosition(from,to,i/200,duration,0,progressAt(i/200,motion.curve)));
  const top=Math.min(0,...samples),bottom=Math.max(100,...samples);
  const y=(v:number)=>6+(v-top)*64/(bottom-top);
  return <figure className="motion-height">
    <figcaption>高度随时间变化{top<0?" · 轨迹超出画面上沿":""}</figcaption>
    <svg viewBox="0 0 212 76" role="img" aria-label="元素底边的高度曲线">
      <rect x={6} width={200} y={y(0)} height={y(100)-y(0)} fill="currentColor" opacity=".06"/>
      <path d={`M6 ${y(0)}h200 M6 ${y(samples[200]!)}h200`} stroke="currentColor" opacity=".5" strokeDasharray="3 4"/>
      <polyline points={samples.map((v,i)=>(6+i)+","+y(v)).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2}/>
      {[0,200].map(i=><circle key={i} cx={i+6} cy={y(samples[i]!)} r={3} fill="#bb633c"/>)}
    </svg>
  </figure>;
}

type Feel = {motion:SketchMotion;seconds:number};
type ChangeFeel = (next:Feel,final:boolean)=>void;

// The arc covers three quarters of a turn. Dragging from the center also works vertically.
function Dial({name,low,high,value,change}:{
  name:string;low:string;high:string;value:number;change:(value:number,final:boolean)=>void;
}){
  const drag=useRef<{id:number;start:number;x:number;y:number;vertical:boolean;last:number}|null>(null);
  const level=Math.max(0,Math.min(1,value));
  function move(e:PointerEvent<SVGSVGElement>,final:boolean){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    const box=e.currentTarget.getBoundingClientRect();
    const x=e.clientX-box.left-box.width/2,y=e.clientY-box.top-box.height/2;
    let next=d.start+(d.y-e.clientY+e.clientX-d.x)/140;
    if(!d.vertical){
      const angle=Math.atan2(x,-y)*180/Math.PI;
      next=Math.abs(angle)>135?(d.last>.5?1:0):.5+angle/270;
    }
    d.last=bounded(next);
    if(final)drag.current=null;
    change(d.last,final);
  }
  const angle=-135+270*level;
  return <div className="feel-dial">
    <svg viewBox="0 0 80 80" tabIndex={0} role="slider" aria-label={name}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level*100)}
      aria-valuetext={level<.34?low:level>.66?high:"适中"}
      onKeyDown={e=>{
        const next=({ArrowLeft:level-.05,ArrowDown:level-.05,ArrowUp:level+.05,ArrowRight:level+.05,Home:0,End:1} as Record<string,number>)[e.key];
        if(next===undefined)return;
        e.preventDefault();e.stopPropagation();change(bounded(next),true);
      }}
      onPointerDown={e=>{
        if(!e.isPrimary||e.button!==0||drag.current)return;
        const box=e.currentTarget.getBoundingClientRect();
        const r=Math.hypot(e.clientX-box.x-box.width/2,e.clientY-box.y-box.height/2);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={id:e.pointerId,start:level,x:e.clientX,y:e.clientY,vertical:r<box.width*.31,last:level};
        if(!drag.current.vertical)move(e,false);
      }}
      onPointerMove={e=>move(e,false)} onPointerUp={e=>move(e,true)}
      onLostPointerCapture={()=>{if(drag.current){const {start}=drag.current;drag.current=null;change(start,false)}}}>
      <title>转动外圈或上下拖动，方向键微调</title>
      <g fill="none" strokeWidth="5" strokeLinecap="round" transform="rotate(135 40 40)">
        <circle cx="40" cy="40" r="32" stroke="currentColor" opacity=".18" pathLength="100" strokeDasharray="75 100"/>
        <circle cx="40" cy="40" r="32" stroke="var(--accent)" pathLength="100" strokeDasharray={75*level+" 100"}/>
      </g>
      <circle cx="40" cy="40" r="24" fill="var(--surface2)" stroke="var(--border)"/>
      <circle cx="40" cy="8" r="5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="3" transform={"rotate("+angle+" 40 40)"}/>
      <text x="40" y="45" textAnchor="middle" fill="currentColor">{name}</text>
    </svg>
    <span>{low}</span><span>{high}</span>
  </div>;
}

export function FeelControls({motion,seconds,change,speed=true}:{motion:SketchMotion;seconds:number;change:ChangeFeel;speed?:boolean}){
  const patch=(edit:Partial<SketchMotion>,final=true)=>change({motion:{...motion,...edit},seconds},final);
  const arc=motion.kind==="arc",fall=motion.kind==="fall";
  return <div className="feel-controls">
    <div className="action-path" role="group" aria-label="动作路线">
      {(["tween","arc","fall"] as const).map((kind,i)=><button key={kind} type="button" className="app-button"
        aria-pressed={kind===motion.kind} onClick={()=>{if(kind!==motion.kind)patch({kind,path_lift:kind==="arc"?12:undefined})}}>
        {["直线","弧线","下落"][i]}</button>)}
    </div>
    <div className="feel-dials">
      {speed&&<Dial name="速度" low="慢" high="快" value={Math.log2(8/seconds)/5}
        change={(v,final)=>change({motion,seconds:8/2**(v*5)},final)}/>}
      {arc&&motion.path_lift!==undefined&&<Dial name="弧度" low="平" high="高" value={(motion.path_lift-1)/59}
        change={(v,final)=>patch({path_lift:Math.round(1+v*59)},final)}/>}
      {(fall||(arc&&motion.path_lift===undefined))&&<Dial name="重量" low="轻" high="重" value={Math.sqrt((motion.gravity-.1)/39.9)}
        change={(v,final)=>patch({gravity:Math.round((.1+39.9*v*v)*10)/10},final)}/>}
      {fall&&<Dial name="弹性" low="稳" high="弹" value={motion.bounce/.85}
        change={(v,final)=>patch({bounce:bounded(v*.85)},final)}/>}
    </div>
    <div className="feel-caption">{fall?"水平节奏":"变速曲线"}<small>拖动圆点</small></div>
    <CurveGraph curve={motion.curve} set={(curve,final)=>patch({curve},final)}/>
    <div className="motion-presets">{Object.entries(presets).map(([name,curve])=><button key={name} type="button"
      className="app-button" aria-pressed={curve.every((v,k)=>motion.curve[k]===v)}
      onClick={()=>patch({curve})}>{name}</button>)}</div>
  </div>;
}

export function MotionControls({intervals,active,fps,motion,select,update,create,canCreate}:{
  intervals:Interval[];active?:Interval;fps:number;motion:SketchMotion;select:(id:string)=>void;
  update:(m:SketchMotion|undefined,final:boolean)=>void;create:(fall:boolean)=>void;canCreate:boolean;
}){
  const distance=active?active.to.y+active.to.h-active.from.y-active.from.h:0;
  const duration=active?(active.end.frame-active.start.frame)/fps:1;
  return <div className="motion-controls">
    <strong>运动调节{active?" · "+active.to.name:""}</strong>
    {!active?<p>在相邻关键帧间移动同一元素。{canCreate?"先添加动作，再点「调整终点」拖动元素。":"请在有空余时间的关键帧上添加终点，或复制到下一帧。"}</p>:<>
      {intervals.length===1?<p>{active.start.frame} → {active.end.frame} 帧 · {duration.toFixed(2)} 秒</p>:<label>运动区间<select value={active.end.id} onChange={e=>select(e.target.value)}>
        {intervals.map(i=><option key={i.end.id} value={i.end.id}>{i.start.frame} → {i.end.frame} 帧 · {((i.end.frame-i.start.frame)/fps).toFixed(2)} 秒</option>)}
      </select></label>}
      <FeelControls motion={motion} seconds={duration} speed={false} change={(next,final)=>update(next.motion,final)}/>
      {motion.kind==="fall"&&distance<=0?<p role="status">把终点移低，就能看到下落。</p>:
        motion.kind!=="tween"&&<HeightGraph interval={active} motion={motion} duration={duration}/>}
      <button type="button" className="app-button" onClick={()=>update(undefined,true)}>恢复线性运动</button>
    </>}
    {canCreate&&<div className="motion-presets"><button type="button" className="app-button" onClick={()=>create(false)}>添加移动终点</button>
      <button type="button" className="app-button" onClick={()=>create(true)}>添加落地动作</button></div>}
  </div>;
}

export function MotionReplay({doc,interval,reference,timeOnly}:{doc?:SketchDocument;interval?:Interval;reference?:MotionReference;timeOnly?:boolean}){
  const fps=reference?.fps??doc!.fps;
  const start=reference?.start??interval!.start.frame,end=reference?.end??interval!.end.frame;
  const [cursorFrame,setFrame]=useState(start);
  const frame=Math.max(start,Math.min(cursorFrame,end));
  const [playing,play]=useState(()=>!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const cursor=useRef(frame);
  cursor.current=frame;
  useEffect(()=>{
    if(!playing)return;
    const initial=cursor.current-start,origin=performance.now();
    let raf=0;
    function tick(now:number){
      const tickFrame=Math.floor(Math.max(0,now-origin)*fps/1000);
      setFrame(start+(initial+tickFrame)%(end-start+1));raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(raf);
  },[start,end,playing,fps]);
  const t=(frame-start)/(end-start);
  const picture=reference?{id:"motion",frame,background:reference.background,lockBackground:false,note:"",
    shapes:[blendShape(reference.from,reference.to,t,(end-start)/fps)]}:
    frame===end?applyScripts(doc!,interval!.end,frame):sketchFrameAt(doc!,frame);
  return <div className="motion-replay">
    <SketchPicture frame={picture} aspect={reference?.aspect??doc!.aspect} light={reference?reference.light:doc!.light}/>
    <div className="sketch-tools sketch-playback">
      <button type="button" className="app-button" onClick={()=>play(!playing)}>{playing?"暂停动作":"循环动作"}</button>
      <input type="range" aria-label="动作播放头" min={start} max={end} value={frame}
        onChange={e=>{play(false);setFrame(e.target.valueAsNumber)}}/>
      <output>{timeOnly?"":frame+" 帧 · "}{((frame-start)/fps).toFixed(2)} 秒</output>
    </div>
  </div>;
}
