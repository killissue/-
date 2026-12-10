import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { probeStreams, runFfmpeg, verifyVideoOutput } from "../../../../scripts/lib/video-output.mjs";
import profile from "../../../../library/self-check/news-v1.json";
import * as schema from "../../schema";

export const selfCheckProfile = z.literal("news-v1");
const range = z.object({ first_frame:z.number().int().nonnegative(), end_frame:z.number().int().positive(),
  photo_clear_pixels:z.number().int().nonnegative(), subtitle_occluded:z.boolean() });
export const visualInput = z.object({ video_sha256:z.string().regex(/^[a-f0-9]{64}$/),
  ranges:z.array(range).min(1).max(6000) });
export type Visual = z.infer<typeof visualInput>;
type Finding = {id:string; result:"pass"|"fail"|"missing"; expected:unknown; actual:unknown};
type Round = { ref:string; video_sha256:string; inputs:string; evidence:string; findings:Finding[]; at:string };
const seal = (raw:string) => createHash("sha256").update(raw).digest("hex");
export const newSelfChecks = () => ({ id:profile.id, version:profile.version, digest:seal(JSON.stringify(profile)), rules:profile.rules });
function readPack(raw:string) { return JSON.parse(raw) as { self_check?:(ReturnType<typeof newSelfChecks>&{run_key:string}); fps:number; scenes:{id:string;dur:number}[] }; }
export function frozenChecks(raw:string) {
  const p=readPack(raw).self_check;
  if(!p)return undefined;
  const current=newSelfChecks();
  if(p.digest!==current.digest || p.version!==current.version || p.id!==current.id)
    throw Error("冻结自检规则版本不在当前工作台，请用兼容版本复测");
  if(!z.string().uuid().safeParse(p.run_key).success)throw Error("无效的自检执行单标识");
  return {...current,run_key:p.run_key};
}
async function file(ctx:Ctx, ref:string, ext:RegExp) {
  const parts=ref.split("/");
  if(parts.shift()!=="deliverables" || !parts.length || parts.some(p=>!p||p==="."||p===".."||/[\\?#:%]/.test(p)) || !ext.test(ref))
    throw Error("仅核验 deliverables 中的指定类型文件");
  const base=await realpath(ctx.paths.deliverables), path=await realpath(resolve(base,...parts)), rel=relative(base,path);
  if(!rel||rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel)||!(await stat(path)).isFile())throw Error("产物不在本地交付目录");
  return path;
}
const hashFile=async(path:string)=>{
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest("hex");
};
const key=(id:number,nonce:string)=>"self_check_run_"+id+"_"+nonce;
async function selfCheckRounds(ctx:Ctx,id:number,nonce:string):Promise<Round[]> {
  const [row]=await ctx.db<typeof schema>().select().from(schema.settings).where(eq(schema.settings.key,key(id,nonce)));
  return row ? JSON.parse(row.value) as Round[] : [];
}
const ok=(round:Round)=>round.findings.every(f=>f.result==="pass");
const status=(rounds:Round[]):"awaiting"|"passed"|"limit"|"revise"=>!rounds.length?"awaiting":ok(rounds.at(-1)!)?"passed":rounds.length>=profile.maxRounds?"limit":"revise";
export async function describeSelfChecks(ctx:Ctx,id:number,raw:string) {
  const frozen=frozenChecks(raw);
  if(!frozen)return undefined;
  const {run_key,...rules}=frozen;
  const rounds=await selfCheckRounds(ctx,id,run_key);
  return {...rules, status:status(rounds), max_rounds:profile.maxRounds,
    thresholds:{min_photo:profile.minPhoto,loudness:profile.loudness,wav_true_peak_max:profile.wavTruePeakMax,aac_true_peak_max:profile.aacTruePeakMax},
    next_action:status(rounds)==="limit"?"到达轮数上限，保留回执并人工判断，不继续自动修。":"runSelfCheck",
    latest:rounds.at(-1)??null, rounds:rounds.length};
}
const busy=new Set<number>();
export async function evaluateSelfChecks(ctx:Ctx,id:number,raw:string,ref:string,masterRef?:string,visual?:Visual,guard?:()=>Promise<void>) {
  const frozen=frozenChecks(raw);
  if(!frozen)throw Error("此执行单没有冻结自检规则");
  if(busy.has(id))throw Error("此执行单正在自检");
  busy.add(id);
  try {
    const path=await file(ctx,ref,/\.mp4$/i), videoSha=await hashFile(path);
    const master=masterRef ? await file(ctx,masterRef,/\.wav$/i):undefined;
    const masterHash=master ? await hashFile(master):"";
    const input=seal(JSON.stringify([ref,videoSha,masterRef,masterHash,visual]));
    const prior=await selfCheckRounds(ctx,id,frozen.run_key), latest=prior.at(-1);
    if(latest?.inputs===input)return {...latest,status:status(prior),round:prior.length};
    if(prior.length>=profile.maxRounds)throw Error("已到自检轮数上限；先查看最后回执并由人工判断");
    const pack=readPack(raw), fps=pack.fps, total=pack.scenes.reduce((sum,s)=>sum+s.dur,0);
    if(!Number.isSafeInteger(total)||total<1||!Number.isSafeInteger(fps)||fps<1)throw Error("冻结分镜无法核验");
    const findings:Finding[]=[];
    const count=(id:string,test:boolean,expected:unknown,actual:unknown)=>findings.push({id,result:test?"pass":"fail",expected,actual});
    const missing=(id:string,expected:unknown)=>findings.push({id,result:"missing",expected,actual:null});
    let media:Awaited<ReturnType<typeof verifyVideoOutput>>|undefined;
    try { media=await verifyVideoOutput(path); }
    catch(e) { count("K05",false,{frames:total,fps},e instanceof Error?e.message:String(e)); }
    if(media) count("K05",media.frames===total&&media.fps===fps&&Math.abs(media.duration_seconds-total/fps)<=.002&&Math.abs(media.start_seconds??Infinity)<=.002,{frames:total,fps},media);
    if(visual && media && visual.video_sha256===videoSha){
      let end=0,min=1,occluded=false,valid=true;
      const pixels=media.width*media.height;
      for(const range of visual.ranges){
        valid&&=range.first_frame===end && range.end_frame>range.first_frame && range.photo_clear_pixels<=pixels;
        end=range.end_frame; min=Math.min(min,range.photo_clear_pixels/pixels);occluded ||= range.subtitle_occluded;
      }
      count("C01/C09",valid&&end===media.frames&&min>=profile.minPhoto&&!occluded,{min_photo:profile.minPhoto,subtitle_occluded:false},
        {min_photo:min,subtitle_occluded:occluded,full_mask_coverage:valid&&end===media.frames,method:"renderer-observation"});
    }else missing("C01/C09","需要与当前视频哈希相同、全帧覆盖的渲染观测");
    try {
      const {stderr}=await runFfmpeg(["-nostdin","-hide_banner","-nostats","-i",path,"-map","0:a:0","-vn",
        "-af",`silencedetect=n=${profile.silenceThresholdDb}dB:d=${profile.silenceMinSeconds}`,"-f","null","-"]);
      const intervals=[...stderr.matchAll(/silence_start:\s*([\d.]+)[^\n]*\n[^\n]*silence_end:\s*([\d.]+)/g)].map(m=>[Number(m[1]),Number(m[2])] as const);
      let frames=0;
      const cuts=pack.scenes.slice(0,-1).map(s=>({after:s.id,at:(frames+=s.dur)/fps}));
      const off=cuts.filter(c=>!intervals.some(([a,b])=>a<=c.at&&c.at<=b));
      count("T02",!off.length,"各冻结剪点落在正片人声气口内",{cuts,silences:intervals,failed:off});
    }catch{ missing("T02","需要有声、可解码的独立播报音轨"); }
    const measure=async (filePath:string)=>{
      // loudnorm's last JSON object is the unmodified input measurement. Summary-only avoids per-frame logs on long clips.
      const {stderr}=await runFfmpeg(["-nostdin","-hide_banner","-nostats","-i",filePath,"-map","0:a:0","-vn",
        "-af","loudnorm=print_format=json","-f","null","-"]);
      const m=JSON.parse(stderr.match(/\{\s*"input_i"[\s\S]*?\}/)?.[0]??"{}");
      return {lufs:Number(m.input_i),dbtp:Number(m.input_tp)};
    };
    try {
      const aac=await measure(path);
      const audio= (await probeStreams(path)).streams.filter((s:{codec_type:string})=>s.codec_type==="audio");
      const aligned=audio.length===1&&audio[0]?.codec_name==="aac"&&Math.abs(Number(audio[0].start_time))<=.002&&
        Math.abs(Number(audio[0].duration)-total/fps)<=.024;

      if(!master)missing("S07–S09","需要实际 AAC 编码前 WAV 和当前成片");
      else {
        const wav=await measure(master);
        const min=profile.loudness[0]!, max=profile.loudness[1]!;
        count("S07–S09",[aac.lufs,aac.dbtp,wav.dbtp].every(Number.isFinite)&&aligned&&aac.lufs>=min&&aac.lufs<=max&&
          aac.dbtp<=profile.aacTruePeakMax&&wav.dbtp<=profile.wavTruePeakMax,
          {lufs:[min,max],wav_dbtp_max:profile.wavTruePeakMax,aac_dbtp_max:profile.aacTruePeakMax,single_aligned_aac:true},{aac,wav,aligned,master_sha256:masterHash});
      }
    }catch{missing("S07–S09","无法从当前视频或母带得到响度真峰值");}
    if(videoSha!==await hashFile(path)||master&&masterHash!==await hashFile(master))throw Error("检测时产物内容发生变化，未保存回执");
    await guard?.();
    const name="self-check-"+randomUUID()+".json", evidence="deliverables/self-check/"+name;
    const round={ref,video_sha256:videoSha,inputs:input,evidence,findings,at:new Date().toISOString()};
    const folder=resolve(ctx.paths.deliverables,"self-check");await mkdir(folder,{recursive:true});
    if(await realpath(folder)!==resolve(await realpath(ctx.paths.deliverables),"self-check"))throw Error("自检回执目录不允许重定向");
    await writeFile(resolve(folder,name),JSON.stringify({...round,run_id:id,round:prior.length+1,profile:newSelfChecks()},null,2)+"\n",{flag:"wx"});
    const rounds=[...prior,round], value=JSON.stringify(rounds);
    await ctx.db<typeof schema>().insert(schema.settings).values({key:key(id,frozen.run_key),value}).onConflictDoUpdate({target:schema.settings.key,set:{value}});
    const next=status(rounds);
    return {...round,status:next,round:rounds.length,
      next:next==="revise"?profile.rules.filter(r=>findings.some(f=>f.id===r.id&&f.result!=="pass")).map(r=>r.repair):[]};
  }finally{busy.delete(id);}
}
export async function requireSelfCheck(ctx:Ctx,id:number,raw:string,ref:string,evidence?:string) {
  const frozen=frozenChecks(raw);
  if(!frozen)return undefined;
  const rounds=await selfCheckRounds(ctx,id,frozen.run_key);
  const latest=evidence?rounds.find(round=>round.evidence===evidence):rounds.at(-1);
  if(!latest||!ok(latest)||latest.ref!==ref||latest.video_sha256!==await hashFile(await file(ctx,ref,/\.mp4$/i)))
    throw Error("当前成片没有匹配的通过回执；先 runSelfCheck，再登记整片批次");
  await file(ctx,latest.evidence,/\.json$/i);
  return latest;
}
