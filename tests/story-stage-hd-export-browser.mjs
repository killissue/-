import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdir,copyFile} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";
import {verifyVideoOutput,probeStreams,mediaTool} from "../scripts/lib/video-output.mjs";
import {captureStoryStageFramesViaNode} from "../scripts/lib/story-stage-node-capture.mjs";
const fixture=testDir("story-stage-hd-export"),port=process.env.DIRECTOR_HD_TEST_PORT??"18924",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
await mkdir(resolve(fixture,"deliverables"));
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(r=>service.once("close",r));let logs="",browser;
for(const stream of [service.stdout,service.stderr])stream.on("data",c=>{logs=(logs+c).slice(-6000)});
const exec=promisify(execFile);
async function action(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const j=await r.json();assert.ok(j.ok,j.error);return j.data;}
async function until(fn,why){for(let i=0;i<200;i++){if(await fn())return;await delay(150)}throw Error(why);}
const box=(id,color,position,scale)=>({id,name:id,kind:"box",color,position,rotation:[0,0,0],scale,keys:[]});
try {
 await until(async()=>{if(service.exitCode!==null)throw Error(logs);return fetch(base+"/api/health").then(r=>r.json()).then(j=>j.pid===service.pid).catch(()=>false)},"未启动隔离服务");
 const {id:project_id}=await action("createProject",{name:"HD 原生影棚输出验收",goal:"细线与运镜，原生渲染而非插值",script:""});
 const stage={title:"精密构件：同机位输出",duration:1.25,camera:{position:[0,1.5,5.8],target:[0,1.08,0],fov:35,keys:[{time:1.25,position:[.28,1.6,5.4],target:[0,1.08,0],fov:34}]},objects:[
  box("panel","#29374c",[0,.52,0],[2.3,1.55,.18]),
  box("base","#787f83",[0,0,0],[2.8,.12,1.05]),
  ...Array.from({length:34},(_,i)=>box("line-"+i,i%4===0?"#f2b244":"#bdddeb",[-1.045+i*.0633,.7,.111],[.05,.99,.05])),
  {...box("moving-indicator","#e67c30",[-.93,.68,.145],[.06,1.05,.05]),keys:[{time:1.25,position:[.93,.68,.145],rotation:[0,0,0]}]},
 ]};
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
 browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true,deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story",{waitUntil:"domcontentloaded"});
 const edit=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await edit.locator('[data-story-webgl="ready"]').waitFor();
 await edit.locator(".story-output-tools summary").click();
 await edit.getByLabel("影棚视频帧率").selectOption("12");
 const outputs=[];
 for(const [resolution,width,height] of [["540p",960,540],["720p",1280,720],["1080p",1920,1080]]){
  await edit.getByLabel("影棚视频分辨率").selectOption(resolution);
  await edit.getByRole("button",{name:"导出影棚 MP4（无声）"}).click();
  const download=edit.getByRole("link",{name:/下载 MP4/});
  await download.waitFor({timeout:180000});
  const [film]=await Promise.all([page.waitForEvent("download",{timeout:30000}),download.click()]);
  const path=resolve(fixture,resolution+".mp4");await film.saveAs(path);
  const verified=await verifyVideoOutput(path,{width,height,fps:12,frames:15});assert.equal(verified.frames,15);
  const {streams}=await probeStreams(path);assert.equal(streams.length,1);assert.equal(streams[0].codec_name,"h264");
  const {stdout:rgb}=await exec(mediaTool("ffmpeg"),["-v","error","-i",path,"-vf","scale=96:54","-f","rawvideo","-pix_fmt","rgb24","-"],{encoding:"buffer",maxBuffer:600000});
  assert.equal(rgb.length,96*54*3*15);const first=rgb.subarray(0,96*54*3),last=rgb.subarray(14*96*54*3);
  assert.notDeepEqual(first,last,"motion was lost while exporting");
  assert.equal((await action("getStoryStage",{project_id})).revision,saved.revision);
  if(process.env.DIRECTOR_HD_PROOF_DIR){await mkdir(process.env.DIRECTOR_HD_PROOF_DIR,{recursive:true});await copyFile(path,resolve(process.env.DIRECTOR_HD_PROOF_DIR,resolution+".mp4"));}
  outputs.push({resolution,width,height,frames:verified.frames});
 }
 // Also exercise the separate Node capture worker used by Windows. This is
 // a Linux execution of that bridge, not a claim about the user's Windows host.
 let nodeFrames=0;
 const brief={...stage,duration:.5,camera:{...stage.camera,keys:[]},objects:stage.objects.map(o=>({...o,keys:[]}))};
 await captureStoryStageFramesViaNode({base,stage:brief,fps:12,frames:6,signal:new AbortController().signal,render_mode:"raster",resolution:"1080p"},async(bytes,index)=>{
  assert.equal(index,nodeFrames++);assert.equal(bytes.readUInt32BE(16),1920);assert.equal(bytes.readUInt32BE(20),1080);
 });
 assert.equal(nodeFrames,6);
 assert.deepEqual(errors,[]);
 console.log("PASS: actual Forma studio UI, native output at all three resolutions, frozen revision, complete decode and motion; separate Node bridge HD frames 6/6.",JSON.stringify(outputs));
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped}
