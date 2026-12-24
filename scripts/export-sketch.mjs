import {mkdir,readFile,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {localSketchBase,readFrozenSketch,writeSketchSource,writeSketchStill,writeSketchManifest} from "./lib/sketch-export.mjs";
import {previewCreativeArtifact} from "./lib/creative-preview.mjs";
import {createHash} from "node:crypto";

const [project,id,revision,output,...options]=process.argv.slice(2);
const usage="用法：node scripts/export-sketch.mjs PROJECT_ID SKETCH_ID DESIGN_REVISION NEW_DIRECTORY [--frame 帧号 [--png]]";
try{
  if(!/^\d+$/.test(project??"")||!/^\d+$/.test(revision??"")||!id||!output)throw Error(usage);
  const projectId=Number(project),designRevision=Number(revision);
  const frame=options[0]==="--frame"&&/^\d+$/.test(options[1]??"")?Number(options[1]):undefined;
  const png=options.length===3&&options[2]==="--png";
  if(options.length!==0&&(frame===undefined||(options.length!==2&&!png)))throw Error(usage);
  const base=localSketchBase(process.env.DIRECTOR_URL??"http://127.0.0.1:18735");
  const source=await readFrozenSketch(base.href,projectId,id,designRevision);
  const folder=resolve(output);
  // Refuse pre-existing directories (including symlinks); clean up only the
  // private directory made by this invocation when the requested package fails.
  await mkdir(folder);
  try{
    const manifest=await writeSketchSource(source,folder,projectId);
    if(frame!==undefined){
      const still=await writeSketchStill(base.href,source,folder,projectId,frame,manifest);
      manifest.still={frame:still.frame,seconds:still.seconds,version:still.version};
      manifest.files.push(...still.files);
      if(png){
        const result=await previewCreativeArtifact({base:base.href,target:"canvas",projectId,
          locator:{sketch_id:id,sketch_revision:designRevision},frame},folder);
        if(!result.ready)throw Error(result.issues?.[0]?.message??"无法生成 PNG 定格帧。");
        if(result.version!==still.version||result.frame!==frame)throw Error("PNG 与 SVG 的冻结取帧版本不一致。");
        const bytes=await readFile(resolve(folder,result.preview));
        manifest.files.push({file:result.preview,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});
      }
    }
    await writeSketchManifest(folder,manifest);
    console.log(JSON.stringify({ok:true,output:folder,revision:designRevision,files:["sketch-source.json",...manifest.files.map(x=>x.file)]}));
  }catch(error){await rm(folder,{recursive:true,force:true});throw error}
}catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1}
