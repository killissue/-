import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { Database } from "bun:sqlite";
import { z } from "../../../../runtime/actions";
import { digest } from "../../../../scripts/lib/shot-source.mjs";
import { BusinessError } from "./audit";
import { requestKey, writesEnabled } from "./shot-journal";
import { change } from "../shot-controls";

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const execution=z.strictObject({shot_change:change,plan_hash:hash});
const state=z.enum(["queued","running","ready","cancelled","failed"]);
const result=z.object({
  trial:z.number().int().min(1).max(5),values:z.record(z.string(),z.number()),verified:z.literal(true),
  difference:z.object({frames:z.number().int().nonnegative(),first:z.number().nullable(),last:z.number().nullable(),
    repeat_seek:z.object({identical:z.literal(true),cache_bypassed:z.literal(true)})}),
  media:z.object({frames:z.number().int(),fps:z.number()}),
  cache:z.string().max(32).optional(),cache_key:hash.optional(),
});
const candidate=z.object({report:result,hash});
const record=z.strictObject({
  id:z.uuid(),key:requestKey,execution,expected:z.array(z.record(z.string(),z.number())).min(1).max(5),
  source:hash,environment:hash,identity:hash,state,message:z.string().optional(),
  phase:z.enum(["rendering","verifying","encoding","checkpoint"]).optional(),
  created_at:z.iso.datetime(),updated_at:z.iso.datetime(),attempt:z.uuid(),pid:z.number().int().positive(),
  results:z.array(candidate).max(5),
});
type Record=z.infer<typeof record>;
type Job=Record&{root:string;data:string;folder?:string;cancel:boolean};
export const jobStatus=z.object({
  job_id:z.string(),status:state,total:z.number(),error:z.string().optional(),
  completed:z.array(z.object({trial:z.number(),values:z.record(z.string(),z.number()),media_hash:z.string(),
    changed_frames:z.number(),first:z.number().nullable(),last:z.number().nullable(),cache:z.string().optional()})),
  video:z.string().optional(),phase:record.shape.phase,
});
export const jobSummary=jobStatus.omit({video:true}).extend({
  request_key:requestKey,execution,created_at:z.iso.datetime(),updated_at:z.iso.datetime(),
});
const running=new Map<string,Job>();
let tail=Promise.resolve();
const active=(s:Record["state"])=>s==="queued"||s==="running";
function assertJobEnabled(){
  if(!writesEnabled())throw new BusinessError("后台试演与采用未启用");
}
// Separate local journal: provisional trials never enter the business backup or delivery tree.
// SQLite commits metadata and the candidate BLOB together; polling never reads video BLOBs.
function access<T>(data:string,write:boolean,fn:(db:Database)=>T):T|undefined {
  const path=join(data,"shot-trials.sqlite");
  if(!write&&!existsSync(path))return;
  const db=new Database(path,{create:write,readonly:!write});
  try {
    if(write){
      db.exec("PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;");
      db.exec("CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, record TEXT NOT NULL); CREATE TABLE IF NOT EXISTS candidates(job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, trial INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(job_id,trial));");
    }
    return fn(db);
  } finally {db.close();}
}
function records(db:Database):Record[]{
  return db.query("SELECT record FROM jobs ORDER BY rowid DESC").all().map(row=>record.parse(JSON.parse((row as {record:string}).record)));
}
function get(db:Database,id:string):Record|undefined {
  const value=db.query("SELECT record FROM jobs WHERE id=?").get(id) as {record:string}|null;
  return value?record.parse(JSON.parse(value.record)):undefined;
}
function write(db:Database,job:Record){
  const value=record.parse(job);
  db.query("UPDATE jobs SET record=? WHERE id=?").run(JSON.stringify(value),value.id);
}
function persisted(job:Job):Record {
  const {root,data,folder,cancel,...stored}=job;
  return record.parse(stored);
}
function alive(pid:number){
  try{process.kill(pid,0);return true;}catch(e){return (e as NodeJS.ErrnoException).code!=="ESRCH";}
}
function interrupted(job:Record,data:string):Record {
  if(!active(job.state))return job;
  const local=running.get(job.id);
  if(local?.data===data&&local.attempt===job.attempt)return job;
  if(job.pid!==process.pid&&alive(job.pid))return job;
  return {...job,state:"cancelled",message:"服务已中断，已验证候选保留；可继续同一计划"};
}
function verifyBytes(bytes:Uint8Array|undefined,expected:string) {
  if(!bytes||bytes.length>4*1024*1024||Buffer.from(bytes).toString("ascii",4,8)!=="ftyp"||digest(bytes)!==expected)
    throw new BusinessError("试演原件损坏，请重新验证");
  return bytes;
}
function bytes(db:Database,job:Record,trial:number){
  const row=db.query("SELECT bytes FROM candidates WHERE job_id=? AND trial=?").get(job.id,trial) as {bytes:Uint8Array}|null;
  return verifyBytes(row?.bytes,job.results[trial-1]!.hash);
}
function checkpoint(job:Job,next:Record,media?:{trial:number;bytes:Uint8Array}){
  next.updated_at=new Date().toISOString();
  access(job.data,true,db=>db.transaction(()=>{
    if(get(db,job.id)?.attempt!==job.attempt)throw Error("试演已被另一任务接管");
    if(media)db.query("INSERT INTO candidates(job_id,trial,bytes) VALUES (?,?,?)").run(job.id,media.trial,media.bytes);
    write(db,next);
  }).immediate());
  Object.assign(job,next);
}
export function findJob(data:string,id:string){
  assertJobEnabled();
  const job=access(data,false,db=>get(db,id));
  if(!job)throw new BusinessError("试演已过期，请重新生成");
  return interrupted(job,data);
}
export function listJobs(data:string,run_id:number,identity:string,scene_id?:string){
  if(!writesEnabled())return [];
  return (access(data,false,records)??[]).filter(j=>j.identity===identity&&j.execution.shot_change.run_id===run_id&&
    (!scene_id||j.execution.shot_change.scene_id===scene_id)).map(j=>{
    const current=interrupted(j,data);
    return {...viewJob(current),request_key:j.key,execution:j.execution,created_at:j.created_at,updated_at:j.updated_at};
  });
}
export function readCandidate(data:string,job:Record,trial:number){
  if(!job.results[trial-1])throw new BusinessError("该候选尚未完成验证");
  const video=access(data,false,db=>bytes(db,job,trial));
  if(!video)throw new BusinessError("试演已过期，请重新生成");
  return Buffer.from(video).toString("base64");
}
export function viewJob(job:Record,data?:string,trial?:number) {
  const video=trial&&data?readCandidate(data,job,trial):undefined;
  return {job_id:job.id,status:job.state,total:job.expected.length,error:job.message,...(job.state==="running"&&{phase:job.phase}),
    completed:job.results.map(({report,hash})=>({trial:report.trial,values:report.values,media_hash:hash,
      changed_frames:report.difference.frames,first:report.difference.first,last:report.difference.last,cache:report.cache})),
    ...(video&&{video})};
}
export async function cancelJob(data:string,record:Record){
  const job=running.get(record.id);
  if(active(record.state)){
    if(!job||job.data!==data||job.attempt!==record.attempt)throw new BusinessError("试演由另一服务运行，请等待或关闭该服务");
    job.cancel=true;
    if(job.folder)await writeFile(join(job.folder,"cancel"),"").catch(()=>{});
    if(job.state==="queued")checkpoint(job,{...persisted(job),state:"cancelled"});
    return viewJob(persisted(job));
  }
  return viewJob(record);
}

