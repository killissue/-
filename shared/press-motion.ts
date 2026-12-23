// Sampling is stateless. Keep music offsets in seconds, choreographic offsets in beats.
import profile from "./press-play.json";
import {beatClock,springStep} from "./motion-optics";
export {profile};
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const mix=(a:number,b:number,u:number)=>a+(b-a)*u;
const symmetric=(x:number,n:number)=>x<.5?(2*x)**n/2:1-(2-2*x)**n/2;
const curves={
  io:(x:number)=>symmetric(x,3), out:(x:number)=>1-(1-x)**3, out5:(x:number)=>1-(1-x)**5,
  in:(x:number)=>x**3, ioq:(x:number)=>symmetric(x,2), sm:(x:number)=>x*x*(3-2*x),
  expo:(x:number)=>x===1?1:1-2**(-10*x), io5:(x:number)=>symmetric(x,5), linear:(x:number)=>x
};
type Ease=keyof typeof curves;
type Response=keyof typeof profile.springs | readonly [number,number];
export function progress(beat:number,start:number,end:number,curve:Ease="io"){
  if(!(end>start)||![start,end,beat].every(Number.isFinite)) throw Error("动效拍位区间无效");
  return curves[curve](clamp((beat-start)/(end-start)));
}

export type Spectrum={fps:number;frames:number;bands:number;data:string};
export function readSpectrum({fps,frames,bands,data}:Spectrum){
  if(![fps,frames,bands].every(n=>Number.isSafeInteger(n)&&n>0)||frames*bands>20_000_000||
    typeof data!=="string"||data.length!==4*Math.ceil(frames*bands/3)) throw Error("频谱规格或长度无效");
  const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
  if(bytes.length!==frames*bands) throw Error("频谱数据不完整");
  return (seconds:number,band:number)=>{
    if(!Number.isFinite(seconds)||!Number.isFinite(band)) throw Error("频谱位置无效");
    if(seconds<0||seconds*fps>=frames) return 0;
    const t=Math.min(frames-1,seconds*fps),i=Math.floor(t),u=clamp(band)*(bands-1),j=Math.floor(u);
    const row=(r:number)=>mix(bytes[r*bands+j]!,bytes[r*bands+Math.min(j+1,bands-1)]!,u-j);
    return mix(row(i),row(Math.min(i+1,frames-1)),t-i)/255;
  };
}

export function motionTrack({fps=profile.fps,bpm=profile.bpm,origin=0,spectrum}:{
  fps?:number;bpm?:number;origin?:number;spectrum?:Spectrum
}={}){
  const clock=beatClock(fps,bpm,origin);
  const amplitude=spectrum?readSpectrum(spectrum):()=>0;
  function at(frame:number){
    if(!Number.isFinite(frame)) throw Error("帧号无效");
    const beat=clock.beatAt(frame),seconds=frame/fps;
    const spring=(start:number,response:Response="standard",index=0,spacing=profile.array.letterBeats)=>{
      const pair=typeof response==="string"?profile.springs[response]:response;
      return springStep((beat-start-index*spacing)*60/bpm,pair[0]!,pair[1]!);
    };
    return {frame,beat,seconds,spring,
      ramp:(start:number,end:number,curve:Ease="io")=>progress(beat,start,end,curve),
      energy:(band:number,delay=0)=>amplitude(seconds-delay,band),
      // Unit pulse travelling along a path with distance in scene units.
      wave:(start:number,distance:number,width=90,speed=profile.array.waveSpeed)=>{
        if(![start,distance,width,speed].every(Number.isFinite)||width<=0||speed<=0) throw Error("波前参数无效");
        const age=(beat-start)*60/bpm;
        return age<0?0:Math.exp(-(((distance-age*speed)/width)**2));
      }
    };
  }
  return {...clock,at};
}
export type Moment=ReturnType<ReturnType<typeof motionTrack>["at"]>;

