// Join explicitly chosen, independently encoded shot files without rerendering unaffected shots.
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { directorCall } from "./lib/director-api.mjs";
import { refPath, sha256, compareUnchangedAudio } from "./review-revision.mjs";
import { fingerprintAudio, probeStreams, runFfmpeg, verifyVideoOutput } from "./lib/video-output.mjs";
import { requireReusableContactAudio } from "../shared/contact-audio.mjs";
import { assemblyClipSchema, assemblySidecarRef, assemblyVideoRef, sceneAssemblySchema } from "../shared/scene-assembly.mjs";
import { assertIndependentSceneExport, sceneExportRanges } from "../shared/scene-export.mjs";

const clipMap = z.record(z.string().min(1),assemblyClipSchema.extend({source_batch_id:z.string().min(1).max(200).optional()}));
const common = {run_id:z.number().int().positive(), output:assemblyVideoRef, original_audio_from:assemblyClipSchema.optional()};
const specSchema = z.union([
  z.object({...common,fps:z.number().int().positive().max(120).optional(),clips:clipMap}).strict(),
  z.object({...common,base:z.object({batch_id:z.string().min(1).max(200),ref:assemblyVideoRef}).strict(),
    replace:clipMap.refine(map=>Object.keys(map).length>0,"至少指定一个要换的镜头"),
    audio:z.enum(["preserve","omit"]).optional(),
  }).strict().refine(spec=>spec.audio!=="omit" || !spec.original_audio_from,"静音重拼不能同时指定原音轨"),
]);
if (process.argv.length !== 3) throw new Error("用法：node scripts/assemble-scenes.mjs <拼接规格 JSON>");
const spec = specSchema.parse(JSON.parse(await readFile(process.argv[2],"utf8")));
const getRun = async () => (await directorCall("listRuns",{run_id:spec.run_id},process.env.DIRECTOR_URL)).runs.find(item=>item.id===spec.run_id);
const run = await getRun();
if (!run) throw new Error("找不到执行单");
const pack = JSON.parse(run.task_pack_json);
const packHash = createHash("sha256").update(run.task_pack_json).digest("hex");
const frozenScenes = pack.scenes ?? [];
assertIndependentSceneExport(frozenScenes);
// A visual-only change can drift while the intervals are still compatible.
async function verifyLiveTimeline(current) {
  if (current.drift !== "drifted") return;
  const currentPlan = JSON.parse((await directorCall("buildTaskPack",{project_id:current.project_id},process.env.DIRECTOR_URL)).json);
  const liveScenes = currentPlan.scenes ?? [];
  assertIndependentSceneExport(liveScenes);
  if ((currentPlan.fps ?? 30)!==(pack.fps ?? 30) ||
      JSON.stringify(currentPlan.formats ?? [])!==JSON.stringify(pack.formats ?? []) ||
      liveScenes.length!==frozenScenes.length || liveScenes.some((scene,i)=>scene.id!==frozenScenes[i].id||scene.dur!==frozenScenes[i].dur))
    throw new Error("现规划的镜头顺序、时长、帧率或画幅已变；请冻结新规划后重新组装，不沿用旧时间轴");
}
let base, inherited, specificBatch;
let audioFrom = spec.original_audio_from;
let clips, fps;
if ("base" in spec) {
  await verifyLiveTimeline(run);
  const batch = run.batches.find(item=>item.id===spec.base.batch_id);
  if (!batch || !batch.outputs.some(item=>item.ref===spec.base.ref)) throw new Error("底稿不属于此执行单指定的交付批次");
  base=sceneAssemblySchema.safeParse(batch.scene_assemblies?.find(item=>item.output.ref===spec.base.ref)).data;
  if (!base || base.run_id!==run.id || base.pack_sha256!==packHash)
    throw new Error("原片没有同执行单的组装凭据；请用源镜头完整组装并交付一次，不能从成片猜切片");
  inherited = Object.fromEntries(base.shots.map(({scene_id,ref,sha256,source_batch_id})=>[scene_id,{ref,sha256,...(source_batch_id?{source_batch_id}:{})}]));
  if (Object.keys(spec.replace).some(id=>!Object.hasOwn(inherited,id))) throw new Error("要替换的镜头不在底稿中");
  if (base.shots.length!==frozenScenes.length || base.shots.some((shot,i)=>shot.scene_id!==frozenScenes[i]?.id))
    throw new Error("底稿的镜头顺序与冻结规划不一致");
  if (await sha256(await refPath(base.output.ref,"existing"))!==base.output.sha256)
    throw new Error("底稿成片文件内容已变");
  if (!audioFrom && spec.audio!=="omit" && base.has_audio) {
    audioFrom=base.output;
    specificBatch=batch.id;
  }
  clips={...inherited,...spec.replace};
  fps=base.fps;
  if (!Object.entries(spec.replace).some(([id,clip])=>inherited[id].sha256!==clip.sha256))
    throw new Error("替换片段内容与底稿相同，没有镜头变化");
} else {
  clips=spec.clips;
  fps=spec.fps ?? pack.fps ?? 30;
}
const scenes = sceneExportRanges(frozenScenes,pack.fps ?? 30,fps);
if (!scenes.length || Object.keys(clips).length !== scenes.length || scenes.some(s=>!Object.hasOwn(clips,s.scene_id)))
  throw new Error("必须为每个冻结场景提供一个明确片段");