async function render(job:Job) {
  if(job.cancel)return;
  checkpoint(job,{...persisted(job),state:"running"});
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
        DIRECTOR_SHOT_MANAGED:"1",DIRECTOR_SHOT_PARENT_PID:String(process.pid),DIRECTOR_SHOT_COMPLETED:String(job.results.length)},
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
        const item=JSON.parse(line);
        if(item?.phase!==undefined){
          const phase=record.shape.phase.parse(item.phase);
          if(item.trial!==job.results.length+1)throw Error("试演阶段序号与计划不一致");
          if(!job.cancel)checkpoint(job,{...persisted(job),phase});
          continue;
        }
        const r=result.parse(item);
        const args=job.execution.shot_change;
        if(r.trial!==job.results.length+1||JSON.stringify(r.values)!==JSON.stringify(job.expected[r.trial-1])||
          r.media.fps!==args.fps||r.media.frames!==args.span[1]-args.span[0])throw Error("候选参数或帧数和预检不一致");
        const media=await readFile(join(out,"trial-"+r.trial+".mp4"));
        const hash=digest(media);
        verifyBytes(media,hash);
        if(!job.cancel)checkpoint(job,{...persisted(job),phase:"checkpoint",results:[...job.results,{report:r,hash}]},{trial:r.trial,bytes:media});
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
  running.set(job.id,job);
  const attempt=job.attempt;
  tail=tail.then(async()=>{
    if(running.get(job.id)?.attempt!==attempt||job.state!=="queued")return;
    try {await render(job);checkpoint(job,{...persisted(job),state:job.cancel?"cancelled":"ready"});}
    catch(e){
      try{checkpoint(job,{...persisted(job),state:job.cancel?"cancelled":"failed",message:job.cancel?undefined:(e as Error).message});}
      catch(error){console.error("镜头试演记录写入失败",error);}
    }
  }).finally(()=>{
    if(running.get(job.id)?.attempt===attempt)running.delete(job.id);
  });
}
export function submitJob(input:Pick<Job,"root"|"data"|"key"|"execution"|"expected"|"source"|"environment"|"identity">,resume:boolean) {
  assertJobEnabled();
  let schedule:Job|undefined;
  const saved=access(input.data,true,db=>db.transaction(()=>{
    const all=records(db);
    const existing=all.find(j=>j.key===input.key);
    const now=new Date().toISOString();
    if(existing){
      const old=interrupted(existing,input.data);
      if(old.execution.plan_hash!==input.execution.plan_hash||old.identity!==input.identity||
        old.source!==input.source||old.environment!==input.environment||JSON.stringify(old.expected)!==JSON.stringify(input.expected))
        throw new BusinessError("幂等键已用于其他计划");
      if(!resume||active(old.state))return old;
      // Preserve only the verified, intact prefix. Corrupt or incomplete suffix is recomputed.
      let prefix=0;
      for(const item of old.results){
        try{bytes(db,old,item.report.trial);prefix++;}catch{break;}
      }
      if(old.state==="ready"&&prefix===old.expected.length)return old;
      db.query("DELETE FROM candidates WHERE job_id=? AND trial>?").run(old.id,prefix);
      const next={...old,results:old.results.slice(0,prefix),state:"queued" as const,message:undefined,
        attempt:randomUUID(),pid:process.pid,updated_at:now,phase:undefined};
      write(db,next);
      schedule={...next,root:input.root,data:input.data,cancel:false};
      return next;
    }
    if(resume)throw new BusinessError("找不到可续跑的任务，请重新生成");
    if(all.length>=8){
      const evict=all.slice().reverse().find(j=>!active(interrupted(j,input.data).state));
      if(!evict)throw new BusinessError("试演队列已满，请等待或取消任务");
      db.query("DELETE FROM jobs WHERE id=?").run(evict.id);
    }
    const next=record.parse({id:randomUUID(),key:input.key,execution:input.execution,expected:input.expected,
      source:input.source,environment:input.environment,identity:input.identity,state:"queued",
      results:[],attempt:randomUUID(),pid:process.pid,created_at:now,updated_at:now});
    db.query("INSERT INTO jobs(id,key,record) VALUES (?,?,?)").run(next.id,next.key,JSON.stringify(next));
    schedule={...next,root:input.root,data:input.data,cancel:false};
    return next;
  }).immediate())!;
  if(schedule)enqueue(schedule);
  return viewJob(saved);
}
