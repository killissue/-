import {randomUUID} from "node:crypto";
import {mkdir, readdir, rm, stat, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {referenceChunk, referenceLimit} from "../../shared/reverse-upload";
import {commitReference} from "./reverse-video";

// Sessions are scoped to the server-selected project directory. Neither the
// client filename nor the continuation token is ever used to resolve a path.
type Session={token:string; total:number; offset:number; name:string; path:string; timer?:ReturnType<typeof setTimeout>};
const sessions=new Map<string,Session>();
const writing=new Set<string>();
const expiry=10*60_000;
async function discard(folder:string,s:Session) {
  clearTimeout(s.timer);
  if(sessions.get(folder)===s)sessions.delete(folder);
  await rm(s.path,{force:true});
}
function clock(folder:string,session:Session) {
  const timer=setTimeout(()=>{void discard(folder,session).catch(()=>{});},expiry);
  timer.unref();
  return timer;
}
export async function receiveReference(folder:string,form:FormData) {
  const file=form.get("file"), total=Number(form.get("total")), offset=Number(form.get("offset"));
  if(!(file instanceof File)||!Number.isSafeInteger(total)||total<1||total>referenceLimit||
     !Number.isSafeInteger(offset)||!form.has("offset")||offset<0||offset>=total||
     file.size!==Math.min(referenceChunk,total-offset)||!file.size||!/[.](mp4|webm)$/i.test(file.name))
    throw Error("参考片分块大小、类型或位置无效");
  if(writing.has(folder))throw Error("正在接收上一块，请稍后重试");
  writing.add(folder);
  try {
    let s=sessions.get(folder);
    if(offset===0){
      if(s)await discard(folder,s);
      await mkdir(folder,{recursive:true});
      // Remove orphaned files from a previous server process.
      for(const name of await readdir(folder)){
        if(!/^\.reference-[0-9a-f-]{36}\.part$/.test(name))continue;
        const path=resolve(folder,name);
        if((await stat(path)).mtimeMs < Date.now()-expiry)await rm(path,{force:true});
      }
      const token=randomUUID();
      s={token,total,offset:0,name:file.name,path:resolve(folder,".reference-"+token+".part")};
      sessions.set(folder,s);
    } else if(!s||s.token!==form.get("token")||s.total!==total||s.name!==file.name||s.offset!==offset)
      throw Error("参考片上传位置已失效，请重新选择文件");
    clearTimeout(s.timer);
    try {
      await writeFile(s.path,new Uint8Array(await file.arrayBuffer()),{flag:offset?"a":"wx"});
      s.offset+=file.size;
      if(s.offset<total){
        s.timer=clock(folder,s);
        return {token:s.token,offset:s.offset};
      }
      if((await stat(s.path)).size!==total)throw Error("参考片长度不符");
      const header=Bun.file(s.path).slice(0,8);
      const clip=await commitReference(folder,{size:total,name:s.name,arrayBuffer:()=>header.arrayBuffer()},s.path);
      return {clip};
    } finally {
      if(s.offset===total||s.offset===offset)await discard(folder,s);
    }
  } finally {writing.delete(folder);}
}
