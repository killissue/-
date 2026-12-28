// Portable data and sampler for the exact immutable Forma sketch revision.
// Reuses the same GSAP-backed sampler and paper exchange as the app/render path.
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {sketchRenderFrames} from "../../shared/sketch-duration.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
const sha=value=>createHash("sha256").update(value).digest("hex");
const json=value=>JSON.stringify(value);
const id=value=>typeof value==="string"&&/^[a-z0-9_-]{1,80}$/i.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;

export function checkSketchSource(input,{projectId,sketchId,revision}={}) {
  if(!input||!id(input.sketch_id)||!positive(input.design_revision)||!input.sketch||
    (sketchId!==undefined&&input.sketch_id!==sketchId)||(revision!==undefined&&input.design_revision!==revision)||
    (projectId!==undefined&&!positive(projectId))||!positive(input.sketch.fps)||
    !positive(input.sketch.frames)||!Array.isArray(input.sketch.keyframes)) {
    throw Error("草图来源或冻结修订不匹配，请重新指定项目、草图和版本。");
  }
  return input.sketch;
}

function engineConfig(profile,bytes) {
  if(profile.engine!=="gsap"||typeof profile.asset!=="string"||sha(bytes)!==profile.asset_sha256)
    throw Error("基础动效引擎已变化，不能导出无法核对的参数模块。");
  return {name:profile.engine,version:profile.version,asset_sha256:profile.asset_sha256};
}

/** Build the source package without IO to a destination or the service. */
export async function buildSketchSource(input,projectId) {
  const doc=checkSketchSource(input,{projectId});
  const profile=JSON.parse(await readFile(resolve(root,"shared/basic-element-motion-default.json"),"utf8"));
  const engine=engineConfig(profile,await readFile(resolve(root,profile.asset)));
  const renderFrames=sketchRenderFrames(doc);
  const metadata={format:"forma-sketch-sampler/v1",project_id:projectId,sketch_id:input.sketch_id,
    design_revision:input.design_revision,document_sha256:sha(json(doc)),fps:doc.fps,aspect:doc.aspect,
    editable_frames:doc.frames,rendered_frames:renderFrames,motion_engine:engine};
  const require=createRequire(import.meta.url);
  const {build}=createRequire(require.resolve("vite/package.json"))("esbuild");
  // Embedded as a JSON string, never executable text; user notes/text are data.
  const contents=`
import {sketchFrameAt} from "./client/src/gsap-sketch.ts";
import {serializeSketchPaper} from "./shared/sketch-paper.ts";
import {basicElementMotionVersion} from "./shared/basic-element-motion.mjs";
const source=JSON.parse(${json(json(doc))});
const exact=JSON.parse(${json(json(metadata))});
if (basicElementMotionVersion!==exact.motion_engine.version) throw Error("Forma sampler engine version mismatch");
export const metadata=Object.freeze({...exact,motion_engine:Object.freeze(exact.motion_engine)});
export function getDocument(){return structuredClone(source)}
export function editablePaper(){return serializeSketchPaper(source)}
export function sampleFrame(frame){
 if(!Number.isSafeInteger(frame)||frame<0||frame>=exact.rendered_frames) throw RangeError("Frame is outside the frozen rendered timeline");
 return structuredClone(sketchFrameAt(source,frame));
}
export function sampleSeconds(seconds){
 if(!Number.isFinite(seconds)||seconds<0) throw RangeError("Invalid seconds");
 return sampleFrame(Math.round(seconds*exact.fps));
}
`;
  const result=await build({stdin:{contents,resolveDir:root,sourcefile:"forma-sketch-sampler.js",loader:"js"},
    write:false,bundle:true,format:"esm",platform:"neutral",target:"es2022",minify:true,legalComments:"inline",logLevel:"silent",
    define:{"process.env.NODE_ENV":'"production"'}});
  if(result.outputFiles.length!==1)throw Error("参数模块没有产生唯一的 ESM 文件");
  return {metadata,module:Buffer.from(result.outputFiles[0].contents)};
}

