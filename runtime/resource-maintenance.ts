import {mkdir,readFile,realpath,rename,stat,writeFile} from "node:fs/promises";
import {isAbsolute,relative,resolve,extname} from "node:path";
import {promisify} from "node:util";
import {execFile} from "node:child_process";
import {randomUUID} from "node:crypto";
import {refPath,sha256} from "../scripts/review-revision.mjs";
import {mediaTool} from "../scripts/lib/video-output.mjs";
import { resourceInScope } from "../shared/design-resources.mjs";
import {auditResources} from "../scripts/local-assist.mjs";

type Call=(name:string,args:unknown)=>Promise<unknown>;
type Output={ref:string;label:string};
type Entry={id:string;archiveSha256?:string;archive?:string;source?:string;storage?:string;project_id?:number;files?:{ref:string;model?:{sha256:string}}[]};
type Receipt={run:number;batch:string;ref:string;id?:string;error?:string;sha256?:string};
const exec=promisify(execFile);
const err=(e:unknown)=>String(e instanceof Error?e.message:e).slice(0,220);
const inside=(base:string,path:string)=>{
  const rel=relative(base,path);
  return rel && !isAbsolute(rel) && !rel.startsWith("..");
};

export function cacheKind(ref:string){
  if(/\.(wav|mp3|m4a|ogg|opus|flac)$/i.test(ref))return "sound";
  if(/\.zip$/i.test(ref))return "local";
  if(/\.glb$/i.test(ref))return "model";
  if(/\.(png|jpg|jpeg|webp|gif|mp4|webm)$/i.test(ref))return "reference";
  if(/\/(shots|storyboard|分镜|分镜表)\.md$/i.test(ref))return "recipe";
  return null;
}

