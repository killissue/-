import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { mediaTool } from "../../scripts/lib/video-output.mjs";

const exec = promisify(execFile);
const maxSize = 12 * 1024 * 1024;
const maxFiles = 12;
const idPattern = /^[a-f0-9]{64}$/;
const uploading = new Set<string>();
export type ReverseClip = { id:string; title:string; format:"mp4"|"webm"; bytes:number; duration:number; width:number;height:number; at:string };
export function reverseVideoDir(data:string,project:number,created=0) {
  if (!Number.isSafeInteger(project) || project < 1) throw new Error("逆向工程项目无效");
  if (!Number.isSafeInteger(created) || created<0) throw new Error("逆向工程创作时间无效");
  return resolve(data,"reverse-video",`${project}-${created}`);
}
export async function getReverseClip(folder:string,id:string):Promise<ReverseClip | null> {
  if (!idPattern.test(id)) return null;
  const raw = await readFile(resolve(folder,id+".json"),"utf8").catch(() => null);
  if (!raw) return null;
  const clip=JSON.parse(raw) as ReverseClip;
  return clip.id===id && (clip.format==="mp4"||clip.format==="webm") ? clip : null;
}
export async function listReverseVideos(folder:string) {
  const names=await readdir(folder).catch(error=>{
    if (error?.code === "ENOENT") return [];
    throw error;
  });
  const rows=await Promise.all(names.filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(name=>getReverseClip(folder,name.slice(0,-5))));
  return rows.flatMap(row=>row?[row]:[]).sort((a,b)=>b.at.localeCompare(a.at));
}
export async function reverseVideoFile(folder:string,id:string) {
  const clip=await getReverseClip(folder,id);
  return clip ? `${id}.${clip.format}` : null;
}
export async function importReverseVideo(folder:string,file:File):Promise<ReverseClip> {
  if (file.size === 0 || file.size > maxSize) throw new Error("请选择不超过 12 MiB 的 MP4 或 WebM 参考短片");
  const ext=file.name.split(".").at(-1)?.toLowerCase();
  if(ext!=="mp4" && ext!=="webm") throw new Error("仅支持 MP4 或 WebM");
  if(uploading.has(folder)) throw new Error("当前项目正在导入一支参考视频，请稍后重试");
  uploading.add(folder);
  try {
    const bytes=Buffer.from(await file.arrayBuffer());
    const mp4=bytes.subarray(4,8).toString("ascii")==="ftyp";
    const webm=bytes.subarray(0,4).toString("hex")==="1a45dfa3";
    if (!(ext==="mp4"?mp4:webm)) throw new Error("文件内容不是所选视频格式");
    const id=createHash("sha256").update(bytes).digest("hex");
    const existing=await getReverseClip(folder,id);
    if(existing) return existing;
    if((await listReverseVideos(folder)).length >= maxFiles) throw new Error("每个逆向项目最多保留 12 支参考短片");
    await mkdir(folder,{recursive:true});
    const fileName=resolve(folder,`${id}.${ext}`);
    const temp=resolve(folder,`.${randomUUID()}.tmp`);
    const metaTemp=temp+".json";
    try {
      await writeFile(temp,bytes,{flag:"wx"});
      const {stdout}=await exec(mediaTool("ffprobe"),["-v","error","-protocol_whitelist","file,pipe",
        "-f",ext==="mp4"?"mov":"matroska","-select_streams","V:0","-show_entries","stream=width,height,codec_name:format=duration",
        "-of","json",temp],{timeout:8000,maxBuffer:50_000,windowsHide:true}).catch(()=>{throw new Error("无法探测参考视频，请检查文件，或确认本机 FFprobe 可用");});
      const p=JSON.parse(stdout), s=p.streams?.[0], duration=Number(p.format?.duration);
      const width=Number(s?.width),height=Number(s?.height);
      if(!Number.isFinite(duration)||duration<.5||duration>180||!Number.isInteger(width)||!Number.isInteger(height)||
        width<16||height<16||width>4096||height>4096||!(ext==="mp4"?["h264","av1","hevc"].includes(s.codec_name):["vp8","vp9","av1"].includes(s.codec_name))) {
        throw new Error("请输入 0.5–180 秒、分辨率不超过 4096 的常见编码视频");
      }
      const clip:ReverseClip={id,title:file.name.split(/[\\/]/).at(-1)!.replace(/[\x00-\x1f]/g,"").slice(0,120),
        format:ext,bytes:bytes.length,duration,width,height,at:new Date().toISOString()};
      await writeFile(metaTemp,JSON.stringify(clip),{flag:"wx"});
      await rename(temp,fileName);
      try { await rename(metaTemp,resolve(folder,id+".json")); } catch(error) { await rm(fileName,{force:true}); throw error; }
      return clip;
    } finally {await Promise.all([rm(temp,{force:true}),rm(metaTemp,{force:true})]);}
  } finally {uploading.delete(folder);}
}

