import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { musicAnalysisSchema, musicMaxSeconds, musicMaxUpload, type MusicAnalysis } from "../../shared/music-timing";
import { localMediaTool } from "./motion-analysis";

const exec = promisify(execFile);
const version = "1.0.1";
let busy = false;
export const musicDirectory = (data:string) => resolve(data,"music-media");

export async function readMusicAnalysis(data:string,key:string) {
  const folder=musicDirectory(data);
  if (!existsSync(resolve(folder,`${key}.m4a`))) throw new Error("本机缺少这段参考音乐，可重新分析源文件");
  const content=await readFile(resolve(folder,`${key}.json`),"utf8").catch(()=>null);
  if(!content) throw new Error("这段参考音乐的分析记录无法读取");
  const analysis=musicAnalysisSchema.parse(JSON.parse(content));
  if(analysis.key!==key) throw new Error("参考音乐与分析记录不匹配");
  return analysis;
}

export async function analyzeMusicUpload(root:string,data:string,request:Request) {
  if (busy) throw new Error("正在分析另一段音乐，请稍后再试");
  busy=true;
  let temporary="";
  try {
    const form=await request.formData();
    const file=form.get("file");
    const startValue=form.get("start_ms");
    const start=typeof startValue==="string"&&/^\d+$/.test(startValue)?Number(startValue):NaN;
    if (!(file instanceof File) || file.size<=0 || file.size>musicMaxUpload) throw new Error("请选择不超过 15 MB 的音频文件");
    if (!Number.isSafeInteger(start)||start<0||start>86_400_000) throw new Error("音乐片段起点无效");
    const tool=resolve(root,"integrations/librosa",process.platform==="win32"?"venv/Scripts/python.exe":"venv/bin/python");
    if(!existsSync(tool)) throw new Error("本机未安装 Forma 的 librosa 环境");
    const ffmpeg=localMediaTool(root,"ffmpeg");
    const directory=musicDirectory(data);
    await mkdir(directory,{recursive:true});
    temporary=await mkdtemp(resolve(directory,".analyze-"));
    const input=resolve(temporary,"input.bin");
    const pcm=resolve(temporary,"track.wav");
    await Bun.write(input,file);
    const command=(path:string,args:string[],timeout:number)=>exec(path,args,{
      timeout,windowsHide:true,maxBuffer:256_000,env:{...process.env,NUMBA_NUM_THREADS:"1",OPENBLAS_NUM_THREADS:"1"},
    });
    const audioError=()=>{throw new Error("FFmpeg 无法解码音轨，请检查文件和所选起点");};
    await command(ffmpeg,["-nostdin","-v","error","-protocol_whitelist","file,pipe","-ss",String(start/1000),"-i",input,
      "-map","0:a:0","-t",String(musicMaxSeconds),"-vn","-ac","2","-ar","22050","-c:a","pcm_s16le",pcm],9_000).catch(audioError);
    const identity=createHash("sha256");
    identity.update(`librosa-${version}\0`);
    for await(const bytes of createReadStream(pcm)) identity.update(bytes);
    const key=identity.digest("hex");
    const title=file.name.replace(/\.[^.]+$/,"").trim().slice(0,120)||"参考音乐";
    let analysis:MusicAnalysis;
    const track=resolve(directory,`${key}.m4a`);
    const metadata=resolve(directory,`${key}.json`);
    if(existsSync(track)&&existsSync(metadata)) analysis=await readMusicAnalysis(data,key);
    else {
      const {stdout}=await command(tool,["-X","utf8",resolve(root,"integrations/librosa/analyze.py"),pcm],58_000)
        .catch(error=>{ console.error("librosa analysis:",String(error.stderr??error.message).slice(-2000)); throw new Error("librosa 分析未完成，请缩短片段后重试"); });
      analysis=musicAnalysisSchema.parse({...JSON.parse(stdout),key});
      if (analysis.version!==version) throw new Error(`librosa 环境版本应为 ${version}`);
      const preview=resolve(temporary,"preview.m4a");
      await command(ffmpeg,["-nostdin","-v","error","-i",pcm,"-c:a","aac","-b:a","112k","-movflags","+faststart",preview],9_000).catch(audioError);
      const receipt=resolve(temporary,"analysis.json");
      await writeFile(receipt,JSON.stringify(analysis),{flag:"wx"});
      await rename(preview,track);
      await rename(receipt,metadata);
    }
    return {analysis,title,source_start_ms:start};
  } finally {
    if(temporary) await rm(temporary,{recursive:true,force:true}).catch(()=>undefined);
    busy=false;
  }
}
