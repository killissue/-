// A project may also supply the original pre-FX spectrum instead of analysing the final mix.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mediaTool} from "./media-tools.mjs";
import profile from "../../shared/press-play.json" with {type:"json"};

const {sampleRate,window:size,lowHz,highHz,bands,fps,release,rangeDb,percentile}=profile.spectrum;
const win=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(i*2*Math.PI/(size-1)));
const edge=Array.from({length:bands+1},(_,i)=>lowHz*(highHz/lowHz)**(i/bands)*size/sampleRate);
const order=Array.from({length:size},(_,n)=>parseInt(n.toString(2).padStart(Math.log2(size),"0").split("").reverse().join(""),2));
const cos=win.map((_,i)=>Math.cos(i*2*Math.PI/size)),sin=win.map((_,i)=>Math.sin(i*2*Math.PI/size));

export function analyse(samples,{bpm=profile.bpm,origin=0,fps:videoFps=profile.fps}={}){
  const frames=Math.floor(samples.length*fps/sampleRate)+2;
  const re=new Float64Array(size),im=new Float64Array(size),power=new Float64Array(size/2+1);
  const values=new Float64Array(frames*bands),out=Buffer.alloc(values.length);
  let peak=0;
  for(const x of samples)peak=Math.max(peak,Math.abs(x));
  if(!Number.isFinite(peak))throw Error("音频样本异常");
  if(!peak)return {fps,frames,bands,data:out.toString("base64")};
  for(let f=0;f<frames;f++){
    const offset=Math.floor(f*sampleRate/fps)-size/2;
    im.fill(0);
    for(let i=0;i<size;i++)re[order[i]]=win[i]*(samples[offset+i]??0)/peak;
    for(let span=2;span<=size;span*=2){
      for(let j=0;j<size;j+=span)for(let k=0;k<span/2;k++){
        const a=j+k,b=a+span/2,q=k*size/span;
        const u=re[b]*cos[q]+im[b]*sin[q],v=im[b]*cos[q]-re[b]*sin[q];
        re[b]=re[a]-u;im[b]=im[a]-v;re[a]+=u;im[a]+=v;
      }
    }
    for(let i=0;i<power.length;i++)power[i]=re[i]**2+im[i]**2;
    for(let j=0;j<bands;j++){
      const lo=Math.ceil(edge[j]),hi=Math.ceil(edge[j+1]);
      let sum=0;
      for(let i=lo;i<hi;i++)sum+=power[i];
      const x=(edge[j]+edge[j+1])/2,a=Math.floor(x);
      const value=hi>lo?sum/(hi-lo):power[a]*(1-x+a)+power[a+1]*(x-a);
      values[f*bands+j]=10*Math.log10(value+1e-9);
    }
  }
  const at=beat=>Math.floor(fps*(beat*60/bpm+origin/videoFps));
  const from=Math.max(0,at(profile.cues.click)),to=Math.min(frames,at(profile.cues.signature));
  // Equalisation offsets cancel against per-band reference levels. A noise
  // floor prevents boosting inaudible bins and long silent passages.
  for(let j=0;j<bands;j++){
    const active=to-from>=fps;
    const db=Array.from({length:active?to-from:frames},(_,i)=>values[((active?from:0)+i)*bands+j]).sort((a,b)=>a-b);
    const q=percentile*(db.length-1),a=Math.floor(q);
    const high=Math.max(-55,db[a]+(q-a)*(db[Math.ceil(q)]-db[a]));
    let prev=0;
    for(let i=j;i<values.length;i+=bands){
      prev=Math.max(prev*release,Math.min(1,1+(values[i]-high)/rangeDb));
      out[i]=Math.floor(255*prev);
    }
  }
  return {fps,frames,bands,data:out.toString("base64")};
}
export async function audioSpectrum(path,options){
  const {stdout}=await promisify(execFile)(mediaTool("ffmpeg"),["-nostdin","-v","error","-protocol_whitelist","file",
    "-i",path,"-map","0:a:0","-ac","1","-ar",String(sampleRate),"-f","f32le","pipe:1"],
    {encoding:"buffer",maxBuffer:128*1024*1024,timeout:120000});
  return analyse(new Float32Array(stdout.buffer,stdout.byteOffset,stdout.length/4),options);
}
