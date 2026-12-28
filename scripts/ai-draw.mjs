import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { controlAuthHeaders } from "./lib/control-auth.mjs";

export function localDirectorUrl(input=process.env.DIRECTOR_URL||"http://127.0.0.1:18735") {
 const url=new URL(input);
 if(url.protocol!=="http:"||!["127.0.0.1","localhost"].includes(url.hostname)||
    url.username||url.password||url.pathname!=="/"||url.search||url.hash)throw Error("只允许 Forma 本机地址");
 return url;
}
export async function directorDrawCall(action,args={},input){
 const response=await fetch(new URL("/actions",localDirectorUrl(input)),{
   method:"POST",headers:await controlAuthHeaders(localDirectorUrl(input),{"content-type":"application/json"}),redirect:"error",
   body:JSON.stringify({action,args}),signal:AbortSignal.timeout(15000),
 });
 const result=await response.json();
 if(!response.ok||!result.ok)throw Error(result.error??response.statusText);
 return result.data;
}
export async function runDrawing(projectId,spec,{base,delay=850,progress=console.log,sketchId=spec?.sketch_id??"ai-"+randomUUID()}={}){
 if(!Number.isSafeInteger(projectId)||projectId<1||!Number.isFinite(delay)||delay<0||delay>15000||
    !spec||!Array.isArray(spec.strokes)||!spec.strokes.length||spec.strokes.length>48||
    !spec.strokes.every(s=>s&&typeof s.label==="string"&&s.label.trim()&&(!s.shapes||Array.isArray(s.shapes))&&(!s.updates||Array.isArray(s.updates))&&((s.shapes?.length??0)+(s.updates?.length??0))<=8))throw Error("项目编号或作画规格无效；应有 1 至 48 个步骤。");
 const read=(a,b)=>directorDrawCall(a,b,base);
 const view=await read("getDesignSpace",{project_id:projectId});
 const sessionId=randomUUID();
 let expected=view.revision;
 const apply=async step=>{
   // Writes are revision-checked; stop on conflict instead of retrying with newer human state.
   const next=await read("applyDesignSpace",{project_id:projectId,expected_revision:expected,actor:"ai",operation:{kind:"sketch_draw",sketch_id:sketchId,session_id:sessionId,step}});
   expected=next.revision;progress({sketchId,revision:expected,phase:step.phase,label:step.label});
 };
 try {
   await apply({title:spec.title,aspect:spec.aspect,fps:spec.fps,frames:spec.frames,background:spec.background,phase:"begin"});
   for(const [i,s] of spec.strokes.entries()){
     if(delay)await pause(delay);
     await apply({...s,phase:"stroke",step_id:s.step_id??"step-"+(i+1)});
   }
   if(delay)await pause(delay);
   await apply({phase:"finish",label:"作画完成"});
 }catch(error){throw Error("草图 "+sketchId+"： "+(error?.message??String(error))); }
 return {sketchId,revision:expected};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
   const [id,file,mm]=process.argv.slice(2);
   if(!file||!id||process.argv.length>5)throw Error("用法：node scripts/ai-draw.mjs 项目ID 作画规格.json [每步等待毫秒]");
   await runDrawing(Number(id),JSON.parse(readFileSync(file,"utf8")),{delay:mm===undefined?850:Number(mm)});
 }catch(error){console.error(error.message);process.exitCode=1;}
}
