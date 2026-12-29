import {environmentSoundSamples} from "../../../shared/render-direction";
import type {StoryStage} from "../../../shared/story-stage";
/** Sound is opt-in and local. No autoplay on opening a stage. Each decoded
 * buffer is hashed before use. Scrub/pause restarts at authored seconds. */
export function createEnvironmentSoundPlayer(onError:(message:string)=>void){
 let ctx:AudioContext|undefined;
 let disposed=false,generation=0,key="",lastTime=0,lastClock=0,playing=false;
 type Entry={id:string,buffer:AudioBuffer,gain:GainNode,source?:AudioBufferSourceNode,start:number,offset:number};
 let rows:Entry[]=[];
 const stop=()=>{for(const r of rows){try{r.source?.stop()}catch{}r.source?.disconnect();r.source=undefined;}playing=false;};
 const release=()=>{stop();for(const r of rows)r.gain.disconnect();rows=[];};
 async function enable(){if(disposed)return;ctx??=new AudioContext();await ctx.resume();}
 async function update(stage:StoryStage,time:number,play:boolean){
  if(disposed||!ctx)return;
  const current=ctx;
  const list=stage.environment_audio??[];
  const next=JSON.stringify(list.map(l=>[l.id,l.asset.ref,l.asset.sha256,l.asset.bytes]));
  if(next!==key){
   key=next;release();const run=++generation;
   try{
    const loaded=await Promise.all(list.map(async l=>{
     const res=await fetch(l.asset.ref,{credentials:"same-origin"});if(!res.ok)throw Error("环境声无法读取："+l.id);
     const data=await res.arrayBuffer();
     if(data.byteLength!==l.asset.bytes)throw Error("环境声原件大小不符："+l.id);
     const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data))).map(v=>v.toString(16).padStart(2,"0")).join("");
     if(hash!==l.asset.sha256)throw Error("环境声原件指纹不符："+l.id);
     const buffer=await current.decodeAudioData(data);if(!buffer.duration)throw Error("无效声音："+l.id);
     return {id:l.id,buffer};
    }));
    if(disposed||generation!==run)return;
    rows=loaded.map(l=>{const gain=current.createGain();gain.gain.value=0;gain.connect(current.destination);return {...l,gain,start:0,offset:0}});
   }catch(err){if(generation===run)onError(err instanceof Error?err.message:String(err));return;}
  }
  if(!play||!rows.length){stop();return;}
  const clock=current.currentTime;
  const seek=!playing||Math.abs(time-lastTime-(clock-lastClock))>.25;
  if(seek){
   stop();
   for(const r of rows){
    const l=list.find(l=>l.id===r.id)!;const node=current.createBufferSource();node.buffer=r.buffer;node.loop=true;node.connect(r.gain);
    const duration=Math.min(120,r.buffer.duration);node.loopEnd=duration;node.start(0,(time+l.offset)%duration);r.source=node;
   }
   playing=true;
  }
  for(const g of environmentSoundSamples(stage,time)){
   const row=rows.find(r=>r.id===g.id);row?.gain.gain.setTargetAtTime(g.gain/Math.max(1,list.length*.65),clock,.025);
  }
  lastClock=clock;lastTime=time;
 }
 return {enable,update,dispose(){disposed=true;generation++;release();void ctx?.close();}};
}
