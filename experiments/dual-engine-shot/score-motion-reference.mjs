import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { audioCueTiming } from "../../shared/audio-sync.ts";
import { buildAudioSyncEvidence, measureAudioAnchor } from "../../scripts/audio-sync.mjs";
import { directorCall } from "../../scripts/67js.mjs";
import { appRoot, decodeVideo, probeVideo } from "./render-tools.mjs";

const run_id = Number(process.argv[2]);
if (!Number.isSafeInteger(run_id) || run_id < 1) throw new Error("Usage: node score-motion-reference.mjs RUN_ID");
const endpoint=process.env.DIRECTOR_URL||"http://127.0.0.1:18735";
const call=(action,args)=>directorCall(action,args,endpoint);
const {runs:[run]}=await call("listRuns",{run_id});
const previous=run?.batches.at(-1);
const movie=previous?.outputs.find(file=>/\/original\.mp4$/.test(file.ref));
const beats=previous?.outputs.find(file=>/\/motion-timing\.json$/.test(file.ref));
assert(movie&&beats&&previous&&!previous.audio_sync,"需要现有动作样片的原创交付与标记记录");
const delivery=resolve(appRoot,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables");
const disk=ref=>resolve(delivery,ref.replace(/^deliverables\//,""));
const source=disk(movie.ref);
const timing=JSON.parse(readFileSync(disk(beats.ref),"utf8"));
assert.equal(timing.run_id,run_id);
const pack=JSON.parse(run.task_pack_json);
const fps=pack.fps;
const frames=pack.scenes.reduce((sum,scene)=>sum+scene.dur,0);
assert.deepEqual([fps,frames,timing.sample_fps],[24,120,24]);
const rate=48_000;
const specifications=[
  {id:"compression",label:"软体压缩",motion:"onset",anchor:"onset",duration:.38,pan:-.13},
  {id:"release",label:"弹性释放",motion:"rebound",anchor:"peak",duration:.41,pan:.17},
  {id:"settle",label:"轻轻落稳",motion:"settle",anchor:"onset",duration:.33,pan:.04},
];
const cues=specifications.map(({id,label,motion,anchor})=>({id,label,anchor,
  planned_frame:timing.points.find(point=>point.kind===motion).frame}));
const names=`motion-sound-${run_id}-${randomUUID().slice(0,8)}`;
const folder=resolve(delivery,names);
mkdirSync(folder);
const ref=file=>`deliverables/${names}/${file}`;
const plan={asset_ref:ref("amber-sound.mp4"),evidence_ref:ref("audio-sync.json"),
  fps,media_start_frame:0,media_frames:frames,cues};
const write=(file,value)=>writeFileSync(resolve(folder,file),JSON.stringify(value,null,2)+"\n",{flag:"wx"});
const tools={ "sound-design":"Node.js 程序化合成",
  "sound-mix":"FFmpeg","sound-measure":"FFmpeg / Node.js RMS" };
const runStep=async(key,starting,perform)=>{
  const update=(status,note,evidence)=>call("updateRunStep",{run_id,key,tool:tools[key],status,note,evidence});
  await update("running",starting);
  try {
    const result=await perform();
    await update("completed",result.note,result.evidence);
    console.log(JSON.stringify({key,...result}));
    return result;
  } catch(error) {
    await update("failed",String(error.message??error).slice(0,1900)).catch(console.error);
    throw error;
  }
};

const wave=(cycles)=>Math.sin(2*Math.PI*cycles);
const rise=(t,duration)=>Math.min(1,t/duration)**2;
function drawSound(spec,index) {
  const data=new Float32Array(Math.round(spec.duration*rate));
  let noise=0, seed=(index+1)*11269;
  for(let i=Math.round(.02*rate);i<data.length;i++){
    const t=i/rate-.02;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const white=seed/2147483648-1;
    noise+=.17*(white-noise);
    let sound;
    if(spec.id==="compression"){
      const phase=109*t+9.9*(1-Math.exp(-t/.067));
      sound=rise(t,.034)*Math.exp(-t/.089)*(.34*wave(phase)+.1*wave(2.01*phase)+.21*noise);
    } else if(spec.id==="release"){
      const phase=211*t+10.2*(1-Math.exp(-t/.035));
      const body=rise(t,.024)*Math.exp(-t/.081);
      sound=body*(.44*wave(phase)+.13*wave(1.96*phase))+rise(t,.013)*Math.exp(-t/.032)*.25*(white-noise);
    } else {
      const body=rise(t,.009)*Math.exp(-t/.051);
      sound=body*(.43*wave(171*t)+.12*wave(281*t)+.035*wave(507*t))+.11*rise(t,.006)*Math.exp(-t/.023)*noise;
    }
    data[i]=sound*Math.min(1,(data.length-i)/(rate*.042));
  }
  return data;
}

function wav(samples) {
  const pcm=Buffer.alloc(44+samples.length*2);
  pcm.write("RIFF",0);pcm.writeUInt32LE(pcm.length-8,4);pcm.write("WAVEfmt ",8);
  pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(2,22);
  pcm.writeUInt32LE(rate,24);pcm.writeUInt32LE(rate*4,28);pcm.writeUInt16LE(4,32);pcm.writeUInt16LE(16,34);
  pcm.write("data",36);pcm.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++) pcm.writeInt16LE(Math.round(Math.max(-.98,Math.min(.98,samples[i]))*32767),44+i*2);
  return pcm;
}
const localRequire=createRequire(resolve(appRoot,"integrations/67js/package.json"));
const ffmpeg=localRequire("ffmpeg-static");
const ffprobe=localRequire("ffprobe-static").path;
const runTool=(file,args)=>execFileSync(file,args,{encoding:"utf8",windowsHide:true,timeout:60_000,maxBuffer:1024*1024});
const hashStream=file=>runTool(ffmpeg,["-nostdin","-v","error","-i",file,"-map","0:v:0","-c:v","copy","-f","hash","-hash","sha256","pipe:1"]).trim();

await runStep("sound-design",`按原动作参考第 ${cues.map(cue=>cue.planned_frame).join("、")} 帧设计三种有辨识度的短声音。`,async()=>{
  const stereo=new Float32Array(Math.round(frames/fps*rate)*2);
  for(const [index,spec] of specifications.entries()){
    const sound=drawSound(spec,index);
    const anchor=measureAudioAnchor(sound,rate,spec.anchor);
    assert(anchor!==null,`拟音锚点未测得：${spec.id}`);
    const shift=Math.round(cues[index].planned_frame/fps*rate-anchor/1000*rate);
    for(let i=0;i<sound.length&&i+shift<stereo.length/2;i++){
      if(i+shift<0) continue;
      const pos=(i+shift)*2;
      stereo[pos]+=sound[i]*(1-spec.pan);
      stereo[pos+1]+=sound[i]*(1+spec.pan);
    }
  }
  write("sync-plan.json",plan);
  writeFileSync(resolve(folder,"foley.wav"),wav(stereo),{flag:"wx"});
  return {note:"完成下沉摩擦、明亮回弹与低频落稳三段拟音。压缩和落稳对齐声音起点，释放对齐峰值。",evidence:ref("sync-plan.json")};
});
const mediaPath=disk(plan.asset_ref);
const mediaCheck=await runStep("sound-mix","将程序化拟音编码为 AAC，复用原批次的 H.264 画面流。",async()=>{
  runTool(ffmpeg,["-nostdin","-v","error","-n","-i",source,"-i",resolve(folder,"foley.wav"),"-map","0:v:0","-map","1:a:0",
    "-c:v","copy","-c:a","aac","-b:a","192k","-movflags","+faststart",mediaPath]);
  await decodeVideo(mediaPath);
  const checksum=hashStream(mediaPath);
  assert.equal(checksum,hashStream(source),"画面流与上一版不同");
  const video=await probeVideo(mediaPath);
  const audio=JSON.parse(runTool(ffprobe,["-v","error","-select_streams","a:0","-show_streams","-of","json",mediaPath])).streams[0];
  assert.deepEqual([video.r_frame_rate,Number(video.nb_read_frames),Number(video.duration),audio.codec_name,audio.channels,Number(audio.duration)],
    [`${fps}/1`,frames,frames/fps,"aac",2,frames/fps]);
  const picture={width:video.width,height:video.height,fps,frames,bitstream:checksum};
  write("sound-media-check.json",{original:movie.ref,asset:plan.asset_ref,picture,audio:{codec:audio.codec_name,sample_rate:audio.sample_rate,
    duration:Number(audio.duration),channels:audio.channels}});
  return {note:"完成 5 秒 H.264 + 双声道 AAC。核对 120 帧及画面流哈希。",evidence:ref("sound-media-check.json")};
});
const result=await runStep("sound-measure","从有声成片解码测量三个落点，并截出可单独试听的声音。",async()=>{
  const audio_sync=buildAudioSyncEvidence(plan,delivery);
  const results=audio_sync.cues.map(cue=>({id:cue.id,label:cue.label,...audioCueTiming(audio_sync,cue)}));
  assert(results.every(cue=>cue.measuredFrame!==undefined&&Math.abs(cue.deltaMs)<=1000/fps),"至少一个音效未测得或偏差超过一帧");
  const note=results.map(item=>`${item.label} ${item.deltaMs>0?"+":""}${item.deltaMs} ms`).join("、");
  const {batch_id}=await call("addRunBatch",{run_id,expected_previous_batch_id:previous.id,full_timeline:true,audio_sync,
    note:"琥珀回响有声版。按原动作帧配三段拟音，均由最终 AAC 音轨复测。",
    outputs:[
      {label:"声画测量依据",ref:plan.evidence_ref},{label:"媒体检查",ref:mediaCheck.evidence},
      ...audio_sync.cues.flatMap(cue=>cue.preview_ref?[{label:`${cue.label} · 成片试听`,ref:cue.preview_ref}]:[]),
      {label:"琥珀回响 · 有声版",ref:plan.asset_ref},
    ],checks:[
      {check:"两版 5 秒媒体可播放",result:"pass",note:"参考片与原画面版已验证，新增有声版完整解码且与原画面版的视频流哈希一致。",evidence:mediaCheck.evidence},
      {check:"三个音效与动作对齐",result:"pass",note,evidence:plan.evidence_ref},
    ]});
  return {note:`已登记 ${batch_id}。最终成片实测 ${note}。`,evidence:plan.evidence_ref,batch_id,results};
});
console.log(JSON.stringify({run_id,...result,asset:plan.asset_ref}));
