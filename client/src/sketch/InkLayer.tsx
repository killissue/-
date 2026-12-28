import { useRef, type PointerEvent } from "react";
import type { SketchShape } from "../../../shared/design-sketch";
import type { SketchPoint } from "../../../shared/sketch-selection";
import { clamp, frameId } from "./canvas-helpers";

export function InkLayer({height,width,color,commit,smooth}:{smooth:boolean;height:number;width:number;color:string;commit:(shape:SketchShape)=>void}){
  const preview=useRef<SVGPolylineElement>(null);
  const stroke=useRef<{id:number;pts:SketchPoint[]}|null>(null);
  function pathPoints(pts:SketchPoint[]){
    if(!smooth||pts.length<3)return pts;
    return pts.map((p,i)=>{
      const a=pts[i-1],b=pts[i+1];
      if(!a||!b||Math.hypot(a.x-b.x,a.y-b.y)>50)return p;
      return {x:(a.x+2*p.x+b.x)/4,y:(a.y+2*p.y+b.y)/4};
    });
  }
  function sample(e:PointerEvent<SVGRectElement>){
    const m=e.currentTarget.getScreenCTM(),s=stroke.current;
    if(!m||!s||s.id!==e.pointerId)return;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());
    const x=clamp(p.x,0,1000),y=clamp(p.y,0,height),last=s.pts.at(-1);
    if(last&&Math.hypot(x-last.x,y-last.y)<1)return;
    if(s.pts.length>=2048)s.pts=s.pts.filter((_,i)=>i%2===0);
    s.pts.push({x,y});
    const coords=pathPoints(s.pts).map(q=>q.x+","+q.y).join(" ");
    preview.current?.setAttribute("points",last?coords:coords+" "+coords);
  }
  function end(e:PointerEvent<SVGRectElement>,cancel=false){
    const s=stroke.current;
    if(!s||s.id!==e.pointerId)return;
    if(!cancel)sample(e);
    stroke.current=null;
    preview.current?.removeAttribute("points");
    if(cancel||!s.pts.length)return;
    function bounds(values:number[],size:number){
      const lo=Math.min(...values),hi=Math.max(...values);
      const span=clamp((hi-lo+width)*100/size,2,100);
      return [clamp((lo+hi)*50/size-span/2,0,100-span),span] as const;
    }
    const [x,w]=bounds(s.pts.map(p=>p.x),1000),[y,h]=bounds(s.pts.map(p=>p.y),height);
    const unit=(v:number)=>Math.round(clamp(v,0,100)*1000)/1000;
    commit({id:frameId(),kind:"line",name:"画笔",x,y,w,h,fill:color,stroke:color,rotation:0,
      border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false},
      ink:{width,points:pathPoints(s.pts).map(p=>[unit((p.x/10-x)*100/w),unit((p.y*100/height-y)*100/h)])}});
  }
  return <>
    <polyline ref={preview} pointerEvents="none" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>
    <rect width="1000" height={height} fill="transparent" style={{touchAction:"none",cursor:"crosshair"}}
      onPointerDown={e=>{
        if(e.button!==0||stroke.current)return;
        e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
        stroke.current={id:e.pointerId,pts:[]};sample(e);
      }} onPointerMove={sample} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}/>
  </>;
}
