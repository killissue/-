// Join explicitly chosen, independently encoded shot files without rerendering unaffected shots.
import { constants } from "node:fs";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { directorCall } from "./67js.mjs";
import { refPath, sha256, compareUnchangedAudio } from "./review-revision.mjs";
import { fingerprintAudio, probeStreams, runFfmpeg, verifyVideoOutput } from "./lib/video-output.mjs";
import { requireReusableContactAudio } from "../shared/contact-audio.mjs";
import { assertIndependentSceneExport, sceneExportRanges } from "../shared/scene-export.mjs";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const mp4 = z.string().regex(/^deliverables\/.+\.mp4$/i);
const specSchema = z.object({
  run_id:z.number().int().positive(), fps:z.number().int().positive().max(120).optional(),
  clips:z.record(z.string().min(1),z.object({ref:mp4,sha256:digest})),
  original_audio_from:z.object({ref:mp4,sha256:digest}).optional(), output:mp4,
});
if (process.argv.length !== 3) throw new Error("用法：node scripts/assemble-scenes.mjs <拼接规格 JSON>");
const spec = specSchema.parse(JSON.parse(await readFile(process.argv[2],"utf8")));
const {runs} = await directorCall("listRuns",{run_id:spec.run_id},process.env.DIRECTOR_URL);
const run = runs.find(item => item.id === spec.run_id);
if (!run) throw new Error("找不到执行单");
const pack = JSON.parse(run.task_pack_json);
const fps = spec.fps ?? pack.fps ?? 30;
const frozenScenes = pack.scenes ?? [];
assertIndependentSceneExport(frozenScenes);
const scenes = sceneExportRanges(frozenScenes,pack.fps ?? 30,fps);
if (!scenes.length || Object.keys(spec.clips).length !== scenes.length || scenes.some(s=>!Object.hasOwn(spec.clips,s.scene_id)))
  throw new Error("必须为每个冻结场景提供一个明确片段");
const output = await refPath(spec.output,"new");
const scratch = await mkdtemp(join(tmpdir(),"director-scenes-"));
const manifest = join(scratch,"concat.txt"), staged = join(scratch,"joined.mp4");
const keys = ["width","height","codec_name","pix_fmt","profile","level","time_base","field_order","sample_aspect_ratio",
  "color_space","color_transfer","color_primaries","color_range"];
const specs = video=>JSON.stringify(keys.map(key=>video[key]??null));
try {
  let sample;
  const lines = [];
  for (const [index,scene] of scenes.entries()) {
    const clip = spec.clips[scene.scene_id];
    const filename = index+".mp4", stagedClip = join(scratch,filename);
    await copyFile(await refPath(clip.ref,"existing"),stagedClip);
    if (await sha256(stagedClip) !== clip.sha256) throw new Error("场景 "+scene.scene_id+" 的片段内容已变");
    const {streams:[video],streams} = await probeStreams(stagedClip);
    const [num,den] = (video?.avg_frame_rate??"").split("/").map(Number);
    if (streams.length !== 1 || video?.codec_type !== "video" || video.codec_name !== "h264" ||
      Number(video.nb_frames) !== scene.frames || num/den !== fps || !Number.isFinite(Number(video.duration)) || Math.abs(Number(video.duration)-scene.frames/fps) > 0.002 ||
      Number(video.start_time) !== 0 || (sample && specs(sample)!==specs(video)))
      throw new Error("场景 "+scene.scene_id+" 的静音 H.264 片段长度或编码规格不一致；请单镜重新导出");
    sample ??= video;
    lines.push("file '"+filename+"'");
  }
  const total = scenes.at(-1).end_frame;
  const args = ["-nostdin","-v","error","-xerror","-f","concat","-safe","1","-i",manifest];
  let audio, contactAudio;
  if (spec.original_audio_from) {
    const item=spec.original_audio_from;
    if (!run.batches.some(b=>b.outputs.some(o=>o.ref===item.ref))) throw new Error("原音轨必须来自该执行单已交付的视频");
    contactAudio = requireReusableContactAudio(run,item);
    audio = join(scratch,"original.mp4");
    await copyFile(await refPath(item.ref,"existing"),audio);
    if (await sha256(audio) !== item.sha256) throw new Error("原音轨文件内容已变");
    const { streams: sourceStreams } = await probeStreams(audio);
    if (!sourceStreams.some(s=>s.codec_type==="audio")) throw new Error("指定的原片没有音轨，不能标记为已沿用原音轨");
    const old = sourceStreams.find(s=>s.codec_type==="video");
    if (!old || !Number.isFinite(Number(old.duration)) || Math.abs(Number(old.duration)-total/fps)>0.002 || Number(old.start_time)!==0)
      throw new Error("原片时长或起点不同，不能直接沿用音轨");
    args.push("-i",audio);
  }
  await writeFile(manifest,lines.join("\n")+"\n");
  await runFfmpeg([...args,"-map","0:v:0",...(audio?["-map","1:a"]:[]),"-c","copy","-movflags","+faststart",staged]);
  const media=await verifyVideoOutput(staged,{width:sample.width,height:sample.height,frames:total,fps});
  if (audio) {
    const sound=compareUnchangedAudio(await fingerprintAudio(audio,0),await fingerprintAudio(staged,media.start_seconds));
    if (sound.result!=="pass") throw new Error("无法确认原音轨及其起点一致："+sound.note);
  }
  if (spec.original_audio_from) {
    const refreshed = (await directorCall("listRuns",{run_id:run.id},process.env.DIRECTOR_URL)).runs.find(item => item.id === run.id);
    if (!refreshed || !refreshed.batches.some(b=>b.outputs.some(o=>o.ref===spec.original_audio_from.ref)))
      throw new Error("原片登记已变，请重新核对原音轨");
    contactAudio = requireReusableContactAudio(refreshed,spec.original_audio_from);
  }
  const outputHash = await sha256(staged);
  await copyFile(staged,output,constants.COPYFILE_EXCL);
  console.log(JSON.stringify({output:spec.output,sha256:outputHash,scenes,media,original_audio_preserved:!!audio,
    ...(contactAudio ? {contact_audio:{...contactAudio,ref:spec.output,sha256:outputHash}} : {})},null,2));
} finally { await rm(scratch,{recursive:true,force:true}); }
