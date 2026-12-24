import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {directorCall} from "../scripts/lib/director-api.mjs";
import {mediaTool,renderBrowser} from "../scripts/lib/media-tools.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";

assert.ok(!existsSync("integrations/67js"),"Run this test without the retired 67js installation");
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const exec=promisify(execFile),dir=testDir("standalone-media");
const deliverables=resolve(dir,"deliverables");
await mkdir(deliverables);
const port=process.env.DIRECTOR_MEDIA_TEST_PORT??"18885",base="http://127.0.0.1:"+port;
const tools={ffmpeg:mediaTool("ffmpeg"),ffprobe:mediaTool("ffprobe"),browser:renderBrowser()};
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(dir,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(done=>service.once("close",done));
let logs="";
service.on("error",error=>{logs+=error.message;});
for(const out of [service.stdout,service.stderr])out.on("data",chunk=>logs=(logs+chunk).slice(-7000));
const call=(name,args)=>directorCall(name,args,base);
try {
  for(let i=0;;i++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(800)}).then(res=>res.json()).catch(()=>null);
    if(health?.pid===service.pid&&service.pid)break;
    if(i>=70||!service.pid||service.exitCode!==null)throw Error("独立测试服务启动失败\n"+logs);
    await delay(150);
  }
  const {id:project_id}=await call("createProject",{name:"独立媒体验收",goal:"画布出片和动作分析不依赖旧渲染器",script:""});
  const sketch_id="standalone-media";
  const shape={id:"box",kind:"rect",name:"运动蓝块",x:8,y:30,w:14,h:23,rotation:0,fill:"#9bd6ff",stroke:"#000000",border:false,
    shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
  const key=(id,frame,x)=>({id,frame,background:"#263B52",lockBackground:false,note:"",shapes:[{...shape,x}]});
  const sketch={title:"蓝块走位",anchor:null,aspect:"wide",fps:24,frames:24,keyframes:[key("before",0,8),key("move",16,68),key("stop",23,68)]};
  const view=await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id,sketch}});
  const queued=await call("queueSketchRender",{project_id,sketch_id,design_revision:view.revision});
  const {stdout}=await exec(process.execPath,["scripts/render-sketch.mjs",String(queued.run_id),queued.key],
    {env:{...process.env,DIRECTOR_URL:base,DIRECTOR_DELIVERABLES_DIR:deliverables,DIRECTOR_DEBUG_BROWSER:tools.browser},timeout:180_000,maxBuffer:4_000_000});
  const rendered=JSON.parse(stdout.trim().split("\n").at(-1));
  assert.equal(rendered.probe.r_frame_rate,"24/1");
  assert.equal(Number(rendered.probe.nb_read_frames),24);
  assert.equal(Number(rendered.probe.duration),1);
  const file=resolve(deliverables,rendered.ref.replace(/^deliverables\//,""));
  assert.ok(existsSync(file),"MP4 was written into the isolated project");
  assert.equal(rendered.engine.name,"SVG (Forma)","unstyled sketch still exports through SVG by default");
  const receipt=JSON.parse(await readFile(resolve(dirname(file),"render.json"),"utf8"));
  assert.deepEqual(receipt.engine,rendered.engine);
  assert.equal(receipt.rendered_frames,24);
  const source=JSON.parse(await readFile(resolve(dirname(file),"sketch-source.json"),"utf8"));
  assert.equal(source.design_revision,view.revision);
  assert.equal(source.document_sha256,receipt.sketch_source.document_sha256);
  const frozenSampler=await import(pathToFileURL(resolve(dirname(file),"sketch-sampler.mjs")).href);
  assert.equal(frozenSampler.sampleFrame(0).shapes[0].x,8);
  assert.equal(frozenSampler.sampleFrame(16).shapes[0].x,68);
  for(const entry of source.files){
    const content=await readFile(resolve(dirname(file),entry.file));
    assert.equal(createHash("sha256").update(content).digest("hex"),entry.sha256);
  }
  const {runs:[savedRun]}=await call("listRuns",{run_id:queued.run_id});
  const batch=savedRun.batches.find(b=>b.id===rendered.batch_id);
  for(const name of ["sketch-source.json","sketch-paper.json","sketch-sampler.mjs"])
    assert.ok(batch?.outputs.some(o=>o.ref.endsWith("/"+name)),"parameter artifact must be registered with the same render batch");

  const code=`import { analyzeMotionVideo } from "./server/src/motion-analysis.ts"; const a=await analyzeMotionVideo(process.cwd(),${JSON.stringify(file)},{start:0,end:1,region:[0,0,100,100]}); console.log(JSON.stringify({frames:a.frames, points:a.points.map(p=>({kind:p.kind,hasEvidence:!!p.evidence}))}));`;
  const analysis=JSON.parse((await exec(bun,["--eval",code],{timeout:15_000})).stdout);
  assert.equal(analysis.frames,24);
  assert.ok(analysis.points.some(p=>p.kind==="onset"&&p.hasEvidence),"real exported MP4 should yield motion evidence");
  // Use the existing example as a composition without installing experimental dependencies.
  const {fps}=await call("listScenes",{project_id});
  await call("upsertScene",{project_id,slug:"export",title:"出片时钟",intent:"核验合成使用冻结时钟",
    dur_frames:fps,style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
  const {id:run_id}=await call("createRun",{project_id});
  const spec=resolve(dir,"composition.json");
  await writeFile(spec,JSON.stringify({run_id,fps:30,quality:"480p",entry:"experiments/dual-engine-shot/export-profile.jsx",
    composition:"DirectorExportClock",output:"composition.mp4"}));
  const {stdout:compositionLog}=await exec(process.execPath,["scripts/export-composition.mjs",spec],
    {env:{...process.env,DIRECTOR_URL:base,DIRECTOR_DELIVERABLES_DIR:deliverables,DIRECTOR_RENDER_BROWSER:tools.browser},
      timeout:180_000,maxBuffer:4_000_000});
  const exported=JSON.parse(compositionLog.slice(compositionLog.lastIndexOf('\n{')+1));
  assert.equal(exported.media.frames,30);
  assert.equal(exported.media.fps,30);
  assert.equal(exported.media.height,480);
  assert.ok(existsSync(resolve(deliverables,"composition.mp4")));
  console.log(JSON.stringify({passed:true,tools,encodedFrames:24,analyzedFrames:analysis.frames,
    compositionFrames:exported.media.frames,points:analysis.points}));
} finally{
  if(service.exitCode===null)service.kill();
  await stopped;
}
