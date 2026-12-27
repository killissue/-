// Real saved-scene preview + scene-review command + native export. The optional
// proof folder receives the same rendered clip and a labelled comparison.
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {createHash} from "node:crypto";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {testDir} from "../scripts/lib/test-work.mjs";
import {mediaTool,probeStreams,verifyVideoOutput} from "../scripts/lib/video-output.mjs";
import {storyStageSchema} from "../shared/story-stage.ts";
import {renderedMemory} from "../shared/rendered-memory.ts";

const exec=promisify(execFile),fixture=testDir("story-visibility-real"),port=process.env.DIRECTOR_VISIBILITY_TEST_PORT??"18924",base="http://127.0.0.1:"+port;
const fps=12,frames=36,proof=process.env.DIRECTOR_VISIBILITY_PROOF_DIR;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
await mkdir(resolve(fixture,"deliverables"));
const env={...process.env,DIRECTOR_URL:base,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")};
const service=spawn(bun,["runtime/server.ts"],{env,stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(r=>service.once("close",r));let logs="";
for(const stream of [service.stdout,service.stderr])stream.on("data",c=>logs=(logs+c).slice(-7000));
let previewDir;
async function post(path,args){const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(args)});const j=await r.json();assert.ok(r.ok&&j.ok,JSON.stringify(j));return j.data;}
const action=(action,args)=>post("/actions",{action,args});
const exportCall=args=>post("/api/story-stage-export",args);
const cli=async(script,args)=>JSON.parse((await exec(process.execPath,[script,...args],{env,timeout:90000,maxBuffer:6_000_000})).stdout);
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const object=(id,kind,position,scale,color,more={})=>({id,name:id,kind,position,scale,rotation:[0,0,0],color,keys:[],...more});
const stage=storyStageSchema.parse({title:"墙柱后的行走",duration:3,camera:{position:[0,1.4,8],target:[0,1,0],fov:40,keys:[]},
 environment:{floor_color:"#34424a",background_color:"#19222c",light_color:"#fff1d9",light_intensity:2.45,fill_intensity:1.05,light_position:[-6,9,6]},
 objects:[object("wall","box",[0,0,0],[1.35,2.2,.45],"#8c7664"),
 object("walker","actor",[-2.5,0,-1.6],[1,1,1],"#12e0c2",{
  rotation:[0,90,0],gesture:"walk",keys:[{time:3,position:[2.5,0,-1.6],rotation:[0,90,0]}]
 })]});
try{
 for(let i=0;;i++){
  const health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
  if(health?.pid===service.pid)break;
  if(i>200||service.exitCode!==null)throw Error("service not ready: "+logs);
  await delay(150);
 }
 const {id:project_id}=await action("createProject",{goal:"验证真实深度遮挡和连续性",script:"演员走过墙后并重新出现。"});
 const project=await action("listScenes",{project_id});
 const projectFps=project.fps,projectFrames=3*projectFps;
 await action("upsertScene",{project_id,slug:"walking",title:"墙后走位",intent:"保持走位关系",dur_frames:projectFrames});
 const {id:run_id}=await action("createRun",{project_id});
 await action("claimRun",{id:run_id,claimed_by:"visibility-test"});await action("startRun",{id:run_id});
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const preview=await cli("scripts/director.mjs",["operate","--project",String(project_id),"--target","studio","--preview","--time","1.5"]);
 assert.equal(preview.preview?.ready,true,JSON.stringify(preview.preview));
 previewDir=dirname(resolve(preview.preview.preview));
 const anchor=preview.preview.anchors.find(x=>x.id==="actor:walker");
 assert.equal(anchor.visibility,"occluded");
 assert.equal(anchor.occluder,"wall");
 const recipe={run:run_id,fps,clips:[{scene:"walking",view:"fixed-shot",start:0,stage:saved.stage,aspect:16/9,frames}]};
 const recipeFile=resolve(fixture,"recipe.json");await writeFile(recipeFile,JSON.stringify({...recipe,fps:projectFps,clips:[{...recipe.clips[0],frames:projectFrames}]}),{flag:"wx"});
 const memory=await cli("scripts/scene-review.mjs",["--run",String(run_id),"--scene","walking","--preflight","--handoffs","--memory",recipeFile]);
 const events=memory.visual.visibilityEvents.filter(x=>x.id==="actor:walker");
 assert.deepEqual(events.map(x=>x.kind),["occlusion_enter","occlusion_exit"]);
 assert.equal(events[0].occluder,"wall");
 assert.ok(memory.visual.comparisons.filter(x=>x.id==="actor:walker"&&x.visibilityEvent).every(x=>!x.review.length));
 const tracks=renderedMemory(recipe);
 const started=await exportCall({op:"start",project_id,expected_revision:saved.revision,fps,render_mode:"raster",resolution:"540p"});
 let done;
 for(let i=0;i<1800;i++){
  done=await exportCall({op:"status",id:started.id});
  if(done.state!=="working")break;
  await delay(100);
 }
 assert.equal(done?.state,"ready",JSON.stringify(done)+"\n"+logs);
 assert.equal(done.frames,frames);assert.equal(done.revision,saved.revision);
 const request=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");assert.equal(request.status,200);
 const bytes=Buffer.from(await request.arrayBuffer()),native=resolve(fixture,"native.mp4");
 await writeFile(native,bytes,{flag:"wx"});
 await verifyVideoOutput(native,{width:960,height:540,frames,fps});
 const {streams}=await probeStreams(native);assert.equal(streams.length,1);assert.equal(streams[0].codec_name,"h264");
 const {stdout:rgb}=await exec(mediaTool("ffmpeg"),["-v","error","-i",native,"-vf","scale=160:90","-f","rawvideo","-pix_fmt","rgb24","-"],{encoding:"buffer",maxBuffer:frames*160*90*3+1000});
 assert.equal(rgb.length,frames*160*90*3);
 function cyan(frame){
  let count=0;for(let y=8;y<78;y++)for(let x=0;x<160;x++){
   const i=(frame*160*90+y*160+x)*3,r=rgb[i],g=rgb[i+1],b=rgb[i+2];
   if(g>85&&g>r*1.3+15&&b>r*1.15+10)count++;
  }return count;
 }
 const pixels=[0,12,18,24,30].map(frame=>({frame,cyan:cyan(frame)}));
 assert.ok(pixels[0].cyan>30&&pixels[2].cyan<5&&pixels[4].cyan>30,JSON.stringify(pixels));
 const latest=await action("getStoryStage",{project_id});assert.equal(latest.revision,saved.revision);
 const report={stage_sha256:sha(Buffer.from(JSON.stringify(saved.stage))),native_sha256:sha(bytes),fps,frames,projectFps,revision:saved.revision,events,pixels,
  proof:"same frozen scene and shot, native export, real preview anchors, scene-review CLI; no audio"};
 if(proof){
  const target=resolve(proof);await mkdir(target,{recursive:true});
  const source=resolve(target,"visibility-native.mp4"),trackfile=resolve(target,"visibility-tracks.json"),output=resolve(target,"visibility-comparison.mp4");
  await writeFile(source,bytes,{flag:"wx"});await writeFile(trackfile,JSON.stringify(tracks),{flag:"wx"});
  await exec(process.env.DIRECTOR_PROOF_PYTHON??"python3",["tests/story-stage-visibility-proof.py",source,trackfile,output],{env,timeout:90000,maxBuffer:2_000_000});
  await verifyVideoOutput(output,{width:1280,height:720,frames,fps});
  report.comparison_sha256=sha(await readFile(output));
  await writeFile(resolve(target,"visibility-report.json"),JSON.stringify(report,null,2),{flag:"wx"});
 }
 console.log("PASS real studio preview occlusion + scene-review continuity + frozen native raster evidence",JSON.stringify(report));
}finally{
 if(service.exitCode===null)service.kill();await stopped;
 if(previewDir)await rm(previewDir,{recursive:true,force:true});
}
