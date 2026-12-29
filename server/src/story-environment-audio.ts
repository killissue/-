import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {writeFile} from "node:fs/promises";
import {mediaTool} from "../../runtime/lib/video-output.mjs";
import {environmentSoundSamples} from "../../shared/render-direction";
import type {StoryStage} from "../../shared/story-stage";
import {publicStorySoundError,verifiedStorySoundPath} from "./actions/lib/story-sound";

const exec=promisify(execFile),sr=48000,block=480;
export async function writeStoryEnvironmentMix(stage:StoryStage,seconds:number,library:string,dst:string,signal:AbortSignal){
 const sources=stage.environment_audio??[];
 if(!sources.length)throw Error("没有环境声轨");
 const outFrames=Math.round(seconds*sr),mix=new Float32Array(outFrames*2);
 for(const l of sources){
  signal.throwIfAborted();
  const file=verifiedStorySoundPath(library,l.asset);
  // The renderer is bounded independently from the source container's length.
  let stdout:Buffer;
  try{
   ({stdout}=await exec(mediaTool("ffmpeg"),["-nostdin","-v","error","-xerror","-i",file,"-map","0:a:0","-t","120","-ac","2","-ar",String(sr),"-f","f32le","pipe:1"],{encoding:"buffer",maxBuffer:sr*120*8+1024,timeout:120000,signal}));
  }catch(error){throw Error(publicStorySoundError("环境声层 "+l.id+" 无法解码："+(error instanceof Error?error.message:String(error))));}
  const pcm=Buffer.from(stdout);const frames=Math.floor(pcm.length/8);if(!frames)throw Error("环境声层 "+l.id+" 无法解码");
  const norm=Math.max(1,sources.length*.65);
  for(let i=0;i<outFrames;i+=block){
   if(i%(sr*2)===0)signal.throwIfAborted();
   const len=Math.min(block,outFrames-i),gain0=(environmentSoundSamples(stage,Math.min(stage.duration,i/sr)).find(g=>g.id===l.id)?.gain??0)/norm;
   const gain1=(environmentSoundSamples(stage,Math.min(stage.duration,(i+len)/sr)).find(g=>g.id===l.id)?.gain??0)/norm;
   for(let j=0;j<len;j++){
    const k=(Math.round(l.offset*sr)+i+j)%frames,g=gain0+(gain1-gain0)*j/len;
    mix[(i+j)*2]!+=pcm.readFloatLE(k*8)*g;mix[(i+j)*2+1]!+=pcm.readFloatLE(k*8+4)*g;
   }
  }
 }
 let peak=0;for(const v of mix)peak=Math.max(peak,Math.abs(v));
 const gain=peak>.94?.94/peak:1;
 const wav=Buffer.alloc(44+mix.length*2);wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(sr,24);wav.writeUInt32LE(sr*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);
 wav.write("data",36);wav.writeUInt32LE(mix.length*2,40);
 for(let i=0;i<mix.length;i++)wav.writeInt16LE(Math.round(Math.max(-1,Math.min(1,mix[i]!*gain))*32767),44+i*2);
 signal.throwIfAborted();await writeFile(dst,wav,{flag:"wx"});
 return {frames:outFrames,sample_rate:sr,peak:Math.min(peak,.94)};
}
