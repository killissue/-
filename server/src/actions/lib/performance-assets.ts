import { mkdir, stat, copyFile, realpath, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve, extname, relative, isAbsolute, sep } from "node:path";
import type { Ctx } from "../../../../runtime/actions";
import { performancePlanSchema, type PerformancePlanInput, type PerformancePlan } from "../../../../shared/performance-assets";
import { localRenderFile, renderFileHash } from "./render-relations";

export async function pinPerformanceAssets(ctx:Ctx,plan:PerformancePlanInput,revision:number){
  const base=await realpath(ctx.paths.deliverables);
  const dir=resolve(base,"performance-assets");
  await mkdir(dir,{recursive:true});
  const actual=await realpath(dir),rel=relative(base,actual);
  if(rel!== "performance-assets" || isAbsolute(rel)||rel.startsWith(".."+sep))throw Error("资产快照目录无效");
  const assets=[];
  for(const asset of plan.assets){
    const file=await localRenderFile(ctx,asset.source_ref);
    const bytes=(await stat(file)).size;
    if(!bytes||bytes>64*1024*1024)throw Error("资产文件须为1字节至64 MiB："+asset.id);
    const sha256=await renderFileHash(file),name=sha256+extname(file).toLowerCase();
    const snapshot_ref="deliverables/performance-assets/"+name;
    const target=resolve(dir,name);
    // Exclusive copy: existing snapshots are never replaced. Verify the
    // actual copied bytes, including a source mutation during registration.
    let created=false;
    try { await copyFile(file,target,constants.COPYFILE_EXCL);created=true; }
    catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
    try{
      const pinned=await localRenderFile(ctx,snapshot_ref);
      if((await stat(pinned)).size!==bytes||await renderFileHash(pinned)!==sha256)throw Error("资产快照内容变化："+asset.id);
    }catch(e){if(created)await unlink(target).catch(()=>{});throw e;}
    assets.push({...asset,snapshot_ref,sha256,bytes});
  }
  return performancePlanSchema.parse({...plan,revision,assets});
}
export async function verifyPerformanceAssets(ctx:Ctx,plan:PerformancePlan){
  for(const a of plan.assets){
    const file=await localRenderFile(ctx,a.snapshot_ref);
    if((await stat(file)).size!==a.bytes||await renderFileHash(file)!==a.sha256)throw Error("表演资产快照损坏："+a.id);
  }
}