export function resourceMaintenance(data:string,library:string,call:Call) {
  const folder=resolve(data,"maintenance");
  const catalog=async():Promise<Entry[]>=>JSON.parse(await readFile(resolve(library,"guides/design-assets/catalog.json"),"utf8")).resources;
  async function store(name:string,value:unknown){
    await mkdir(folder,{recursive:true});
    const temp=resolve(folder,randomUUID()+".tmp");
    await writeFile(temp,JSON.stringify(value),{flag:"wx"});
    await rename(temp,resolve(folder,name+".json"));
  }
  let recent:Receipt[]=[];
  let report:Record<string,unknown>={state:"pending"};
  async function audit(){
    const entries=await catalog();
    const root=await realpath(resolve(library,"guides"));
    const local=async(path:string)=>{
      const file=resolve(root,decodeURIComponent(path.slice(8)));
      if(!inside(root,file))throw Error("路径无效");
      const actual=await realpath(file);
      if(!inside(root,actual))throw Error("路径越界");
      return actual;
    };
    const checks=await auditResources(entries,async(path:string)=>{
      const info=await stat(await local(path));
      return !info.isFile()?"not_file":info.size?"ok":"empty";
    });
    const changed=new Set<string>();
    const hashes=new Map<string,Promise<string|null>>();
    const fileHash=(ref:string)=>{if(!hashes.has(ref))hashes.set(ref,local(ref).then(sha256).catch(()=>null));return hashes.get(ref)!;};
    for(const item of entries) {
      if(item.archiveSha256 && item.archive?.startsWith("/guides/")) {
        const hash=await fileHash(item.archive);
        if(hash!==item.archiveSha256)changed.add(item.id);
      }
      for(const file of item.files??[])if(file.model?.sha256&&file.ref.startsWith("/guides/")&&await fileHash(file.ref)!==file.model.sha256)changed.add(item.id);
      if(item.id.startsWith("auto-") && item.source?.startsWith("deliverables/") && !item.files?.some(file=>file.model?.sha256) && !item.archiveSha256){
        const exists=await refPath(item.source,"existing").then(()=>true,()=>false);
        if(!exists) changed.add(item.id);
      }
    }
    report={...checks,changed:[...changed],at:new Date().toISOString(),state:"ready"};
    await store("audit",report);
  }
  let working:Promise<void>|undefined;
  const check=()=>working??=audit().catch(e=>{report={state:"failed",error:err(e)}}).finally(()=>{working=undefined});
  let timer:ReturnType<typeof setTimeout>;
  function schedule(){
    clearTimeout(timer);
    timer=setTimeout(async()=>{await working;await check()},1500);
    timer.unref();
  }
  function start(){schedule();setInterval(()=>void check(),6*3600_000).unref()}

  async function save(project_id:number,title:string,item:Output,receipt:Receipt) {
    const ref=receipt.ref;
    const kind=cacheKind(ref);
    if(!kind)return;
    const path=await refPath(ref,"existing");
    const hash=await sha256(path);
    receipt.sha256=hash;
    const entries=await catalog(), globalId="auto-"+hash;
    const projectId="auto-p"+project_id.toString(36)+"-"+hash;
    const match=entries.find(e=>resourceInScope(e,project_id)&&(
      e.id===globalId||e.id===projectId||(kind==="local"&&e.archiveSha256===hash)||
      (kind==="model"&&e.files?.some(file=>file.model?.sha256===hash))));
    if(match){receipt.id=match.id;return}
    // Equal bytes in another private project are not a usable hit in this project.
    // Preserve earlier auto IDs and create a scoped entry only when necessary.
    const id=entries.some(e=>e.id===globalId)?projectId:globalId;
    if((await stat(resolve(library,"guides/design-assets",id)).catch(()=>null)))
      throw Error("缓存目录已存在但未登记，保留原文件");
    const files:{role:string;name:string;data_base64:string;label:string}[]=[];
    const add=(role:string,name:string,bytes:Buffer,label:string)=>files.push({role,name,label,data_base64:bytes.toString("base64")});
    const size=(await stat(path)).size;
    if(!size)throw Error("文件为空");
    const suffix=extname(ref).toLowerCase();
    if(kind==="reference"){
      const {stdout}=await exec(mediaTool("ffmpeg"),["-v","error","-nostdin","-protocol_whitelist","file,pipe",
        "-format_whitelist","mov,matroska,webm,png_pipe,jpeg_pipe,webp_pipe,gif","-i",path,"-map","0:V:0","-vf","scale=480:320:force_original_aspect_ratio=decrease","-frames:v","1",
        "-c:v","mjpeg","-f","image2pipe","pipe:1"],{encoding:"buffer",windowsHide:true,timeout:15000,maxBuffer:1024*1024});
      if(!stdout.length)throw Error("无法生成封面");
      add("poster","poster.jpg",stdout,"画面预览");
    }
    const copy=size<=(kind==="model"?64:9)*1024*1024;
    if(copy&&kind!=="model") add(kind==="local"?"archive":"file","asset"+suffix,await readFile(path),item.label.slice(0,80)||"工程产物");
    const source={...receipt,project_id,size,kind};
    add("file","source.json",Buffer.from(JSON.stringify(source)),"来源与指纹");
    if(await sha256(path)!==hash) throw Error("归档时文件发生变化");
    const saved=await call("saveDesignResource",{catalog:"design-assets",id,expected:null,entry:{
      project_id,kind:copy?kind:"reference",storage:"project_cache",source:ref,
      title:(title+" · "+item.label).slice(0,160),
      summary:"项目 #"+project_id+" 执行单 #"+receipt.run+" "+receipt.batch+" 的工程资料。"+(copy?"附原文件。":"大文件沿用交付路径。"),
      keywords:[title.slice(0,60),item.label.slice(0,60),suffix.slice(1)].filter(Boolean),
    },files,...(kind==="model"&&copy&&{model_ref:ref})}) as {id:string};
    receipt.id=saved.id;
  }
  let queue=Promise.resolve();
  async function archive(run:number,batch:string){
    const {runs}=await call("listRuns",{run_id:run}) as {runs:{project_id:number;title:string;batches:{id:string;outputs:Output[]}[];outputs:Output[]}[]};
    const row=runs[0]!;
    const delivered=new Set(row.batches.flatMap(b=>b.outputs.map(o=>o.ref.replace(/^\//,""))));
    const outputs=batch==="final"?row.outputs.filter(o=>!delivered.has(o.ref.replace(/^\//,""))):row.batches.find(b=>b.id===batch)?.outputs;
    const receipts:Receipt[]=[];
    for(const item of outputs??[]){
      const ref=item.ref.replace(/^\//,"");
      if(!ref.startsWith("deliverables/")||!cacheKind(ref))continue;
      const receipt:Receipt={run,batch,ref};
      try{await save(row.project_id,row.title||"项目 "+row.project_id,item,receipt)}catch(e){receipt.error=err(e)}
      receipts.push(receipt);
    }
    if(receipts.length){
      recent=[...receipts,...recent].slice(0,50);
      await store("run-"+run+"-"+batch.replace(/[^a-zA-Z0-9_-]/g,"_"),receipts);
      schedule();
    }
  }
  function after(name:string,args:unknown,value:unknown){
    if(["saveDesignResource","deleteDesignResource","manageDesignResources"].includes(name))schedule();
    if(name!=="addRunBatch"&&name!=="completeRun")return;
    const input=args as {run_id?:number;id?:number};
    const run=input.run_id??input.id;
    const batch=name==="addRunBatch"?(value as {batch_id:string}).batch_id:"final";
    if(!run||!batch)return;
    // Failure to cache an already committed delivery must not trigger duplicate submissions.
    queue=queue.then(()=>archive(run,batch)).catch(e=>{recent=[{run,batch,ref:"",error:err(e)},...recent].slice(0,50)});
  }
  return {after,start,check,status:()=>({report,recent}),idle:()=>queue};
}
