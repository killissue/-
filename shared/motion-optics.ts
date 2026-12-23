// All times are absolute. No integration over previous frames, even for springs.
export function beatClock(fps:number, bpm:number, origin=0) {
  if (![fps,bpm,origin].every(Number.isFinite) || fps<=0 || bpm<=0)
    throw Error("帧率和 BPM 必须为正，拍点偏移必须有限");
  const interval=fps*60/bpm;
  return {
    beatAt:(frame:number)=>(frame-origin)/interval,
    frameAt:(beat:number)=>origin+beat*interval,
    secondsAt:(beat:number)=>(origin+beat*interval)/fps,
  };
}

// Unit step response with zero initial velocity, including critical damping.
export function springStep(seconds:number,hz=2.2,damping=.55) {
  if (![seconds,hz,damping].every(Number.isFinite) || hz<=0 || damping<0)
    throw Error("回弹频率必须为正，阻尼不可为负");
  if (seconds<=0) return 0;
  const x=2*Math.PI*hz*seconds;
  if (damping===1) return 1-(1+x)*Math.exp(-x);
  if (damping<1) {
    const k=Math.sqrt(1-damping*damping);
    return 1-Math.exp(-damping*x)*(Math.cos(k*x)+damping*Math.sin(k*x)/k);
  }
  const k=Math.sqrt(damping*damping-1), fast=damping+k, slow=1/fast;
  return 1-(fast*Math.exp(-slow*x)-slow*Math.exp(-fast*x))/(2*k);
}

// Midpoints of equal shutter slices. A cut belongs to the new shot. The
// endpoints are shot boundaries, never the boundaries of a preview window.
export function exposureFrames(frame:number,count:number,angle:number,start:number,end:number) {
  if (!Number.isSafeInteger(count)||count<1||count>32||![frame,angle,start,end].every(Number.isFinite)
    ||angle<0||angle>360||frame<start||frame>=end) throw Error("快门、采样数或镜头范围无效");
  if (count===1||angle===0) return [frame];
  const half=angle/720, a=Math.max(start,frame-half), b=Math.min(end,frame+half);
  return Array.from({length:count},(_,i)=>a+(b-a)*(i+.5)/count);
}

const linear=Float32Array.from({length:256},(_,i)=>{
  const c=i/255;
  return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
});
const encoded=Uint8ClampedArray.from({length:16385},(_,i)=>{
  const c=i/16384;
  return 255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055);
});

// Accumulate premultiplied linear RGB, then return straight sRGB for Canvas.
export class ExposureBuffer {
  private readonly total:Float32Array;
  private count=0;
  constructor(size:number) { this.total=new Float32Array(size); }
  reset() {this.count=0;this.total.fill(0);}
  add(pixels:Uint8ClampedArray) {
    const t=this.total;
    if (pixels.length!==t.length||pixels.length%4) throw Error("采样尺寸不一致");
    for(let i=0;i<t.length;i+=4) {
      const alpha=pixels[i+3]!;
      t[i]=t[i]!+alpha*linear[pixels[i]!]!;
      t[i+1]=t[i+1]!+alpha*linear[pixels[i+1]!]!;
      t[i+2]=t[i+2]!+alpha*linear[pixels[i+2]!]!;
      t[i+3]=t[i+3]!+alpha;
    }
    this.count++;
  }
  resolve(out:Uint8ClampedArray) {
    const t=this.total;
    if (!this.count||out.length!==t.length) throw Error("没有有效的曝光采样");
    for(let i=0;i<t.length;i+=4) {
      const alpha=t[i+3]!;
      const scale=alpha ? 16384/alpha : 0;
      out[i]=encoded[Math.round(t[i]!*scale)]!;
      out[i+1]=encoded[Math.round(t[i+1]!*scale)]!;
      out[i+2]=encoded[Math.round(t[i+2]!*scale)]!;
      out[i+3]=t[i+3]!/this.count;
    }
  }
}
