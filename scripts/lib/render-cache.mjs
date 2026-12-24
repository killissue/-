// Local, opt-in, exact-input preview artifacts. No cache is a delivery receipt.
// Two independent fresh renders must agree before a later job can skip painting.
import {createHash,randomUUID} from "node:crypto";
import {constants,createReadStream} from "node:fs";
import {mkdir,readFile,writeFile,rename,rm,readdir,lstat,stat,copyFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {hostname,release,platform,arch,cpus} from "node:os";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {z} from "zod";
import {mediaTool,verifyVideoOutput,runFfmpeg} from "./video-output.mjs";
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const sha=value=>createHash("sha256").update(value).digest("hex");
const maxBytes=16*1024*1024, maxEntries=16;
const validName=/^[a-zA-Z0-9_-]+\.(mp4|jpg|png)$/;
const manifest=z.strictObject({key:hash,pixels:hash,confirmed:z.boolean(),rejected:z.boolean(),files:z.array(
  z.strictObject({name:z.string().regex(validName),size:z.number().int().positive().max(maxBytes),sha256:hash})).max(8),
  report:z.record(z.string(),z.unknown())});
async function fileHash(path){
  const digest=createHash("sha256");
  for await(const bytes of createReadStream(path))digest.update(bytes);
  return digest.digest("hex");
}
async function runtime(root,browser){
  // Bundle identities alone miss native dependencies. Unknown font/host state
  // is only eligible for shadow verification, never for bypassing the renderer.
  const files=[browser,mediaTool("ffmpeg",root),mediaTool("ffprobe",root),process.execPath,
    fileURLToPath(import.meta.url),resolve(root,"scripts/lib/video-output.mjs")];
  const tools=await Promise.all(files.map(async path=>[path,await fileHash(path)]));
  let fontState=null;
  if(platform()==="linux"){
    try{
      const {stdout}=await promisify(execFile)("fc-list",["--format=%{file}\\n"],{encoding:"utf8",maxBuffer:4*1024*1024,timeout:5000});
      const paths=[...new Set(stdout.split("\n").filter(Boolean))].sort();
      if(paths.length)fontState=await Promise.all(paths.map(async path=>{
        const s=await stat(path,{bigint:true});return [path,String(s.size),String(s.mtimeNs),String(s.ctimeNs)];
      }));
    }catch{/* unknown system fonts => shadow only */}
  }
  return {tools,host:hostname(),platform:platform(),arch:arch(),release:release(),cpu:cpus()[0]?.model,
    locale:Intl.DateTimeFormat().resolvedOptions().locale,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    fontState,fonts:[process.env.FONTCONFIG_FILE??null,process.env.FONTCONFIG_PATH??null],node:process.version};
}
export async function renderCache({root,renderer,inputs,browser,allowReuse}){
  const mode=process.env.DIRECTOR_RENDER_CACHE;
  if(!["shadow","reuse"].includes(mode))return null;
  const env=await runtime(root,browser).catch(()=>null);
  if(!env)return null;
  const directory=resolve(root,process.env.DIRECTOR_DATA_DIR||"data","render-cache");
  try{await mkdir(directory,{recursive:true});}catch{return null;}
  const key=sha(JSON.stringify({version:1,renderer,inputs,env}));
  const path=join(directory,key);
  async function disabled(){
    try{return (await lstat(join(path,"rejected"))).isFile();}catch{return false;}
  }
  async function load(){
    try{
      if(!(await lstat(path)).isDirectory())return null;
      const m=manifest.parse(JSON.parse(await readFile(join(path,"manifest.json"),"utf8")));
      if(m.key!==key||m.files.reduce((sum,f)=>sum+f.size,0)>maxBytes||new Set(m.files.map(f=>f.name)).size!==m.files.length)return null;
      if(m.rejected||await disabled())return {...m,rejected:true,confirmed:false};
      for(const f of m.files){
        const p=join(path,f.name),s=await lstat(p);
        if(!s.isFile()||s.size!==f.size||await fileHash(p)!==f.sha256)return null;
      }
      return m;
    }catch{return null;}
  }
  const old=await load();
  const status=old?.rejected?"disabled":old?"shadow-hit":"miss";
  // Reuse only a known, deterministic, network-isolated renderer. A second
  // fresh render proven equal (pre-encode pixels + decoded movie) is required.
  async function restore(folder,names,expected){
    if(mode!=="reuse"||!allowReuse||!env.fontState||!old?.confirmed||old.rejected||
      JSON.stringify(old.files.map(f=>f.name))!==JSON.stringify(names))return null;
    const copied=[];
    try{
      for(const f of old.files){
        const p=join(folder,f.name);
        await copyFile(join(path,f.name),p,constants.COPYFILE_EXCL);copied.push(p);
        if(await fileHash(p)!==f.sha256)throw Error("缓存原件变化");
      }
      const media=await verifyVideoOutput(join(folder,names[0]),expected);
      if(await disabled())throw Error("缓存已停用");
      return {report:old.report,media};
    }catch{
      for(const p of copied)await rm(p,{force:true});
      return null;
    }
  }
  async function save(folder,names,pixels,report){
    if(old?.rejected||await disabled())return "disabled";
    try{
      if(!hash.safeParse(pixels).success||names.some(n=>!validName.test(n)))return "uncacheable";
      const files=await Promise.all(names.map(async name=>{
        const p=join(folder,name),s=await lstat(p);
        if(!s.isFile())throw Error("not a file");
        return {name,size:s.size,sha256:await fileHash(p)};
      }));
      if(files.reduce((sum,f)=>sum+f.size,0)>maxBytes)return "uncacheable";
      let rejected=false,confirmed=false;
      if(old){
        // File bytes may contain container metadata; compare decoded frames,
        // but also compare the input PNG signature to catch pre-encode drift.
        const decode=async p=>(await runFfmpeg(["-v","error","-xerror","-i",p,"-map","0:v:0","-an","-f","hash","-hash","sha256","-"])).stdout.trim();
        rejected=old.pixels!==pixels||await decode(join(path,names[0]))!==await decode(join(folder,names[0]));
        confirmed=!rejected;
      }
      const next=manifest.parse({key,pixels,confirmed,rejected,files,report});
      // Publish a new entry atomically; an existing valid entry is immutable
      // except for its confirmation or rejection receipt. Do not overwrite video.
      if(old){
        if(rejected)await writeFile(join(path,"rejected"),"pixel mismatch",{flag:"wx"}).catch(e=>{if(e.code!=="EEXIST")throw e;});
        const banned=rejected||await disabled();
        const nextManifest={...old,confirmed:confirmed&&!banned,rejected:banned};
        const temp=join(path,"manifest-"+randomUUID()+".tmp");
        await writeFile(temp,JSON.stringify(nextManifest),{flag:"wx"});
        await rename(temp,join(path,"manifest.json"));
      }else{
        // Corrupt entries are not trusted or overwritten; the fresh result is usable.
        try{await lstat(path);return "invalid-existing";}catch(e){if(e.code!=="ENOENT")throw e;}
        const temp=join(directory,"tmp-"+randomUUID());
        await mkdir(temp);
        try{
          for(const f of files)await copyFile(join(folder,f.name),join(temp,f.name),constants.COPYFILE_EXCL);
          await writeFile(join(temp,"manifest.json"),JSON.stringify(next),{flag:"wx"});
          await rename(temp,path);
        }finally{await rm(temp,{recursive:true,force:true});}
      }
      // Bounded and strictly local. Never traverse symlinks or touch other data.
      const entries=(await Promise.all((await readdir(directory)).filter(n=>hash.safeParse(n).success).map(async n=>{
        const p=join(directory,n),s=await lstat(p);return s.isDirectory()?{p,time:s.mtimeMs}:null;
      }))).filter(Boolean).sort((a,b)=>b.time-a.time);
      for(const e of entries.filter(e=>e.p!==path).slice(maxEntries-1))await rm(e.p,{recursive:true,force:true});
      return rejected?"mismatch-disabled":confirmed?"shadow-confirmed":status;
    }catch(e){console.warn("预览缓存旁路："+String(e.message).slice(0,160));return "cache-error";}
  }
  return {key,status,restore,save};
}
