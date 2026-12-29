// Same immutable pin convention as the model route. New asset refs must be
// registered sound resources in the current project scope. The export rereads
// and checks the bytes, so later file edits cannot silently change a saved shot.
import {createHash} from "node:crypto";
import {lstatSync,readFileSync,realpathSync} from "node:fs";
import {relative,resolve,sep,isAbsolute} from "node:path";
import type {Ctx} from "../../../../runtime/actions";
import type {EnvironmentSound} from "../../../../shared/render-direction";
import type {StoryStage} from "../../../../shared/story-stage";
import {designResourceRecords} from "../design-library";
import {BusinessError} from "./audit";
import {isLocalSoundFile} from "../../../../shared/design-resources.mjs";

const sig=(a:EnvironmentSound["asset"])=>[a.ref,a.sha256,a.bytes].join(":");
export function verifiedStorySoundPath(library:string,a:EnvironmentSound["asset"]){
 try{
  if(!isLocalSoundFile(a.ref))throw Error("bad ref");
  const base=realpathSync(resolve(library,"guides")),path=resolve(base,a.ref.slice("/guides/".length));
  const real=realpathSync(path),r=relative(base,real),st=lstatSync(real);
  const norm=(v:string)=>process.platform==="win32"?v.toLowerCase():v;
  if(norm(real)!==norm(path)||!r||r===".."||r.startsWith(".."+sep)||isAbsolute(r)||!st.isFile()||st.size!==a.bytes)throw Error("bad file");
  if(createHash("sha256").update(readFileSync(real)).digest("hex")!==a.sha256)throw Error("bad hash");
  return real;
 }catch{throw new BusinessError("环境声原件缺失、改变或无效："+a.ref)}
}
export function publicStorySoundError(error:unknown){
 const message=error instanceof Error?error.message:String(error);
 return message.replace(/(?:file:\/\/)?(?:[A-Za-z]:[\\/]|\/(?:agent|home|Users|tmp|var|opt|usr)\/)[^\s'"]+/g,"[本机路径]").slice(0,300);
}
export function verifyStorySoundBindings(ctx:Ctx,projectId:number,before:StoryStage,next:StoryStage){
 const old=new Set((before.environment_audio??[]).map(l=>sig(l.asset)));
 const changed=(next.environment_audio??[]).filter(l=>!old.has(sig(l.asset)));
 if(!changed.length)return;
 const catalogue=designResourceRecords(ctx.paths.library,{projectId},ctx.paths.data);
 for(const l of changed){
  if(!catalogue.some(row=>row.kind==="sound"&&Array.isArray(row.files)&&row.files.some(f=>f?.ref===l.asset.ref)))
   throw new BusinessError("环境声未登记或不在当前项目资料范围："+l.asset.ref);
  verifiedStorySoundPath(ctx.paths.library,l.asset);
 }
}
