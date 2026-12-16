import {useEffect,useRef,useState,type PointerEvent} from "react";
import type {MotionReference,SketchDocument,SketchMotion} from "../../shared/design-sketch";
import {fallTiming,progressAt,verticalPosition,motionNames,type motionIntervals} from "../../shared/sketch-motion";
import {blendShape,sketchFrameAt} from "../../shared/sketch-playback";
import {SketchPicture} from "./SketchPicture";

type Interval=ReturnType<typeof motionIntervals>[number];
type Curve=SketchMotion["curve"];
const presets:Record<string,Curve>={"匀速":[0,0,1,1],"渐快":[.55,.05,.8,.55],"渐慢":[.2,.7,.4,1],"先慢后快再慢":[.65,0,.35,1]};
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

export function MotionControls({intervals,active,fps,motion,select,update,create,canCreate}:{
  intervals:Interval[];active?:Interval;fps:number;motion:SketchMotion;select:(id:string)=>void;
  update:(m:SketchMotion|undefined,final:boolean)=>void;create:(fall:boolean)=>void;canCreate:boolean;
}){
  const distance=active?active.to.y+active.to.h-active.from.y-active.from.h:0;
  const duration=active?(active.end.frame-active.start.frame)/fps:1;
  const fall=fallTiming(distance,duration,motion);
  const sliderDrag=useRef<{key:"gravity"|"bounce";initial:SketchMotion}|null>(null);
  const field=(name:string,key:"gravity"|"bounce",min:number,max:number,step:number)=>
    <label><span className="motion-reading">{name} <output>{key==="gravity"?motion[key]+" 画高/秒²":Math.round(motion[key]*100)+"%"}</output></span>
      <input type="range" aria-label={name} min={min} max={max} step={step} value={motion[key]}
        onPointerDown={e=>{
          if(!e.isPrimary||e.button!==0)return;
          sliderDrag.current={key,initial:motion};e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onChange={e=>update({...motion,[key]:e.currentTarget.valueAsNumber},sliderDrag.current?.key!==key)}
        onPointerCancel={()=>{sliderDrag.current=null;update(undefined,false)}}
        onLostPointerCapture={e=>{
          const drag=sliderDrag.current;
          if(!drag||drag.key!==key)return;
          sliderDrag.current=null;
          const value=e.currentTarget.valueAsNumber;
          if(value===drag.initial[key])update(undefined,false);
          else update({...drag.initial,[key]:value},true);
        }}/></label>;
  return <div className="motion-controls">
    <strong>运动调节{active?" · "+active.to.name:""}</strong>
    {!active?<p>在相邻关键帧间移动同一元素。{canCreate?"先添加动作，再点「调整终点」拖动元素。":"请在有空余时间的关键帧上添加终点，或复制到下一帧。"}</p>:<>
      {intervals.length===1?<p>{active.start.frame} → {active.end.frame} 帧 · {duration.toFixed(2)} 秒</p>:<label>运动区间<select value={active.end.id} onChange={e=>select(e.target.value)}>
        {intervals.map(i=><option key={i.end.id} value={i.end.id}>{i.start.frame} → {i.end.frame} 帧 · {((i.end.frame-i.start.frame)/fps).toFixed(2)} 秒</option>)}
      </select></label>}
      <label>运动方式<select value={motion.kind} onChange={e=>update({...motion,path_lift:undefined,kind:e.target.value as SketchMotion["kind"]},true)}>
        {Object.entries(motionNames).map(([k,v])=><option value={k} key={k}>{v}</option>)}
      </select></label>
      {motion.kind!=="tween"&&<>
        {motion.path_lift===undefined?field("重力加速度","gravity",.1,40,.1):<p>弧高 {motion.path_lift}% · 由动作面板控制</p>}
        {motion.kind==="fall"&&field("回弹系数","bounce",0,.85,.01)}
        {(motion.kind==="arc"||distance>0)&&<HeightGraph interval={active} motion={motion} duration={duration}/>}
        {motion.kind==="fall"?(distance>0?<p>首次触地 {(fall.impact*1000).toFixed(0)} 毫秒
          {fall.gravity>motion.gravity+.001?"。为在终点停稳，实际重力为 "+fall.gravity.toFixed(2)+" 画高/秒²。":""}</p>:
          <p role="status">终点没有落差，暂按曲线移动。把终点移到更低处即可下落。</p>):motion.path_lift===undefined?<p>根据起点、终点和时长反算初速度，重力越大，弧顶越高。</p>:null}
      </>}
      <strong>{motion.kind==="tween"?"变速曲线":"水平与外观变速曲线"}</strong>
      <p>{motion.path_lift===undefined&&(motion.kind==="arc"||(motion.kind==="fall"&&distance>0))?"竖直运动由重力控制。":""}拖动圆点调节进度，越陡越快。</p>
      <CurveGraph curve={motion.curve} set={(curve,final)=>update({...motion,curve},final)}/>
      <div className="motion-presets">{Object.entries(presets).map(([name,curve])=><button key={name} type="button"
        className="app-button" aria-pressed={curve.every((v,k)=>motion.curve[k]===v)}
        onClick={()=>update({...motion,curve},true)}>{name}</button>)}</div>
      <details><summary>精确参数</summary><div className="motion-presets">
        {["时间 1","进度 1","时间 2","进度 2"].map((label,k)=><label key={label}>{label}
          <input type="number" min="0" max="1" step=".01" key={motion.curve[k]} defaultValue={motion.curve[k]}
            onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}
            onBlur={e=>{const v=e.target.valueAsNumber,curve:Curve=[...motion.curve];
              if(!Number.isFinite(v)){e.target.value=String(curve[k]);return}
              curve[k]=bounded(v);e.target.value=String(curve[k]);if(curve[k]!==motion.curve[k])update({...motion,curve},true)}}/>
        </label>)}
      </div></details>
      <button type="button" className="app-button" onClick={()=>update(undefined,true)}>恢复线性运动</button>
    </>}
    {canCreate&&<div className="motion-presets"><button type="button" className="app-button" onClick={()=>create(false)}>添加移动终点</button>
      <button type="button" className="app-button" onClick={()=>create(true)}>添加落地动作</button></div>}
  </div>;
}

export function MotionReplay({doc,interval,reference,timeOnly}:{doc?:SketchDocument;interval?:Interval;reference?:MotionReference;timeOnly?:boolean}){
  const fps=reference?.fps??doc!.fps;
  const start=reference?.start??interval!.start.frame,end=reference?.end??interval!.end.frame;
  const [frame,setFrame]=useState(start);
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
    frame===end?interval!.end:sketchFrameAt(doc!,frame);
  return <div className="motion-replay">
    <SketchPicture frame={picture} aspect={reference?.aspect??doc!.aspect}/>
    <div className="sketch-tools sketch-playback">
      <button type="button" className="app-button" onClick={()=>play(!playing)}>{playing?"暂停动作":"循环动作"}</button>
      <input type="range" aria-label="动作播放头" min={start} max={end} value={frame}
        onChange={e=>{play(false);setFrame(e.target.valueAsNumber)}}/>
      <output>{timeOnly?"":frame+" 帧 · "}{((frame-start)/fps).toFixed(2)} 秒</output>
    </div>
  </div>;
}
