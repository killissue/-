// One instrument, three arrangements. No bundled music, type outlines or brand assets.
import {channels,profile,spectrumArray,type Spectrum} from "../../../shared/press-motion";
import {motionCamera} from "../../../shared/motion-camera";
import {film,type MotionSpec} from "./render";

const {sin,cos,PI}=Math, tau=PI*2;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const random=(i:number)=>{const r=sin(i*78.233+11)*43758.5453;return r-Math.floor(r);};
const {cues,camera}=profile;
type P={x:number;y:number;depth:number;scale:number};
type Bar={a:P;b:P;w:number;hue:number;light:number};

export default function create(spec:MotionSpec,spectrum?:Spectrum){
  const array=spectrumArray();
  const cameraTrack=channels({
    pitch:{rest:0,actions:[
      {kind:"ramp",amount:44,start:14.9,end:17},
      {kind:"ramp",amount:7,start:17,end:cues.drop},
      {kind:"ramp",amount:10,start:20.8,end:cues.open}
    ]},
    yaw:{rest:0,actions:[
      {kind:"ramp",amount:-.30,start:14.9,end:17.2},
      {kind:"ramp",amount:.16,start:17,end:22,curve:"linear"}
    ]}
  });
  const halo=document.createElement("canvas");
  halo.width=320;halo.height=180;
  const glow=halo.getContext("2d")!;
  return film(spec,spectrum,{
    draw(ctx,m,index,count){
      const {beat:b,seconds:t,ramp,energy,spring}=m;
      const kick=energy(.06),fold=ramp(4,8),collapse=ramp(10.75,13.05);
      const close=ramp(cues.bend,cues.closed),burst=ramp(cues.open,23.8,"out");
      const impact=spring(cues.drop,"camera");
      const bg=ctx.createRadialGradient(-180,-90,0,0,0,1150);
      bg.addColorStop(0,`hsl(${243+30*close} 62% ${15+4*kick+8*burst}%)`);
      bg.addColorStop(.6,"#0e0b26");bg.addColorStop(1,"#030512");
      ctx.fillStyle=bg;ctx.fillRect(-960,-540,1920,1080);
      for(let i=0;i<320;i++){
        const p=random(i),x=(random(i+901)-.5)*2140,y=(random(i+701)-.5)*1270;
        ctx.fillStyle=`rgba(200,215,255,${.11+p*.38})`;
        const r=p*p*2.4+.55;
        ctx.fillRect(x+sin(t+p*5)*26,y+cos(p*7+t*.6)*35,r,r);
      }
      const {pitch,yaw}=cameraTrack(m);
      const cam=motionCamera({
        pitch:pitch*PI/180,yaw,
        distance:camera.distance-380*(1-ramp(0,3.6))-90*ramp(17,cues.drop,"sm")-210*impact+715*close,
        roll:(.26-.45*ramp(0,6))*(1-collapse)+.03*sin(.8*b)*close,
        aperture:mix(7,camera.ringAperture,close)
      },index,count);
      const bars:Bar[]=[];
      array(m,({id,u,x,z,layer,rise,energy:e,wave,span,fill})=>{
        if(b>25.5)return;
        // A continuous ribbed ribbon winds around the axis, then becomes a closed rosette.
        const phase=tau*(u*1.4-.21*t),phi=tau*(u+.085*t),twist=3*phi+t*1.9;
        const half=104+147*e+36*kick;
        const angle=b*.16*close;
        const delay=Math.max(0,(b-cues.open)*60/(spec.bpm??profile.bpm)-.05*random(id)-.018*(4-layer));
        const spread=delay*(1+delay*1.5)*(320+900*random(id+9));
        const explode=1+spread/(640-78*layer);
        const rx=(x*cos(angle)+z*sin(angle))*explode,rz=(z*cos(angle)-x*sin(angle))*explode;
        const height=mix(240,40+365*e,ramp(14.2,14.9,"out"));
        const h=(28+fill*(26+170*e**1.2)+55*wave)*rise;
        const spin=delay*(5+9*random(id+7)),drift=delay*(1300+2900*random(id+3)-500*delay);
        const point=(sign:number)=>{
          const rad=300+half*.62*sign*cos(twist);
          const px=mix((u-.5)*1560,rad*cos(phi),fold);
          const py=mix(130*sin(phase)+sign*half*cos(phase),rad*sin(phi),fold);
          const pz=mix(sign*half*sin(phase),sign*half*sin(twist)+85*sin(2*phi),fold);
          const yy=mix(sign*height*.5,((1+sign*cos(spin))*h*.5)-60,close);
          return cam(mix(px,rx+sign*sin(spin)*h/2,collapse),mix(py,yy+drift+125*close,collapse),mix(pz,rz,collapse));
        };
        const a=point(-1),p=point(1);
        if(!a||!p)return;
        const w=mix(10.4,span,collapse)*Math.min(1,rise)*(a.scale+p.scale)/2;
        const hue=190+158*(.5-.5*cos(tau*(u+t*.07+layer*.073)))+22*wave;
        const light=mix(.88+.12*e,.28+.62*fill+.10*wave,close);
        bars.push({a,b:p,w,hue,light});
      });
      bars.sort((a,b)=>b.a.depth+b.b.depth-a.a.depth-a.b.depth);
      ctx.lineCap="round";
      for(const {a,b:p,w,hue,light} of bars){
        if(w<.05)continue;
        const grad=ctx.createLinearGradient(a.x,a.y,p.x,p.y);
        for(const [v,delta,l] of [[0,0,84],[.05,0,55],[.4,18,33],[.78,48,65],[.96,48,78],[1,38,98]] as const)
          grad.addColorStop(v,`hsl(${hue+delta} 98% ${l*light}%)`);
        ctx.strokeStyle=grad;ctx.lineWidth=w;
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(p.x,p.y);ctx.stroke();
        ctx.fillStyle=`hsla(${hue+34} 100% 95% / ${light*.84})`;
        ctx.beginPath();ctx.arc(p.x,p.y,w*.42,0,tau);ctx.fill();
      }
      const flare=ramp(21.8,22.7,"out")*(1-ramp(24.8,26.5));
      if(flare>0){
        ctx.save();ctx.globalCompositeOperation="lighter";
        for(let i=0;i<9;i++){
          ctx.beginPath();ctx.strokeStyle=`hsla(${185+i*14} 100% 60% / ${flare*.72})`;
          ctx.lineWidth=2.4;
          for(let j=0;j<=320;j++){
            const a=j*tau/320,r=395+60*sin(6*a+b*.9+.25*i)+25*energy(j/320);
            ctx.lineTo(r*cos(a)*1.6,r*sin(a)*.86);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      glow.drawImage(ctx.canvas,0,0,halo.width,halo.height);
      ctx.save();ctx.globalCompositeOperation="lighter";
      ctx.globalAlpha=.19+kick*.12+.16*close+.2*Math.exp(-Math.abs(b-20)*2.5);
      ctx.filter="blur(10px)";ctx.drawImage(halo,-960,-540,1920,1080);
      ctx.restore();
    },
    overlay(ctx,m){
      const {beat:b,ramp,spring}=m;
      if(b<21.98)return;
      ctx.textAlign="center";ctx.textBaseline="middle";
      const lock=ramp(25.4,27);
      ctx.fillStyle="#fff8f1";ctx.font="900 188px sans-serif";
      const title="FORMA";
      for(let i=0;i<title.length;i++){
        const s=spring(21.98,"standard",i);
        ctx.save();ctx.globalAlpha=ramp(21.98+i*.08,22.20+i*.08);
        ctx.translate((i-2)*151,150*(1-s)-20);
        ctx.rotate(.22*(1-s));
        const angle=tau*(spring(23.93,"drum")+spring(24.93,"drum"));
        const depth=2400/(2400+165*(1-cos(angle)));
        ctx.translate(0,135*sin(angle));ctx.scale(depth,depth*(.72+.28*cos(angle)));
        ctx.fillText(title[i]!,0,0);ctx.restore();
      }
      ctx.save();ctx.globalAlpha=lock;ctx.fillStyle="#91f8ff";
      ctx.font="bold 31px monospace";ctx.fillText("R E S O N A N C E",0,115);ctx.restore();
      const dot=spring(cues.signature,"signature");
      if(dot>0){ctx.fillStyle="#ff7967";ctx.beginPath();ctx.arc(405,31,20*dot,0,tau);ctx.fill();}
    }
  });
}
