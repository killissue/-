import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { audioSyncSchema } from "../shared/audio-sync.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mediaTools = createRequire(resolve(root, "integrations/67js/package.json"));
const sampleRate = 48_000;
const bucketMs = 5;
const options = { windowsHide:true, timeout:30_000, maxBuffer:4*1024*1024 };
const planSchema = z.strictObject({
  asset_ref:z.string(),
  evidence_ref:z.string(),
  fps:z.number().int().min(1).max(120),
  media_start_frame:z.number().int().nonnegative(),
  media_frames:z.number().int().positive(),
  cues:z.array(z.strictObject({
    id:z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/i),
    label:z.string(),
    anchor:z.enum(["onset","peak"]),
    planned_frame:z.number().int().nonnegative(),
  })).min(1).max(40),
});

// Measurements use a 5 ms RMS envelope. A quiet window with no clear transient stays unresolved.
export function measureAudioAnchor(samples, rate, anchor) {
  const block = Math.max(1, Math.round(rate * bucketMs / 1000));
  const envelope = [];
  for (let offset=0; offset+block<=samples.length; offset+=block) {
    let squares=0;
    for (let i=offset; i<offset+block; i++) squares+=samples[i]**2;
    envelope.push(Math.sqrt(squares/block));
  }
  if (envelope.length < 3) return null;
  const peak=Math.max(...envelope);
  const floor=[...envelope].sort((a,b)=>a-b)[Math.floor((envelope.length-1)*.2)];
  if (peak<.008 || peak<floor*2.5) return null;
  const threshold=Math.max(.003,peak*.125,floor*3);
  const index = anchor==="peak" ? envelope.indexOf(peak)
    : envelope.findIndex((level,i)=>level>=threshold && (envelope[i+1]??0)>=threshold);
  if (index<0 || index===0 || index>=envelope.length-1) return null;
  return Math.round((index+(anchor==="peak"?.5:0))*block/rate*1000);
}

function localDelivery(path, deliveryRoot) {
  const clean = path.slice("deliverables/".length);
  const resolved=resolve(deliveryRoot,clean);
  const folder=realpathSync(dirname(resolved));
  const inside=relative(realpathSync(deliveryRoot),folder);
  if (inside===".." || inside.startsWith("../") || inside.startsWith("..\\") || isAbsolute(inside)) throw new Error("路径超出交付目录");
  return resolve(folder,relative(dirname(resolved),resolved));
}

export function buildAudioSyncEvidence(input, deliveryRoot=resolve(root, "deliverables")) {
  const plan=planSchema.parse(input);
  const validated=audioSyncSchema.parse({...plan,version:1,cues:plan.cues.map(cue=>({...cue,measured_ms:null}))});
  const source=localDelivery(validated.asset_ref,deliveryRoot);
  const actualSource=realpathSync(source);
  if (relative(source,actualSource)) throw new Error("成片必须是本地交付文件");
  const evidence=localDelivery(validated.evidence_ref,deliveryRoot);
  const folderRef=dirname(validated.evidence_ref).replaceAll("\\","/");
  const durationMs=plan.media_frames/plan.fps*1000;
  const inMedia=cue=>(cue.planned_frame-plan.media_start_frame)/plan.fps*1000;
  const sorted=[...plan.cues].sort((a,b)=>a.planned_frame-b.planned_frame);
  const previewRefs=sorted.map(cue=>`${folderRef}/${cue.id}-audition.wav`);
  // Reject collisions before creating any files. FFmpeg also refuses to overwrite on retry.
  for (const path of [evidence,...previewRefs.map(ref=>localDelivery(ref,deliveryRoot))]) {
    try { realpathSync(path); } catch(error) { if(error.code==="ENOENT") continue; throw error; }
    throw new Error(`声画测量产物已存在：${path}`);
  }
  const ffmpeg = mediaTools("ffmpeg-static");
  const seconds=ms=>(ms/1000).toFixed(3);
  const rendered=sorted.map((cue,i)=>{
    const planned=inMedia(cue);
    const previous=sorted[i-1], next=sorted[i+1];
    const start=Math.max(0,Math.floor(planned-150),previous?Math.round((inMedia(previous)+planned)/2):0);
    const end=Math.min(Math.floor(durationMs),Math.ceil(planned+180),next?Math.round((planned+inMedia(next))/2):durationMs);
    const decode=["-nostdin","-v","error","-ss",seconds(start),"-i",source,"-map","0:a:0","-vn","-t",seconds(end-start)];
    if (end-start<bucketMs*3) return {...cue,measured_ms:null};
    const pcm=execFileSync(ffmpeg,[...decode,"-ac","1","-ar",String(sampleRate),"-f","f32le","pipe:1"],options);
    const samples=new Float32Array(pcm.length/4);
    for (let n=0;n<samples.length;n++) samples[n]=pcm.readFloatLE(n*4);
    const offset=measureAudioAnchor(samples,sampleRate,cue.anchor);
    if (offset===null) return {...cue,measured_ms:null};
    const measured_ms=start+offset;
    const previewStart=Math.max(0,Math.min(Math.floor(planned),measured_ms)-100);
    const previewEnd=Math.min(Math.floor(durationMs),Math.max(Math.ceil(planned),measured_ms)+230);
    const preview_ref=previewRefs[i];
    execFileSync(ffmpeg,["-nostdin","-v","error","-n","-ss",seconds(previewStart),"-i",source,"-map","0:a:0","-vn",
      "-t",seconds(previewEnd-previewStart),"-c:a","pcm_s16le",localDelivery(preview_ref,deliveryRoot)],options);
    return {...cue,measured_ms,preview_ref};
  });
  const report=audioSyncSchema.parse({...validated,cues:rendered});
  writeFileSync(evidence,JSON.stringify({
    ...report, measurement:{signal:"实际交付文件的首条音轨",sample_rate:sampleRate,rms_window_ms:bucketMs,
      search:"计划点前 150 ms 至后 180 ms，邻近标记取中线，能量信号不明确时留空",preview:"从交付文件解码的原声片段"},
  },null,2)+"\n",{flag:"wx"});
  return report;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (process.argv.length!==3) throw new Error("Usage: node scripts/audio-sync.mjs <plan.json>");
  const plan=JSON.parse(readFileSync(resolve(process.argv[2]),"utf8"));
  const result=buildAudioSyncEvidence(plan,resolve(root,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables"));
  console.log(JSON.stringify(result,null,2));
}
