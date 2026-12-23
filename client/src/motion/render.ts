import {ExposureBuffer,exposureFrames} from "../../../shared/motion-optics";
import {motionTrack,profile,type Spectrum,type Moment} from "../../../shared/press-motion";
type Context=CanvasRenderingContext2D;
export type MotionSpec={frames?:number;bpm?:number;fps?:number;samples?:number;scale?:number;beats?:number;shutterSeconds?:number;origin?:number};
export type MotionLayer={
  draw:(ctx:Context,m:Moment,index:number,count:number)=>void;
  overlay?:(ctx:Context,m:Moment)=>void;
  cuts?:number[];
};
// Layers use centred design coordinates. Subsamples and film time are passed
// together, so lens and motion blur share the same budget. Titles may opt out.
export function film(spec:MotionSpec,spectrum:Spectrum|undefined,layer:MotionLayer){
  const {bpm,fps,samples,beats,shutterSeconds,scale=1,origin=0}={...profile,...spec};
  const track=motionTrack({bpm,fps,origin,spectrum});
  const frames=spec.frames??Math.floor(track.frameAt(beats)+1e-6);
  const cuts=layer.cuts??[];
  if(!Number.isSafeInteger(frames)||frames<1||frames>14400||!Number.isInteger(fps)||fps>120||!(scale>0&&scale<=1)||
    !Number.isSafeInteger(samples)||samples<1||samples>32||!(shutterSeconds>=0&&shutterSeconds*fps<=1)||
    cuts.some((f,i)=>!Number.isInteger(f)||f<=(cuts[i-1]??0)||f>=frames))throw Error("渲染规格或切点无效");
  const width=2*Math.floor(profile.width*scale/2),height=2*Math.floor(profile.height*scale/2);
  if(!width||!height)throw Error("画幅过小");
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  const sum=samples>1?new ExposureBuffer(width*height*4):undefined;
  function setup(){
    ctx.reset();
    ctx.translate(width/2,height/2);
    ctx.scale(width/profile.width,height/profile.height);
  }
  function paint(frame:number){
    const next=cuts.findIndex(c=>c>frame);
    const times=exposureFrames(frame,samples,shutterSeconds*fps*360,cuts[(next<0?cuts.length:next)-1]??0,cuts[next]??frames);
    sum?.reset();
    for(let i=0;i<samples;i++){
      setup();ctx.save();
      layer.draw(ctx,track.at(times[i]??frame),i,samples);
      ctx.restore();
      if(sum){
        const image=ctx.getImageData(0,0,width,height);
        sum.add(image.data);
        if(i===samples-1){sum.resolve(image.data);ctx.putImageData(image,0,0);}
      }
    }
    layer.overlay?.(ctx,track.at(frame));
    return canvas;
  }
  return {info:{width,height,frames,fps,bpm,samples,shutterSeconds,origin},paint};
}