// Split groups continuously, then wrap a line around a moving centre.
// Outputs are world-space anchors, independent of mesh, shader and typography.
export function spectrumArray(options:Partial<typeof profile.array>={},cues=profile.cues){
  const {counts,radius,gap,width,splitBeats,layerBeats,delaySeconds}={...profile.array,...options};
  const outer=counts[0]!,levels=Math.log2(outer)-1;
  if(!counts.length||!counts.every(n=>Number.isSafeInteger(n)&&n>0)||outer<4||!Number.isInteger(levels)||
    counts.reduce((a,b)=>a+b,0)>50000||![radius,gap,width,splitBeats,layerBeats,delaySeconds].every(Number.isFinite)||
    radius<=gap*(counts.length-1)||width<=0||splitBeats<=0||Math.min(layerBeats,delaySeconds,gap)<0)
    throw Error("阵列尺寸无效，外圈须为不小于 4 的二次幂");
  return (m:Moment,visit:(v:{id:number;layer:number;u:number;x:number;z:number;angle:number;
      rise:number;energy:number;fill:number;wave:number;span:number})=>void)=>{
    const bend=m.ramp(cues.bend,cues.closed),turn=bend*2*Math.PI;
    const g=clamp((m.beat-cues.split)/(levels*splitBeats))*levels;
    const prev=Math.floor(g),next=Math.min(levels,prev+1),k=curves.out(g-prev);
    const row=(i:number,level:number)=>{
      const n=2**(level+1),u=(Math.floor(i*n/outer)+.5)/n;
      return (u-.5)*mix(224.4,width,curves.sm(level/levels));
    };
    const fill=1.18*(.3*m.ramp(cues.fill,cues.drop,"linear")+.7*m.ramp(cues.fill,cues.drop,"ioq"));
    let id=0;
    for(const [layer,count] of counts.entries()){
      const rise=layer?m.spring(cues.fill,"layer",layer,layerBeats):1;
      const r=radius-gap*layer;
      const wave=m.wave(cues.drop,(330+gap*layer)/.9,100,options.waveSpeed);
      for(let i=0;i<count;i++,id++){
        if(rise<=0)continue;
        const u=(i+.5)/count, line=mix(row(i,prev),row(i,next),k);
        const a=layer?(u-.5)*Math.PI*2:turn*line/width;
        const length=mix(width,2*Math.PI*r,bend);
        const arc=layer?r:turn===0?0:length/turn;
        const x=layer||turn?arc*Math.sin(a):line;
        const z=layer?r*Math.cos(a):-2*arc*Math.sin(a/2)**2+radius*bend;
        const band=.02+.92*Math.abs(1-(u*4+layer*.13)%2);
        visit({id,layer,u,x,z,angle:a,rise,wave,energy:m.energy(band,layer*delaySeconds),
          span:layer?15.5:mix(mix(66.3,9.2,curves.out(g/levels)),15.5,bend),
          fill:clamp((fill-u-layer*.035)/.012)});
      }
    }
  };
}

// Numeric properties can be composed without inheriting the reference scene.
// Every gesture contributes an offset to the rest pose, so overlaps add.
type Gesture={amount:number} & (
  | {kind:"ramp";start:number;end:number;curve?:Ease}
  | {kind:"spring";start:number;response?:Response}
  | {kind:"band";band:number;delaySeconds?:number}
  | {kind:"wave";start:number;spacing:number;width?:number;speed?:number}
);
export type Channel={rest:number;staggerBeats?:number;actions:readonly Gesture[]};
export function channels<K extends string>(score:Record<K,Channel>){
  const keys=Object.keys(score) as K[];
  return (m:Moment,index=0)=>{
    if(!Number.isSafeInteger(index)||index<0)throw Error("对象序号无效");
    const output=Object.create(null) as Record<K,number>;
    for(const key of keys){
      const {rest,staggerBeats=0,actions}=score[key];
      const offset=staggerBeats*index;
      let v=rest;
      for(const a of actions){
        switch(a.kind){
          case "ramp":v+=a.amount*m.ramp(a.start+offset,a.end+offset,a.curve);break;
          case "spring":v+=a.amount*m.spring(a.start+offset,a.response);break;
          case "wave":v+=a.amount*m.wave(a.start+offset,index*a.spacing,a.width,a.speed);break;
          case "band":v+=a.amount*m.energy(a.band,index*(a.delaySeconds??0));break;
          default:throw Error("未知动作 "+key);
        }
      }
      if(!Number.isFinite(v))throw Error("动作数值无效 "+key);
      output[key]=v;
    }
    return output;
  };
}
