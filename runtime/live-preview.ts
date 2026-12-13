import { createHash } from "node:crypto";
import { link, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { checkSpan, previewCommand, receiptSchema, type PreviewRevision } from "../shared/live-preview";

type Context={root:string;data:string;identity:(run:number)=>string|null};
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");

// Only local preview receipts, like the debug loop. Never evaluate a supplied file
// or turn previews into a delivery, annotation, or project version.
export async function previewRevision(input:unknown,ctx:Context):Promise<PreviewRevision> {
  const request=previewCommand.parse(input);
  const identity=ctx.identity(request.run_id);
  if(!identity) throw new Error("找不到该执行单");
  const folder=join(ctx.data,"live-preview",String(request.run_id),hash(identity),request.scene);
  const files=await readdir(folder).catch((e:NodeJS.ErrnoException)=>{
    if(e.code==="ENOENT") return [];
    throw e;
  });
  const latest=Math.max(0,...files.filter(s=>/^[1-9]\d*\.json$/.test(s)).map(s=>parseInt(s,10)));
  if(request.action==="read") {
    const revision=request.revision??latest;
    if(!revision) return {revision,latest,receipt:null};
    if(revision>latest) throw new Error("找不到试演版本");
    const receipt=receiptSchema.parse(JSON.parse(await readFile(join(folder,revision+".json"),"utf8")));
    if(hash(receipt.source)!==receipt.hash) throw new Error("试演源码摘要不一致");
    return {revision,latest,receipt};
  }
  const {receipt}=request;
  checkSpan(receipt,receipt.frames,receipt.fps);
  if(latest!==request.expected) throw new Error("试演版本已更新，请重新打开后确认");
  if(latest>=500) throw new Error("该场景已达 500 个试演版本，请另存新场景");
  const source=await readFile(join(ctx.root,"client/src/live/scenes",request.scene+".live.ts"),"utf8");
  if(hash(receipt.source)!==receipt.hash||receipt.source!==source)
    throw new Error("场景源码与当前构建不一致，请重新构建后刷新");
  await mkdir(folder,{recursive:true});
  const temp=join(folder,randomUUID()+".tmp"), revision=latest+1;
  try {
    await writeFile(temp,JSON.stringify(receipt),{flag:"wx"});
    // Publish atomically without overwriting another tab's version.
    await link(temp,join(folder,revision+".json")).catch((e:NodeJS.ErrnoException)=>{
      if(e.code==="EEXIST") throw new Error("试演版本已更新，请重新打开后确认");
      throw e;
    });
  } finally { await rm(temp,{force:true}); }
  return {revision,latest:revision,receipt};
}
