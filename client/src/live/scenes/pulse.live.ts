// PULSE — a motion study. Design coordinates are centred on a 1080 × 1350 canvas.
import type { LiveScene } from "../../../../shared/live-preview";
import { impactTrack, linkShots, particleField, type Point } from "../../../../shared/motion-score";

const width=1080, height=1350, fps=30, frames=300;
const hit=42, cut=114, scatter=165, lock=240;
const score=impactTrack({fps,points:[
  {id:"strike",frame:hit},{id:"fold",frame:cut},{id:"scatter",frame:scatter},{id:"resolve",frame:lock},
]},{
  strike:{strength:1,decaySeconds:.16}, fold:{strength:.4,shake:0,light:.35},
  scatter:{strength:.85}, resolve:{strength:.65,shake:.3,decaySeconds:.25},
});
export const audioCues=score.audioCues;

type Ctx=CanvasRenderingContext2D;
const {cos,sin,PI}=Math, tau=PI*2;
const ink="#080e19", paper="#fff5dc", orange="#ff5728", blue="#69c7ff";
const colors=[paper,"#ffa260",orange,blue];
const unit=(x:number)=>Math.min(1,Math.max(0,x));
function ramp(f:number,a:number,b:number) {
  const x=unit((f-a)/(b-a));
  return x*x*(3-2*x);
}
function circle(c:Ctx,x:number,y:number,r:number,color:string) {
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,tau);c.fill();
}
function glow(c:Ctx,x:number,y:number,r:number,rgb:string,power:number) {
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,`rgba(${rgb},${power})`);g.addColorStop(1,`rgba(${rgb},0)`);
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
}
function title(c:Ctx) {
  c.font="900 224px Arial, sans-serif";c.textAlign="center";c.textBaseline="alphabetic";
  c.fillStyle=paper;c.fillText("FORMA",0,78);
}
function targets() {
  const mask=document.createElement("canvas");
  mask.width=width;mask.height=240;
  const c=mask.getContext("2d",{willReadFrequently:true})!;
  c.translate(width/2,120);title(c);
  const pixels=c.getImageData(0,0,width,240).data;
  const points:Point[]=[];
  for(let y=0;y<240;y+=3) for(let x=0;x<width;x+=3)
    if(pixels[(y*width+x)*4+3]!>128) points.push({x:x-width/2,y:y-120});
  return points;
}

const rings=29, perRing=196;
type Grain={r:number; a:number; tone:number; speed:number; target:Point};
function ripple(p:Grain,f:number) {
  const t=(f-hit)/fps;
  const phase=p.a+t*.45;
  const radius=(80+p.r*373)*(1+.085*sin(phase*6+t*2+p.r*5)+.036*cos(phase*9-t*3))
    *(1-Math.pow(1-unit(t/(.32+p.r*.75)),4)) + 39*sin(t*6-p.r*8)*ramp(t,0,.65);
  return {x:radius*cos(phase),y:radius*sin(phase)};
}

function plume(seed:number,bend:number,curve:number) {
  const points=targets();
  // The second shot starts from the previous shot's actual contours, including its winding.
  return particleField(rings*perRing,seed,(i,rand)=>{
    const p:Grain={
      r:Math.floor(i/perRing)/(rings-1),a:tau*((i%perRing)+.35*rand())/perRing,
      tone:i%perRing<8 ? 3 : (Math.floor(i/perRing)%5===0 ? 0 : rand()<.32?1:2),
      speed:rand(),target:points[Math.floor(rand()*points.length)]!,
    };
    const fold=linkShots(cut,f=>ripple(p,f),(dt,origin)=>{
      const t=dt/fps;
      const lift=ramp(dt,0,50);
      const angle=t*.45+bend*lift*(p.r*4.6+1.4*sin(p.a*3+lift*3));
      const scale=1+lift*(.36*cos(p.a*5+t*3)+.22)-.91*ramp(dt,34,51);
      return {x:(origin.x*cos(angle)-origin.y*sin(angle))*scale,
        y:(origin.x*sin(angle)+origin.y*cos(angle))*scale*(1-.52*lift)+lift*120*sin(p.a*3+t*4)*(1-ramp(dt,35,51))};
    });
    const position=linkShots(scatter,fold,(dt,from)=>{
      const f=scatter+dt;
      const t=dt/fps;
      const radius=(65+430*p.speed)*(1-Math.exp(-t*6));
      const a=p.a+sin(4*p.a)*.21+t*(1+p.speed)+p.r*1.45;
      const x=from.x+radius*cos(a), y=from.y+radius*sin(a);
      const k=ramp(f,182+p.r*12,220+p.speed*17);
      const arc=curve*.43*sin(PI*k);
      return {x:x+(p.target.x-x)*k-(p.target.y-y)*arc,y:y+(p.target.y-y)*k+(p.target.x-x)*arc};
    });
    return {tone:p.tone,position};
  },(p,f)=>p.position(f));
}

