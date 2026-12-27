// Restored benchmark scene: original Forma film/absolute sampling, one signal
// position derived from the actual native stage camera. No new renderer.
import {film,type MotionSpec} from "./render";
import {referenceStack,INTRO,STAGE,OUTRO} from "../../../shared/animation-stack/reference";
import {particleField} from "../../../shared/motion-score";
import {channels,type Spectrum} from "../../../shared/press-motion";
export default function create(spec:MotionSpec,spectrum?:Spectrum){
 const r=referenceStack(),cut=INTRO+STAGE;
 const track=channels({radius:{rest:20,actions:[{kind:"ramp",amount:5,start:0,end:1.1}]}});
 const particles=particleField(80,349,(_i,rand)=>({angle:rand()*Math.PI*2,length:40+rand()*270,delay:rand()*8}), (p,f)=>{
  const t=Math.max(0,Math.min(1,(f-cut-p.delay)/40)),center=r.graphicAnchor(Math.max(cut,f));
  return{x:(center.x-.5)*1920+Math.cos(p.angle)*p.length*t,y:(center.y-.5)*1080+Math.sin(p.angle)*p.length*t};
 });
 return film({...spec,frames:INTRO+STAGE+OUTRO},spectrum,{
  cuts:[INTRO,cut],
  draw(ctx,m){
   const f=m.frame,point=r.graphicAnchor(f),x=(point.x-.5)*1920,y=(point.y-.5)*1080;
   ctx.fillStyle="#142932";ctx.fillRect(-960,-540,1920,1080);ctx.strokeStyle="#233d45";ctx.lineWidth=1;
   for(let i=-960;i<=960;i+=88){ctx.beginPath();ctx.moveTo(i,-540);ctx.lineTo(i,540);ctx.stroke();}
   for(let i=-540;i<=540;i+=88){ctx.beginPath();ctx.moveTo(-960,i);ctx.lineTo(960,i);ctx.stroke();}
   const accent=r.clock.impact(Math.max(0,f));ctx.strokeStyle="#638b92";ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,50+accent.burst*13,0,Math.PI*2);ctx.stroke();
   if(f>=cut){ctx.strokeStyle="#7db4b8";ctx.lineWidth=1.5;particles(f,4,(_,head,tail)=>{ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(head.x,head.y);ctx.stroke();});}
   ctx.fillStyle="#f6ae37";ctx.beginPath();ctx.arc(x,y,Math.max(18,track(m).radius),0,Math.PI*2);ctx.fill();
  },
  overlay(ctx,m){ctx.save();ctx.resetTransform();const w=ctx.canvas.width,h=ctx.canvas.height,final=m.frame>=cut;ctx.fillStyle="#dde6e5";ctx.font="24px sans-serif";ctx.fillText(final?"03 关系回到图形":"01 信号进入动作",32,39);ctx.font="13px sans-serif";ctx.fillStyle="#9bb4ba";ctx.fillText("FORMA / ANIMATION STACK BASELINE",32,62);ctx.fillRect(32,h-35,(w-64)*m.frame/r.clock.totalFrames,2);ctx.fillText("FRAME "+String(Math.floor(m.frame)).padStart(3,"0")+" / "+r.clock.totalFrames,32,h-12);ctx.restore();}
 });
}