// A browser can accept just the audio stream in a valid video. Keep the viewing
// proxy separate from the source used for analysis, segment IDs and evidence.
type PreviewFormat="mp4"|"webm";
const converting=new Map<string,Promise<void>>();
export function previewName(id:string,format:string) {
  if (!idPattern.test(id) || (format!=="mp4" && format!=="webm")) throw Error("兼容预览参数无效");
  return `preview-v1-${id}.${format}`;
}
// Read one clean source frame, without player controls, annotations or source metadata.
export async function reverseSkillPoster(folder:string,id:string,second:number) {
  const clip=await getReverseClip(folder,id);
  if(!clip || !Number.isFinite(second) || second<0 || second>=clip.duration)
    throw Error("请检查参考片和取帧时间。");
  const source=resolve(folder,id+"."+clip.format);
  if(createHash("sha256").update(await readFile(source)).digest("hex")!==id)
    throw Error("原片已更换，请重新导入。");
  try {
    // Decode a short lead-in and hold the final frame for timestamps just beyond its PTS.
    const start=Math.max(0,second-1);
    const {stdout}=await exec(mediaTool("ffmpeg"),["-nostdin","-v","error","-protocol_whitelist","file,pipe",
      "-threads","2","-ss",String(start),"-f",clip.format==="mp4"?"mov":"matroska","-i",source,
      "-map","0:V:0","-map_metadata","-1","-an","-sn","-dn","-frames:v","1","-filter_threads","1",
      "-vf","tpad=stop_mode=clone:stop_duration=1,trim=start="+(second-start).toFixed(6)+
        ",scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-threads","1","-c:v","mjpeg","-q:v","3","-f","image2pipe","pipe:1"],
      {encoding:"buffer",timeout:12000,maxBuffer:3*1024*1024,windowsHide:true});
    if(stdout.length) return stdout;
  } catch { throw Error("无法从参考片取帧，请检查 FFmpeg 和原片后重试。"); }
  throw Error("参考片中没有可读取的画面。");
}

export async function prepareReversePreview(folder:string,id:string,format:PreviewFormat) {
  const output=resolve(folder,previewName(id,format));
  const active=converting.get(output);
  if(active) return active;
  if(converting.size>=2) throw Error("正在生成其他预览，请稍后重试。");
  const job=transcodePreview(folder,id,format,output).finally(()=>converting.delete(output));
  converting.set(output,job);
  return job;
}
async function transcodePreview(folder:string,id:string,format:PreviewFormat,output:string) {
  const clip=await getReverseClip(folder,id);
  if(!clip) throw Error("请重新选择本项目参考片。");
  const source=resolve(folder,id+"."+clip.format);
  if(createHash("sha256").update(await readFile(source)).digest("hex")!==id)
    throw Error("原片已更换，请重新导入。");
  if(await stat(output).then(info=>info.isFile()&&info.size>0,()=>false)) return;
  const temp=resolve(folder,`.${randomUUID()}.${format}`);
  const codec=format==="mp4"
    ? ["-c:v","libx264","-preset","veryfast","-crf","21","-movflags","+faststart","-c:a","aac"]
    : ["-c:v","libvpx","-deadline","realtime","-cpu-used","5","-b:v","1700k","-c:a","libopus"];
  try {
    await exec(mediaTool("ffmpeg"),["-nostdin","-v","error","-protocol_whitelist","file,pipe",
      "-threads","2","-f",clip.format==="mp4"?"mov":"matroska","-i",source,
      "-map","0:V:0","-map","0:a:0?","-sn","-dn","-map_metadata","-1","-t",String(clip.duration),
      "-filter_threads","1","-vf","scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
      "-fpsmax","30","-threads","2",...codec,"-ac","2","-b:a","128k",temp],{timeout:78000,maxBuffer:100000,windowsHide:true});
    const {stdout}=await exec(mediaTool("ffprobe"),["-v","error","-select_streams","V:0","-show_entries",
      "stream=width,height:format=duration","-of","json",temp],{timeout:5000,windowsHide:true});
    const info=JSON.parse(stdout);
    if(!info.streams?.[0]?.width || !(Math.abs(Number(info.format?.duration)-clip.duration)<.25)) throw Error();
    await rename(temp,output);
  } catch {
    throw Error("兼容预览生成失败。请检查 FFmpeg 或缩短参考片后重试，原片仍保留。");
  } finally { await rm(temp,{force:true}); }
}
