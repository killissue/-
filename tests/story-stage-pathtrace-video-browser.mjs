import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";
import {mediaTool,verifyVideoOutput,probeStreams} from "../scripts/lib/video-output.mjs";
const exec=promisify(execFile),fixture=testDir("stage-pathtrace-video"),port=process.env.DIRECTOR_PATH_TEST_PORT??"18915",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
const closed=new Promise(r=>service.once("close",r));let logs="",browser;for(const s of [service.stdout,service.stderr])s.on("data",c=>{logs=(logs+c).slice(-5000)});
async function action(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const j=await r.json();assert.ok(j.ok,j.error);return j.data;}
async function until(fn,why,attempts=200){for(let i=0;i<attempts;i++){if(await fn())return;await delay(100)}throw Error(why)}
try{
 await until(async()=>{if(service.exitCode!==null)throw Error(logs);return fetch(base+"/api/health").then(r=>r.json()).then(j=>j.pid===service.pid).catch(()=>false)},"service failed");
 const {id:project_id}=await action("createProject",{name:"光追影片验收",goal:"同一场景低噪光追和视频导出",script:""});
 const stage={title:"光追测试",duration:.5,camera:{position:[0,1.9,5],target:[0,.75,0],fov:40,keys:[]},objects:[
  {id:"pedestal",name:"浅色展台",kind:"cylinder",color:"#bdb7aa",position:[0,0,0],rotation:[0,0,0],scale:[3,.25,2],keys:[]},
  {id:"subject",name:"红色移动方块",kind:"box",color:"#ff280a",position:[-.9,.25,0],rotation:[0,-25,0],scale:[.75,.75,.75],keys:[{time:.5,position:[.9,.25,0],rotation:[0,25,0]}]},
  {id:"sphere",name:"海蓝球",kind:"sphere",color:"#307cb1",position:[0,.25,-.65],rotation:[0,0,0],scale:[.65,.65,.65],keys:[]}
 ]};
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
 browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true,deviceScaleFactor:1});
 page.setDefaultTimeout(30000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story",{waitUntil:"domcontentloaded"});
 const edit=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await edit.locator('[data-story-webgl="ready"]').waitFor();
 await edit.locator(".story-output-tools summary").click();
 const trace=edit.getByRole("button",{name:"路径追踪静帧 · 320×180",exact:true});
 const download=async()=>{const [d]=await Promise.all([page.waitForEvent("download",{timeout:90000}),trace.click()]);return d;};
 const denoise=edit.getByLabel("路径追踪静帧降噪",{exact:true});
 await denoise.uncheck();const raw=await download();
 await denoise.check();const clean=await download();
 const a=await readFile(await raw.path()),b=await readFile(await clean.path());
 assert.equal(a.readUInt32BE(16),320);assert.equal(a.readUInt32BE(20),180);
 assert.equal(b.readUInt32BE(16),320);assert.equal(b.readUInt32BE(20),180);
 assert.notDeepEqual(a,b);
 const noise=await page.evaluate(async ({raw,clean})=>{
  const decode=async src=>{const image=await createImageBitmap(new Blob([Uint8Array.from(atob(src),c=>c.charCodeAt(0))],{type:"image/png"}));const ctx=new OffscreenCanvas(320,180).getContext("2d");ctx.drawImage(image,0,0);image.close();return ctx.getImageData(0,0,320,180).data;};
  function meanVariation(p){let sum=0,n=0;for(let y=140;y<165;y++)for(let x=10;x<50;x++){let i=(y*320+x)*4;sum+=(p[i]-p[i+4])**2;n++;}return sum/n;}
  return [meanVariation(await decode(raw)),meanVariation(await decode(clean))];
 },{raw:a.toString("base64"),clean:b.toString("base64")});
 console.log("visual noise in selected flat-floor region",noise);assert.ok(noise[1]<noise[0]*.75);
 await edit.getByLabel("视频渲染模式").selectOption("pathtrace");
 assert.equal(await edit.getByLabel("影棚视频帧率").inputValue(),"12");
 await edit.getByRole("button",{name:"导出影棚 MP4（无声）"}).click();
 await until(async()=>{
  const error=edit.locator(".story-export-job [role=alert],.story-output-tools > [role=alert]");
  if(await error.count())throw Error("Export failed: "+await error.first().innerText()+"; "+logs);
  return await edit.getByRole("link",{name:/下载 MP4/}).count()>0;
 },"export did not finish within 240sec",2400);
 const [film]=await Promise.all([page.waitForEvent("download",{timeout:30000}),edit.getByRole("link",{name:/下载 MP4/}).click()]);
 const target=resolve(fixture,"pathtrace.mp4");await film.saveAs(target);
 const v=await verifyVideoOutput(target,{width:320,height:180,frames:6,fps:12});assert.equal(v.frames,6);
 const {streams}=await probeStreams(target);assert.equal(streams.length,1);assert.equal(streams[0].codec_name,"h264");
 const {stdout:rgb}=await exec(mediaTool("ffmpeg"),["-v","error","-i",target,"-vf","scale=80:45","-f","rawvideo","-pix_fmt","rgb24","-"],{encoding:"buffer",maxBuffer:1000000});
 assert.equal(rgb.length,80*45*3*6);
 const centre=frame=>{let sum=0,n=0;for(let y=0;y<45;y++)for(let x=0;x<80;x++){const i=(frame*80*45+y*80+x)*3,r=rgb[i],g=rgb[i+1],b=rgb[i+2];if(r>100&&r>g*1.5+15&&r>b*1.5+15){sum+=x;n++;}}return {x:sum/n,n};};
 const first=centre(0),last=centre(5);assert.ok(first.n>10&&last.n>10&&last.x-first.x>6,JSON.stringify({first,last}));
 assert.match(await edit.locator(".story-export-job").innerText(),/光追试片.*320×180/);
 assert.equal((await action("getStoryStage",{project_id})).revision,saved.revision);
 assert.deepEqual(errors,[]);
 if(process.env.DIRECTOR_PATH_PROOF){
  await mkdir(process.env.DIRECTOR_PATH_PROOF,{recursive:true});await raw.saveAs(resolve(process.env.DIRECTOR_PATH_PROOF,"光追原始.png"));await clean.saveAs(resolve(process.env.DIRECTOR_PATH_PROOF,"光追降噪.png"));await film.saveAs(resolve(process.env.DIRECTOR_PATH_PROOF,"光追原生试片.mp4"));await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"光追导出界面.png"),fullPage:true});
 }
 console.log("PASS actual UI path-traced MP4 6/6 frames, movement, denoising, original revision unchanged",JSON.stringify({first,last,noise}));
}finally{await browser?.close();if(service.exitCode===null)service.kill();await closed}