function orbit(c:Ctx,f:number) {
  const wind=ramp(f,0,hit), pull=ramp(f,22,hit);
  const theta=-2.4+wind*tau*1.25;
  const radius=338*(1-pull);
  c.save();
  c.rotate(-.6+wind*1.8);
  c.globalCompositeOperation="lighter";
  for(let j=0;j<46;j++){
    const v=j/45;
    c.strokeStyle=j%7===0?blue:paper;c.globalAlpha=(.1+.45*v)*(1-pull);c.lineWidth=j%7===0?2:1;
    c.beginPath();c.ellipse(0,0,287+119*v,92+219*v,1.35*v+wind*.8,theta-5,theta+.12);c.stroke();
  }
  for(let i=0;i<100;i++){
    const q=i/100, a=theta-2.7*q;
    c.globalAlpha=.42*(1-q);
    circle(c,radius*cos(a),radius*sin(a),43*(1-q)**2,orange);
  }
  const x=radius*cos(theta),y=radius*sin(theta);
  c.globalAlpha=1;glow(c,x,y,178,"255,63,12",.8);
  circle(c,x,y,47,orange);circle(c,x,y,30,paper);
  c.restore();
}

function guide(c:Ctx,f:number) {
  c.save();
  c.rotate(f*.002);
  for(let i=0;i<180;i++){
    const strong=i%15===0;
    c.fillStyle=strong?paper:"#556274";c.globalAlpha=strong?.85:.65;
    c.fillRect(-1,-480,2,strong?15:5);c.rotate(tau/180);
  }
  c.restore();
}

function plate(c:Ctx,f:number) {
  const chapter=f<hit?"01   /   ORBIT":f<cut?"02   /   WAVE":f<scatter?"03   /   FOLD":f<lock?"04   /   DRIFT":"05   /   FORMA";
  c.fillStyle=paper;c.textAlign="left";c.font="bold 31px Arial, sans-serif";c.fillText("PULSE", -464,-562);
  c.font="18px monospace";c.textAlign="right";c.fillText("MOTION STUDY     /     01",464,-564);
  c.fillStyle="#536074";c.fillRect(-464,536,928,1);c.fillStyle=orange;c.fillRect(-464,535,928*(f+1)/frames,3);
  c.fillStyle=paper;c.textAlign="left";c.fillText(chapter,-464,583);c.textAlign="right";
  c.fillText(String(f).padStart(3,"0")+"   /   300",464,583);
}

export default function create():LiveScene<null> {
  let field:ReturnType<typeof plume>|undefined, key="";
  return {
    width,height,fps,frames,title:"脉冲 · PULSE",focus:hit,initial:()=>null,
    controls:[
      {key:"response",label:"冲击联动",initial:1,min:0,max:1.5,step:.1,from:hit},
      {key:"bend",label:"扭转",initial:1,min:-1,max:2,step:.1,from:cut+1},
      {key:"curve",label:"聚字弧度",initial:1,min:-1,max:2,step:.1,from:183},
      {key:"seed",label:"粒子种子",initial:23,min:1,max:999,step:1,from:hit},
    ],
    draw(c,f,v) {
      const k=score.at(f), gain=v.response!;
      const flash=k.light*gain, time=f/fps;
      c.save();c.translate(width/2,height/2);
      c.fillStyle=ink;c.fillRect(-540,-675,width,height);
      c.save();c.translate(11*k.dx*gain,14*k.dy*gain);
      const end=ramp(f,lock,lock+14);
      glow(c,0,0,690,"31,70,130",.26+.12*sin(time*2));
      glow(c,0,0,490,"255,68,18",.09+.08*sin(time*3)+flash*.48);
      guide(c,f);
      if(f<hit)orbit(c,f);
      const core=(65+14*sin(f*.16))*(1-.84*ramp(f,24,hit))+78*k.burst*gain+195*end;
      glow(c,0,0,core*2.7,"255,60,10",.48);
      circle(c,0,0,core,orange);
      circle(c,0,0,core*(.7+.275*end),ink);
      if(f>=hit && f<lock+14) {
        if(!field||key!==v.seed+":"+v.bend+":"+v.curve) {
          key=v.seed+":"+v.bend+":"+v.curve; field=plume(v.seed!,v.bend!,v.curve!);
        }
        c.save();c.globalCompositeOperation="lighter";
        c.globalAlpha=(1-end)*(.74+.26*ramp(f,192,228));
        const lines=colors.map(()=>new Path2D());
        field(f,1.1+k.burst*gain*1.8,({tone},head,tail)=>{
          const path=lines[tone]!;
          path.moveTo(tail.x,tail.y);path.lineTo(head.x+.01,head.y);
        });
        c.lineCap="round";c.lineWidth=2.6+1.3*ramp(f,190,231);
        lines.forEach((line,i)=>{c.strokeStyle=colors[i]!;c.stroke(line);});
        c.restore();
      }
      if(f>=lock) {
        c.save();c.globalAlpha=end;
        c.scale(1+.03*flash,1+.03*flash);title(c);
        c.font="bold 20px monospace";c.fillStyle=paper;c.textAlign="center";
        c.globalAlpha=ramp(f,246,262);c.fillText("M O T I O N     S T U D I E S",0,137);
        c.rotate(f*.046);circle(c,core,0,12,paper);c.restore();
      }
      c.restore();
      if(flash>.002){c.globalAlpha=Math.min(.46,flash*.34);c.fillStyle=paper;c.fillRect(-540,-675,width,height);c.globalAlpha=1;}
      plate(c,f);c.restore();
    },
  };
}
