import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { z } from "../../../../runtime/actions";
import { digest } from "../../../../scripts/lib/shot-source.mjs";
import { type Values } from "../../../../shared/live-preview";
import { BusinessError } from "./audit";
import { type Target, writesEnabled } from "./shot-journal";

type Change=Target&{expected_revision:string;control:string;object_id:string;preserve:string[];
  variants:number[];intent:string;fps:number;span:[number,number]};
type Execution={shot_change:Change;plan_hash:string};
const state=z.enum(["queued","running","ready","cancelled","failed"]);
const result=z.object({
  trial:z.number().int().positive(),values:z.record(z.string(),z.number()),verified:z.literal(true),
  difference:z.object({frames:z.number().int().nonnegative(),first:z.number().nullable(),last:z.number().nullable(),
    repeat_seek:z.object({identical:z.literal(true),cache_bypassed:z.literal(true)})}),
  media:z.object({frames:z.number().int(),fps:z.number()}),
});
export const jobStatus=z.object({
  job_id:z.string(),status:state,total:z.number(),error:z.string().optional(),
  completed:z.array(z.object({trial:z.number(),values:z.record(z.string(),z.number()),media_hash:z.string(),
    changed_frames:z.number(),first:z.number().nullable(),last:z.number().nullable()})),
  video:z.string().optional(),
});
type Job={
  id:string;key:string;root:string;data:string;execution:Execution;expected:Values[];source:string;environment:string;
  identity:string;state:z.infer<typeof state>;message?:string;folder?:string;cancel:boolean;
  results:{report:z.infer<typeof result>;video:string;hash:string}[];
};
const jobs=new Map<string,Job>();
let tail=Promise.resolve();
function assertJobEnabled(){
  if(!writesEnabled())throw new BusinessError("后台试演与采用未启用");
}
export function findJob(data:string,id:string) {
  assertJobEnabled();
  const job=jobs.get(id);
  if(!job||job.data!==data)throw new BusinessError("试演已过期，请重新生成");
  return job;
}
export function viewJob(job:Job,trial?:number) {
  const video=trial&&job.results[trial-1]?.video;
  if(trial&&!video)throw new BusinessError("该候选尚未完成验证");
  return {job_id:job.id,status:job.state,total:job.expected.length,error:job.message,
    completed:job.results.map(({report,hash})=>({trial:report.trial,values:report.values,media_hash:hash,
      changed_frames:report.difference.frames,first:report.difference.first,last:report.difference.last})),
    ...(video&&{video})};
}
export async function cancelJob(job:Job){
  if(job.state==="queued"||job.state==="running"){
    job.cancel=true;
    if(job.folder)await writeFile(join(job.folder,"cancel"),"").catch(()=>{});
    if(job.state==="queued")job.state="cancelled";
  }
  return viewJob(job);
}

async function render(job:Job) {
  if(job.cancel)return;
  job.state="running";
  const folder=await mkdtemp(join(job.data,"shot-trial-"));
  job.folder=folder;
  try {
    const file=join(folder,"spec.json"),out=join(folder,"output");
    await writeFile(file,JSON.stringify(job.execution));
    if(job.cancel)return;
    assertJobEnabled();
    const child=spawn("node",["scripts/live-preview.mjs",file,out],{
      cwd:job.root,windowsHide:true,stdio:["ignore","pipe","pipe"],timeout:180000,
      env:{...process.env,DIRECTOR_URL:"http://127.0.0.1:"+(process.env.DIRECTOR_PORT||"18735"),
        DIRECTOR_SHOT_MANAGED:"1",DIRECTOR_SHOT_COMPLETED:String(job.results.length)},
    });
    let log="";
    child.stderr.on("data",chunk=>{log=(log+chunk).slice(-4000);});
    const closed=new Promise<number|null>(resolve=>{
      child.once("error",e=>{log=e.message;resolve(null);});
      child.once("close",resolve);
    });
    try {
      for await(const line of createInterface({input:child.stdout})){
        if(job.cancel)continue;
        const r=result.parse(JSON.parse(line));
        const args=job.execution.shot_change;
        if(r.trial!==job.results.length+1||JSON.stringify(r.values)!==JSON.stringify(job.expected[r.trial-1])||
          r.media.fps!==args.fps||r.media.frames!==args.span[1]-args.span[0])throw Error("候选参数或帧数和预检不一致");
        const bytes=await readFile(join(out,"trial-"+r.trial+".mp4"));
        if(bytes.length>4*1024*1024)throw Error("单版证据超过 4 MiB，请缩短试演");
        if(!job.cancel)job.results.push({report:r,hash:digest(bytes),video:bytes.toString("base64")});
      }
    } catch(e){
      child.kill();await closed;throw e;
    }
    if(await closed!==0||job.results.length!==job.expected.length)
      throw Error(log.match(/(?:^|\n)Error: ([^\n]+)/)?.[1]?.slice(0,180)??"试演失败，请检查 Node、浏览器和编码工具");
  } finally {
    job.folder=undefined;
    await rm(folder,{recursive:true,force:true,maxRetries:3});
  }
}
function enqueue(job:Job) {
  job.state="queued";job.cancel=false;job.message=undefined;
  tail=tail.then(async()=>{
    if(job.state!=="queued")return;
    try {await render(job);job.state=job.cancel?"cancelled":"ready";}
    catch(e){job.state=job.cancel?"cancelled":"failed";if(!job.cancel)job.message=(e as Error).message;}
  });
}
export function submitJob(input:Pick<Job,"root"|"data"|"key"|"execution"|"expected"|"source"|"environment"|"identity">,resume:boolean) {
  assertJobEnabled();
  const old=Array.from(jobs.values()).find(j=>j.data===input.data&&j.key===input.key);
  if(old){
    if(old.execution.plan_hash!==input.execution.plan_hash||old.identity!==input.identity)
      throw new BusinessError("幂等键已用于其他计划");
    if(resume&&(old.state==="failed"||old.state==="cancelled"))enqueue(old);
    return viewJob(old);
  }
  if(resume)throw new BusinessError("找不到可续跑的任务，请重新生成");
  if(jobs.size>=8){
    const evict=Array.from(jobs.values()).find(j=>!["queued","running"].includes(j.state));
    if(!evict)throw new BusinessError("试演队列已满，请等待或取消任务");
    jobs.delete(evict.id);
  }
  const job:Job={...input,id:randomUUID(),state:"queued",cancel:false,results:[]};
  jobs.set(job.id,job);
  enqueue(job);
  return viewJob(job);
}