// Directory must be fresh/managed by caller. Never overwrite source or preview.
export async function writeSketchSource(input,output,projectId){
  const source=await buildSketchSource(input,projectId);
  const modulePath=join(output,"sketch-sampler.mjs");
  await writeFile(modulePath,source.module,{flag:"wx"});
  // Import the generated module so its runtime and schema are verified before
  // writing the paper. The editable JSON is exactly Forma's native exchange.
  const sampled=await import(pathToFileURL(modulePath).href+"?"+sha(source.module));
  if(sha(json(sampled.getDocument()))!==source.metadata.document_sha256)throw Error("参数模块源码指纹不一致");
  const paper=sampled.editablePaper()+"\n";
  await writeFile(join(output,"sketch-paper.json"),paper,{flag:"wx"});
  const files=[{file:"sketch-paper.json",sha256:sha(paper),bytes:Buffer.byteLength(paper)},
    {file:"sketch-sampler.mjs",sha256:sha(source.module),bytes:source.module.length}];
  return {...source.metadata,files};
}

export function localSketchBase(value){
  const url=new URL(value);
  if(url.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(url.hostname)||
    url.username||url.password||url.search||url.hash||url.pathname!=="/")throw Error("草图导出只支持本机 Forma 地址。");
  return url;
}
async function request(base,path,input){
  const response=await fetch(new URL(path,base),{redirect:"error",method:"POST",headers:await (await import("./control-auth.mjs")).controlAuthHeaders(base,{"Content-Type":"application/json"}),
    body:json(input),signal:AbortSignal.timeout(25_000)});
  const result=await response.json();
  if(!response.ok||result?.ok!==true)throw Error(result?.error??"草图来源无法读取");
  return result.data;
}
export async function readFrozenSketch(base,projectId,sketchId,revision){
  if(!positive(projectId)||!id(sketchId)||!positive(revision))throw Error("请指定有效项目、草图 ID 和修订号。");
  const input=await request(localSketchBase(base),"/actions",{action:"getDesignPaperRevision",args:{
    project_id:projectId,sketch_id:sketchId,design_revision:revision}});
  checkSketchSource(input,{projectId,sketchId,revision});
  return input;
}
// Match the server's immutable preview fingerprint, including the exact
// figure SVG bytes if the picture refers to this locally bundled library.
async function previewVersion(input){
  const doc=input.sketch;
  const poses=new Set(doc.keyframes.flatMap(f=>f.shapes.flatMap(s=>s.kind==="figure"?[s.pose??"front"]:[])));
  const sources=await Promise.all([...poses].map(async pose=>{
    if(!["front","standing","walking"].includes(pose))throw Error("草图人物姿势无法核对。");
    const bytes=await readFile(resolve(root,"library/guides/design-assets/public-sign-figure",pose+".svg"));
    return [pose,"data:image/svg+xml;base64,"+bytes.toString("base64")];
  }));
  return `草图 r${input.design_revision} · ${sha(json([doc,sources.sort()])).slice(0,12)}`;
}
export async function writeSketchStill(base,input,output,projectId,frame,manifest){
  if(!Number.isSafeInteger(frame)||frame<0||frame>=manifest.rendered_frames)throw Error("请求的定格帧超出冻结草图可导出范围。");
  const data=await request(localSketchBase(base),"/api/frame-preview",{source:{kind:"sketch",project_id:projectId,
    sketch_id:input.sketch_id,revision:input.design_revision},at:{frame},radius:0});
  const still=data?.stills?.[0];
  const match=/^data:image\/svg\+xml;base64,([a-z0-9+/]+={0,2})$/i.exec(still?.image??"");
  if(!match||data?.source!=="sketch"||data.stills.length!==1||data.fps!==manifest.fps||
    data.center!==frame||still.frame!==frame||!Number.isFinite(still.seconds)||Math.abs(still.seconds-frame/manifest.fps)>1e-9||
    data.version!==await previewVersion(input)){
    throw Error("预览没有返回所请求的冻结草图帧。");
  }
  const svg=Buffer.from(match[1],"base64");
  const file="frame-"+frame+".svg";
  await writeFile(join(output,file),svg,{flag:"wx"});
  return {frame,seconds:still.seconds,version:data.version,files:[{file,bytes:svg.length,sha256:sha(svg)}]};
}
export async function writeSketchManifest(output,manifest){
  await writeFile(join(output,"sketch-source.json"),json(manifest)+"\n",{flag:"wx"});
}
