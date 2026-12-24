// Real headless browser and encoder, distinct process for every render.
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
const dir=testDir("persistent-render-cache");
const data=resolve(dir,"data");await mkdir(data);
const spec=resolve(dir,"spec.json"),motion=resolve(dir,"motion.json");
await writeFile(spec,JSON.stringify({scene:"shelter",start:0,end:60,base:{impact:1},trials:[{impact:1.5}],verify:true}));
await writeFile(motion,JSON.stringify({scene:"resonance",fps:24,beats:8,samples:1,scale:.35,range:[0,24]}));
async function run(script,file,name,mode){
  const path=resolve(dir,name),t=performance.now();
  await promisify(execFile)(process.execPath,[script,file,path],{env:{...process.env,DIRECTOR_DATA_DIR:data,DIRECTOR_RENDER_CACHE:mode},timeout:180000,maxBuffer:4*1024*1024});
  const report=JSON.parse(await readFile(resolve(path,"report.json"),"utf8"));
  return {path,wall_ms:Math.round(performance.now()-t),item:report.reports?.[0]??report};
}
async function decoded(path){return (await runFfmpeg(["-v","error","-xerror","-i",path,"-map","0:v:0","-an","-f","hash","-hash","sha256","-"])).stdout.trim();}
for(const [script,file,video,kind] of [["scripts/live-preview.mjs",spec,"trial-1.mp4","canvas"],["scripts/render-motion.mjs",motion,"scene.mp4","motion"]]){
  const cold=await run(script,file,kind+"-cold","shadow");
  const shadow=await run(script,file,kind+"-shadow","shadow");
  const reuse=await run(script,file,kind+"-warm","reuse");
  assert.equal(cold.item.cache,"miss");
  assert.equal(shadow.item.cache,"shadow-confirmed");
  assert.equal(reuse.item.cache,"reused-verified");
  assert.equal(reuse.item.cache_key,shadow.item.cache_key);
  assert.equal(reuse.item.media.frames,cold.item.media.frames);
  assert.deepEqual(reuse.item.drawn_frames,kind==="canvas"?[0,0]:0);
  assert.equal(await decoded(resolve(cold.path,video)),await decoded(resolve(reuse.path,video)));
  // Corruption cannot be reused. The new output is rendered and validated from scratch.
  await writeFile(resolve(data,"render-cache",reuse.item.cache_key,video),Buffer.from("corrupt"));
  const damaged=await run(script,file,kind+"-damaged","reuse");
  assert.notEqual(damaged.item.cache,"reused-verified");
  assert.equal(await decoded(resolve(cold.path,video)),await decoded(resolve(damaged.path,video)));
  console.log(JSON.stringify({renderer:kind,cold_ms:cold.wall_ms,shadow_ms:shadow.wall_ms,warm_ms:reuse.wall_ms,
    cold_frames:cold.item.drawn_frames,warm_frames:reuse.item.drawn_frames,corruption:damaged.item.cache,decoded_frames:reuse.item.media.frames}));
}
// A controlled mismatch in the signature disables a key even when the encoded
// file is otherwise valid; source and renderer identity cannot collide.
const {renderCache}=await import("../scripts/lib/render-cache.mjs");
const {renderBrowser}=await import("../scripts/lib/media-tools.mjs");
const {createHash}=await import("node:crypto");
process.env.DIRECTOR_DATA_DIR=data;process.env.DIRECTOR_RENDER_CACHE="shadow";
const options={root:resolve("."),renderer:"fault-fixture",inputs:{code:"a",frames:60},browser:renderBrowser(),allowReuse:true};
const fileNames=["trial-1.mp4"];
const sig=x=>createHash("sha256").update(x).digest("hex");
const initial=await renderCache(options);
assert.equal(await initial.save(resolve(dir,"canvas-cold"),fileNames,sig("original"),{}),"miss");
const changed=await renderCache({...options,inputs:{...options.inputs,code:"b"}});
assert.notEqual(initial.key,changed.key);assert.equal(changed.status,"miss");
const other=await renderCache({...options,renderer:"other-renderer"});
assert.notEqual(other.key,initial.key);
const repeated=await renderCache(options);
assert.equal(await repeated.save(resolve(dir,"canvas-cold"),fileNames,sig("changed"),{}),"mismatch-disabled");
process.env.DIRECTOR_RENDER_CACHE="reuse";
const banned=await renderCache(options),empty=resolve(dir,"banned");await mkdir(empty);
assert.equal(banned.status,"disabled");
assert.equal(await banned.restore(empty,fileNames,{fps:30,frames:60,width:432,height:384}),null);
console.log("PASS changed input and renderer keys are distinct; pixel mismatch permanently disables reuse");