const output = await refPath(spec.output,"new");
const receiptPath = await refPath(assemblySidecarRef(spec.output),"new");
const scratch = await mkdtemp(join(tmpdir(),"director-scenes-"));
const manifest = join(scratch,"concat.txt"), staged = join(scratch,"joined.mp4");
const keys = ["width","height","codec_name","pix_fmt","profile","level","time_base","field_order","sample_aspect_ratio",
  "color_space","color_transfer","color_primaries","color_range"];
const specs = video=>JSON.stringify(keys.map(key=>video[key]??null));
try {
  let sample;
  const lines = [];
  async function stageScene(scene,index) {
    const clip = clips[scene.scene_id];
    if (clip.source_batch_id) {
      const source=run.batches.find(b=>b.id===clip.source_batch_id);
      if(!source || source.full_timeline || source.covers.length!==1 || source.covers[0]!==scene.scene_id || source.outputs.filter(o=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(o.ref)).length!==1 ||
         !source.outputs.some(item=>item.ref===clip.ref))
        throw new Error("镜头 "+scene.scene_id+" 的片段不属于指定单镜批次");
    }
    const filename = index+".mp4", stagedClip = join(scratch,filename);
    await copyFile(await refPath(clip.ref,"existing"),stagedClip,constants.COPYFILE_FICLONE);
    if (await sha256(stagedClip) !== clip.sha256) throw new Error("场景 "+scene.scene_id+" 的片段内容已变");
    const {streams:[video],streams} = await probeStreams(stagedClip);
    const [num,den] = (video?.avg_frame_rate??"").split("/").map(Number);
    if (streams.length !== 1 || video?.codec_type !== "video" || video.codec_name !== "h264" ||
      Number(video.nb_frames) !== scene.frames || num/den !== fps || !Number.isFinite(Number(video.duration)) || Math.abs(Number(video.duration)-scene.frames/fps) > 0.002 ||
      Number(video.start_time) !== 0)
      throw new Error("场景 "+scene.scene_id+" 的静音 H.264 片段长度或编码规格不一致；请单镜重新导出");
    return {video,filename,scene};
  }
  // Bound subprocesses and await every in-flight validation even on rejection,
  // so scratch cleanup cannot race a failed batch. Preserve frozen order.
  for (let offset=0;offset<scenes.length;offset+=4) {
    const group=await Promise.allSettled(scenes.slice(offset,offset+4).map((scene,i)=>stageScene(scene,offset+i)));
    for (const item of group) {
      if(item.status==="rejected")throw item.reason;
      const {video,filename,scene}=item.value;
      if(sample && specs(sample)!==specs(video))throw new Error("场景 "+scene.scene_id+" 的静音 H.264 片段长度或编码规格不一致；请单镜重新导出");
      sample??=video;
      lines.push("file '"+filename+"'");
    }
  }
  const total = scenes.at(-1).end_frame;
  const args = ["-nostdin","-v","error","-xerror","-f","concat","-safe","1","-i",manifest];
  let audio, contactAudio;
  if (audioFrom) {
    const item=audioFrom;
    if (!run.batches.some(b=>b.outputs.some(o=>o.ref===item.ref))) throw new Error("原音轨必须来自该执行单已交付的视频");
    contactAudio = requireReusableContactAudio(specificBatch ? {...run,batches:run.batches.filter(b=>b.id===specificBatch)} : run,item);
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
  if (audioFrom || base || Object.values(clips).some(clip=>clip.source_batch_id)) {
    const refreshed = await getRun();
    if (!refreshed || refreshed.task_pack_json!==run.task_pack_json)
      throw new Error("执行单已变，请重新核对本次组装");
    for(const scene of scenes){
      const clip=clips[scene.scene_id];
      if(!clip.source_batch_id)continue;
      const source=refreshed.batches.find(b=>b.id===clip.source_batch_id);
      if(!source||source.full_timeline||source.covers.length!==1||source.covers[0]!==scene.scene_id||source.outputs.filter(o=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(o.ref)).length!==1||
         !source.outputs.some(item=>item.ref===clip.ref)||await sha256(await refPath(clip.ref,"existing"))!==clip.sha256)
        throw new Error("镜头批次或原件已变化："+scene.scene_id);
    }
    if (base) {
      await verifyLiveTimeline(refreshed);
      const original = refreshed.batches.find(b=>b.id===spec.base.batch_id);
      if (!original?.scene_assemblies?.some(item=>item.output.ref===base.output.ref&&item.output.sha256===base.output.sha256) ||
          await sha256(await refPath(base.output.ref,"existing"))!==base.output.sha256)
        throw new Error("组装底稿已变，请重新选择已交付的底稿");
    }
    if (audioFrom) {
      const sources = specificBatch ? refreshed.batches.filter(b=>b.id===specificBatch) : refreshed.batches;
      if (!sources.some(b=>b.outputs.some(o=>o.ref===audioFrom.ref))) throw new Error("原片登记已变，请重新核对原音轨");
      contactAudio = requireReusableContactAudio({...refreshed,batches:sources},audioFrom);
    }
  }
  const outputHash = await sha256(staged);
  const assembly = sceneAssemblySchema.parse({
    version:1, run_id:run.id, pack_sha256:packHash, output:{ref:spec.output,sha256:outputHash},
    fps, has_audio:!!audio,
    ...(contactAudio ? {contact_audio:{...contactAudio,ref:spec.output,sha256:outputHash}} : {}),
    ...(base ? {base:{batch_id:spec.base.batch_id,...base.output}} : {}),
    shots:scenes.map(({scene_id})=>({scene_id,...clips[scene_id],
      reused:!!inherited && inherited[scene_id].sha256===clips[scene_id].sha256})),
  });
  const receiptScratch=join(scratch,"assembly.json");
  await writeFile(receiptScratch,JSON.stringify(assembly,null,2)+"\n");
  await copyFile(staged,output,constants.COPYFILE_EXCL);
  try { await copyFile(receiptScratch,receiptPath,constants.COPYFILE_EXCL); }
  catch (error) { await rm(output,{force:true}); throw error; }
  console.log(JSON.stringify({output:spec.output,sha256:outputHash,scenes,media,original_audio_preserved:!!audio,
    assembly_receipt:assemblySidecarRef(spec.output),scene_assembly:assembly,
    ...(contactAudio ? {contact_audio:{...contactAudio,ref:spec.output,sha256:outputHash}} : {})},null,2));
} finally { await rm(scratch,{recursive:true,force:true}); }
