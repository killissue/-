import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdir,writeFile,copyFile} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {testDir} from "../scripts/lib/test-work.mjs";
import {verifyVideoOutput,probeStreams,mediaTool} from "../scripts/lib/video-output.mjs";

const fixture=testDir("story-stage-export-real"),port=process.env.DIRECTOR_STORY_EXPORT_TEST_PORT??"18898",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
await mkdir(resolve(fixture,"deliverables"));
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="";for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-6000));
const stopped=new Promise(r=>service.once("close",r)),exec=promisify(execFile);
async function post(path,args,ok=true){
 const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(args)});
 const j=await r.json();assert.equal(j.ok,ok,JSON.stringify(j));return j.data??j.error;
}
const action=(action,args)=>post("/actions",{action,args});
const exportCall=(args,ok=true)=>post("/api/story-stage-export",args,ok);
try {
 for(let i=0;;i++){
  const health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
  if(health?.pid===service.pid)break;
  if(i>200||service.exitCode!==null)throw Error("service not ready: "+logs);
  await delay(150);
 }
 const {id:project_id}=await action("createProject",{goal:"影棚原生 MP4，验证固定版本和绝对时间",script:"一镜"});
 const stage={title:"移动红盒",duration:1,camera:{position:[0,1.2,6],target:[0,1.2,0],fov:38,keys:[]},objects:[{
  id:"box",name:"红色移动盒",kind:"box",position:[-1.3,0,0],rotation:[0,0,0],scale:[1.2,2,1.1],color:"#ff0805",
  keys:[{time:1,position:[1.3,0,0],rotation:[0,0,0]}],
 }]};
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const started=await exportCall({op:"start",project_id,expected_revision:saved.revision,fps:12});
 assert.equal(started.revision,saved.revision);assert.equal(started.frames,12);
 assert.equal(started.state,"working");
 const href=base+"/api/story-stage-export/"+started.id+".mp4";
 assert.equal((await fetch(href)).status,404);
 // Mutating the live stage after the request returns cannot change the frozen export.
 const changed=await action("patchStoryStage",{project_id,expected_revision:saved.revision,
  operations:[{kind:"update_object",id:"box",changes:{color:"#00ff00"}}]});
 assert.ok(changed.revision>started.revision);
 const reject=await exportCall({op:"start",project_id,expected_revision:saved.revision,fps:12},false);
 assert.match(reject,/已有影棚|修订/);
 let done;
 for(let i=0;i<1200;i++){
  done=await exportCall({op:"status",id:started.id});
  assert.equal(done.revision,saved.revision);
  if(done.state!=="working")break;
  await delay(100);
 }
 assert.equal(done?.state,"ready",JSON.stringify(done)+"\n"+logs);
 assert.equal(done.progress,1);assert.equal(done.fps,12);assert.equal(done.duration_seconds,1);
 assert.equal((await fetch(href,{headers:{"sec-fetch-site":"cross-site"}})).status,403);
 const request=await fetch(href);assert.equal(request.status,200);assert.equal(request.headers.get("content-disposition"),"attachment");
 const media=resolve(fixture,"native-demo.mp4");await writeFile(media,Buffer.from(await request.arrayBuffer()),{flag:"wx"});
 assert.equal((await verifyVideoOutput(media,{width:960,height:540,frames:12,fps:12})).frames,12);
 const {streams}=await probeStreams(media);assert.equal(streams.length,1);assert.equal(streams[0].codec_name,"h264");
 const {stdout:rgb}=await exec(mediaTool("ffmpeg"),["-v","error","-i",media,"-vf","scale=96:54","-f","rawvideo","-pix_fmt","rgb24","-"],{encoding:"buffer",maxBuffer:3000000});
 assert.equal(rgb.length,96*54*3*12);
 function redCentroid(index){
  let sum=0,count=0;
  for(let y=0;y<54;y++)for(let x=0;x<96;x++){
   const i=(index*96*54+y*96+x)*3,r=rgb[i],g=rgb[i+1],b=rgb[i+2];
   if(r>110&&r>g*1.45+20&&r>b*1.45+20){sum+=x;count++;}
  }
  return {x:sum/count,count};
 }
 const first=redCentroid(0),last=redCentroid(11);
 assert.ok(first.count>60&&last.count>60,"frozen red model not visible: "+JSON.stringify({first,last}));
 assert.ok(last.x-first.x>14,"model did not move independently of wall time: "+JSON.stringify({first,last}));
 const latest=await action("getStoryStage",{project_id});assert.equal(latest.revision,changed.revision);assert.equal(latest.stage.objects[0].color,"#00ff00");
 if(process.env.DIRECTOR_STORY_EXPORT_PROOF){await copyFile(media,process.env.DIRECTOR_STORY_EXPORT_PROOF);}
 // The browser worker may be starting or streaming; cancellation must never
 // publish a partial clip and must release the one-job gate.
 const abortJob=await exportCall({op:"start",project_id,expected_revision:changed.revision,fps:12});
 await exportCall({op:"cancel",id:abortJob.id});
 let cancelled;
 for(let i=0;i<300;i++){
  cancelled=await exportCall({op:"status",id:abortJob.id});
  if(cancelled.state!=="working")break;
  await delay(100);
 }
 assert.equal(cancelled?.state,"cancelled",JSON.stringify(cancelled));
 assert.equal((await fetch(base+"/api/story-stage-export/"+abortJob.id+".mp4")).status,404);
 assert.equal((await action("getStoryStage",{project_id})).revision,changed.revision);

 console.log("PASS: native WebGL stage export 12/12 silent H.264 frames, exact revision, movement, no writes to stage.", JSON.stringify({first,last,bytes:done.bytes}));
}finally{if(service.exitCode===null)service.kill();await stopped;}
