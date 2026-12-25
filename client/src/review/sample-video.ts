import { signature, type Sample } from "../../../shared/creative-review";

function wait(video:HTMLVideoElement,event:string,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    const done=()=>{
      clearTimeout(timer);
      video.removeEventListener(event,success);
      video.removeEventListener("error",fail);
      signal.removeEventListener("abort",fail);
    };
    const success=()=>{done();resolve();};
    const fail=()=>{done();reject(new Error("抽帧中断，请确认当前视频可以播放后重试。"));};
    const timer=setTimeout(fail,12000);
    video.addEventListener(event,success);
    video.addEventListener("error",fail);
    signal.addEventListener("abort",fail);
    if(signal.aborted) fail();
  });
}
export async function sampleVideo(src:string,signal:AbortSignal,progress:(text:string)=>void,times?:number[]){
  const video=document.createElement("video");
  video.muted=true;
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  const result:Sample[]=[];
  try{
    video.src=src;
    await wait(video,"loadeddata",signal);
    const duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0) throw new Error("无法读取影片时长");
    const count=times?.length??Math.min(100,Math.max(3,Math.ceil(duration/6)));
    canvas.width=times?400:224;
    canvas.height=Math.max(1,Math.min(400,Math.round(canvas.width*video.videoHeight/video.videoWidth)));
    const tiny=document.createElement("canvas");
    tiny.width=64;tiny.height=36;
    const small=tiny.getContext("2d",{willReadFrequently:true})!;
    for(let i=0;i<count;i++){
      const time=times?.[i]??duration*(i+.5)/count;
      if(time<0||time>=duration)continue;
      video.currentTime=time;
      await wait(video,"seeked",signal);
      ctx.drawImage(video,0,0,canvas.width,canvas.height);
      small.drawImage(canvas,0,0,64,36);
      result.push({time,thumb:canvas.toDataURL("image/jpeg",.86),
        vector:signature(small.getImageData(0,0,64,36).data,64,36)});
      progress(`抽帧中 · ${i+1} / ${count}`);
    }
    return result;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
