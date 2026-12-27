import { lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../../",import.meta.url));
const limit=1_000_000;
function inside(parent,child){
  const path=relative(parent,child);
  return !!path&&!isAbsolute(path)&&!/^\.\.(?:[/\\]|$)/.test(path);
}
async function editInput(file) {
  const repo=await realpath(root);
  const path=await realpath(resolve(file)).catch(()=>{throw new Error("--apply 无法找到编辑文件，请检查项目内的 JSON 文件路径。");});
  if(!inside(repo,path))throw new Error("编辑 JSON 必须是本项目内的显式文件。");
  const info=await stat(path);
  if(!info.isFile()||info.size>limit)throw new Error("编辑 JSON 必须是 1 MB 以内的普通文件。");
  let value;
  try { value=JSON.parse((await readFile(path,"utf8")).replace(/^\uFEFF/,"")); }
  catch { throw new Error("--apply 无法读取编辑文件，请检查读取权限和 JSON 格式。"); }
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("编辑 JSON 必须包含一个类型明确的对象。");
  return value;
}
function validateBase(base) {
  const url=new URL(base);
  if(url.protocol!=="http:"||!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.username||url.password)
    throw new Error("创作操作仅连接本机 Forma。");
  return url.origin;
}
async function temporaryPreviewDir() {
  const work=join(await realpath(root),"work");
  await mkdir(work,{recursive:true,mode:0o700});
  const info=await lstat(work);
  if(!info.isDirectory()||info.isSymbolicLink()||await realpath(work)!==work)throw new Error("预览目录必须是本工程内的普通 work 目录。");
  return mkdtemp(join(work,"ai-preview-"));
}
const blockedPreview=(message,code="preview_failed")=>({ready:false,issues:[{code,message}]});
export async function operateCreative(options,base,action) {
  const endpoint=validateBase(base);
  const {projectId,target,apply,preview,inspect,frame,time,pass}=options;
  const selection={...(options.sceneId!==undefined?{scene_id:options.sceneId}:{}),...(options.sketchId?{sketch_id:options.sketchId}:{})};
  // Canvas preview already knows the exact frame. Reuse the numeric
  // inspection contract with the same locator instead of hauling the full
  // design state into the caller before rendering.
  const wantsInspection=target==="canvas"&&(inspect||preview);
  const inspection=wantsInspection?{...(frame!==undefined?{frame}:time!==undefined?{time}:{frame:0})}:undefined;
  const request={project_id:projectId,target,...selection,...(inspection?{inspection}:{})};
  const read=()=>action("operateCreativeDraft",{...request,intent:"read"});
  let result;
  if(target==="review"){
    // Review has its own original-batch/frame contract. The preview service checks the exact output again.
    const runs=await action("listRuns",{run_id:options.review.run_id});
    const run=runs?.runs?.find(item=>item.id===options.review.run_id&&item.project_id===projectId);
    if(!run)throw new Error("指定执行单不属于此项目。");
    result={project_id:projectId,target,locator:{...options.review},applied:false};
  } else if(apply) {
    const edit=await editInput(apply);
    result=await action("operateCreativeDraft",{...request,intent:"apply",edit});
  } else {
    try{result=await read();}
    catch(error){
      // Preserve the existing blocked-preview selection UX for ambiguous or
      // empty unqualified canvas previews. Explicit numeric inspection still
      // requires a unique sketch and fails with a useful error.
      if(!(target==="canvas"&&preview&&!inspect&&!options.sketchId&&/帧检查需要唯一画布/.test(String(error))))throw error;
      result=await action("operateCreativeDraft",{project_id:projectId,target,intent:"read"});
    }
  }
  if(!result||result.project_id!==projectId||result.target!==target||typeof result.applied!=="boolean"||(!apply&&result.applied)||!result.locator)
    throw new Error("创作回执与本次项目或操作不一致。");
  if(!preview)return result;
  let directory;
  try{
    if(target==="canvas"&&!result.locator.sketch_id)return {...result,preview:blockedPreview("没有唯一可打开的设计稿，指定 --sketch 后单独预览。","choose_sketch")};
    directory=await temporaryPreviewDir();
    const {previewCreativeArtifact}=await import("./creative-preview.mjs");
    const evidence=await previewCreativeArtifact({base:endpoint,projectId,target,locator:result.locator,frame,time,pass},directory);
    if(!evidence?.ready){await rm(directory,{recursive:true,force:true});return {...result,preview:evidence??blockedPreview("未得到有效预览。")};}
    if(result.inspection&&evidence.frame!==result.inspection.frame)
      throw new Error("数字量尺与画面取样不是同一帧。");
    const previewName=target==="canvas"&&evidence.format==="svg"?/^[-a-z0-9]+\.svg$/i:/^[-a-z0-9]+\.png$/i;
    if(typeof evidence.preview!=="string"||!previewName.test(evidence.preview)||
       !(await stat(join(directory,evidence.preview))).isFile())throw new Error("预览没有产生已验证的图片文件。");
    if(target!=="review"){
      const loc={...selection,...(result.locator.scene_id&&!result.locator.storyboard_hash?{scene_id:result.locator.scene_id}:{}),
        ...(result.locator.sketch_id?{sketch_id:result.locator.sketch_id}:{})};
      const current=await action("operateCreativeDraft",{project_id:projectId,target,intent:"read",...loc,...(inspection?{inspection}:{})});
      const fields=["version_id","version_no","scene_id","scene_revision","storyboard_hash","sketch_id","sketch_revision","stage_revision"];
      if(current.revision!==result.revision||fields.some(key=>result.locator[key]!==undefined&&current.locator?.[key]!==result.locator[key]))
        throw new Error("预览过程中源码版本已有变化，未把另一版本的画面当作本次结果。请对最新版本只执行预览。");
    }
    const path=`work/${basename(directory)}`;
    const receipt={format:"forma-creative-preview/v1",target,project_id:projectId,revision:result.revision,locator:result.locator,
      ...(result.inspection?{inspection:result.inspection}:{}),
      preview:{...evidence,review_state:"awaiting_user",preview:`${path}/${evidence.preview}`}};
    await writeFile(join(directory,"receipt.json"),JSON.stringify(receipt,null,2)+"\n",{flag:"wx",mode:0o600});
    return {...result,preview:{...receipt.preview,receipt:`${path}/receipt.json`}};
  }catch(error){
    if(directory)await rm(directory,{recursive:true,force:true}).catch(()=>{});
    return {...result,preview:blockedPreview(error instanceof Error?error.message:String(error))};
  }
}
