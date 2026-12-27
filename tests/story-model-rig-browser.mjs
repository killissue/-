// Isolated real library import, rig editor, native raster MP4 before/after.
// The exact checked-in Kuangya VRM 1.0 is a self-contained glTF binary. For
// this fixture import its original unmodified bytes through the GLB route;
// do not write anything into the user's real library or data.
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdir,writeFile,readFile,copyFile,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {directorCall} from "../scripts/lib/director-api.mjs";
import {mediaTool} from "../scripts/lib/media-tools.mjs";
import {verifyVideoOutput,probeStreams} from "../scripts/lib/video-output.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=process.cwd(),dir=testDir("story-rig-real");
const firstGesture=process.env.DIRECTOR_STORY_RIG_PRIMARY_ACTION??"wave";assert.ok(["wave","reach"].includes(firstGesture));
const library=resolve(dir,"library"),assets=resolve(library,"guides/design-assets");
await mkdir(assets,{recursive:true});await writeFile(resolve(assets,"catalog.json"),'{"resources":[]}');
const port=process.env.DIRECTOR_STUDIO_RIG_PORT??"18921",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(dir,"data"),DIRECTOR_LIBRARY_DIR:library,DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=false;
service.stdout.on("data",x=>logs=(logs+x).slice(-6000));service.stderr.on("data",x=>logs=(logs+x).slice(-6000));
const stopped=new Promise(r=>service.once("close",r)),call=(name,args={})=>directorCall(name,args,base);
const api=async(body,ok=true)=>{
 const r=await fetch(base+"/api/story-stage-export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),j=await r.json();
 assert.equal(j.ok,ok,JSON.stringify(j));return j.data??j.error;
};
async function native(revision,project_id,name){
 const started=await api({op:"start",project_id,expected_revision:revision,render_mode:"raster",resolution:"540p",fps:12});
 let result;
 for(let i=0;i<1200;i++){
  result=await api({op:"status",id:started.id});assert.equal(result.revision,revision);
  if(result.state!=="working")break;
  await delay(100);
 }
 assert.equal(result.state,"ready",JSON.stringify(result)+"\n"+logs);
 assert.equal(result.frames,24);assert.equal(result.duration_seconds,2);
 const r=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");assert.ok(r.ok);
 const path=resolve(dir,name+".mp4");await writeFile(path,Buffer.from(await r.arrayBuffer()),{flag:"wx"});
 assert.deepEqual((await verifyVideoOutput(path,{width:960,height:540,frames:24,fps:12})).frames,24);
 const {streams}=await probeStreams(path);assert.equal(streams.length,1);assert.equal(streams[0].codec_name,"h264");
 return path;
}
try{
 for(let i=0;;i++){
  const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
  if(h?.pid===service.pid)break;
  if(i>200||service.exitCode!==null)throw Error(logs||"服务启动失败");
  await delay(100);
 }
 const {id:project_id}=await call("createProject",{name:"外部蒙皮接入验收",goal:"同一矿芽模型前后对照"});
 const bytes=await readFile("integrations/humanoid-rig/models/kuangya-miner.vrm");
 const stored=await call("saveDesignResource",{catalog:"design-assets",id:"kuangya-rig-test",expected:null,entry:{kind:"model",title:"矿芽（VRM GLB 原件）",summary:"仓库原有合法蒙皮角色用于隔离验证",keywords:["矿芽","骨骼"]},files:[{role:"file",name:"kuangya.glb",data_base64:bytes.toString("base64")}]});
 const file=stored.entry.files[0],pin={resource_id:stored.entry.id,ref:file.ref,sha256:file.model.sha256,bytes:file.model.bytes};
 const stage={title:"同一矿芽 / 原始与驱动",duration:2,camera:{position:[0,1.26,3.25],target:[0,.86,0],fov:39,keys:[]},objects:[
  {id:"miner",name:"矿芽",kind:"model",model:pin,color:"#ffffff",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[]}
 ]};
 const original=await call("saveStoryStage",{project_id,expected_revision:0,stage});
 const before=await native(original.revision,project_id,"before");
 console.log("PASS native baseline",original.revision,pin.sha256);
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_TEST_BROWSER||process.env.DIRECTOR_DEBUG_BROWSER||undefined,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
 const page=await browser.newPage({viewport:{width:1500,height:1000},deviceScaleFactor:1}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true}),viewport=editor.getByTestId("story-viewport");
 await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/矿芽/}).click();
 await viewport.and(page.locator('[data-story-models="ready"]')).waitFor({timeout:20000});
 await editor.getByText("外部模型骨骼 · 未绑定",{exact:true}).click();
 const button=name=>editor.getByRole("button",{name,exact:true});
 const all=editor.getByRole("combobox",{name:/^骨骼映射 /});
 assert.equal(await all.count(),12);
 assert.equal(await button("应用骨骼映射").isEnabled(),false);
 await button("名称匹配建议").click();
 // A manual selection is possible, and an invalid duplicate combination is rejected.
 const one=editor.getByLabel("骨骼映射 左前臂",{exact:true}),two=editor.getByLabel("骨骼映射 左上臂",{exact:true});
 const correct=await one.inputValue();assert.ok(correct);
 await one.selectOption(await two.inputValue());assert.equal(await button("应用骨骼映射").isEnabled(),false);
 await one.selectOption(correct);assert.equal(await button("应用骨骼映射").isEnabled(),true);
 await button("应用骨骼映射").click();
 await editor.getByText("外部模型骨骼 · 已绑定",{exact:true}).waitFor();
 await editor.getByRole("combobox",{name:"表演",exact:true}).selectOption(firstGesture);
 const time=editor.getByRole("slider",{name:"播放位置（秒）",exact:true});
 await time.fill("1.2");await editor.getByRole("combobox",{name:"表演",exact:true}).selectOption("walk");
 await button("保存场景").click();await editor.getByText("已保存 · r2",{exact:true}).waitFor();
 const mapped=await call("getStoryStage",{project_id}),o=mapped.stage.objects[0];
 assert.equal(o.rig.model_sha256,pin.sha256);assert.equal(Object.keys(o.rig.joints).length,12);
 assert.equal(o.gesture,firstGesture);assert.equal(o.keys[0].time,1.2);assert.equal(o.keys[0].gesture,"walk");
 assert.deepEqual(o.position,stage.objects[0].position);
 assert.deepEqual(o.model,pin);
 await page.reload();await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/矿芽/}).click();
 await editor.getByText("外部模型骨骼 · 已绑定",{exact:true}).waitFor();
 if(process.env.DIRECTOR_STORY_RIG_PROOF_DIR){const folder=resolve(process.env.DIRECTOR_STORY_RIG_PROOF_DIR);await mkdir(folder,{recursive:true});await page.screenshot({path:resolve(folder,"rig-mapping-ui.png")});}
 const capturePage=await browser.newPage({viewport:{width:1000,height:600},deviceScaleFactor:1});
 await capturePage.goto(base+"/story-still.html");
 assert.equal(await capturePage.evaluate(s=>window.formaOpenStoryCapture(s),mapped.stage),true);
 const capture=t=>capturePage.evaluate(t=>window.formaCaptureStoryFrame(t),t);
 const a=await capture(.5),b=await capture(1.55),again=await capture(.5);
 assert.ok(a&&b&&again);assert.equal(again,a,"absolute-time bone/render seek differs");assert.notEqual(a,b);
 // Invalid recorded rig must reject a capture, not certify a static fallback.
 await capturePage.evaluate(()=>window.formaCloseStoryCapture());
 const bad=structuredClone(mapped.stage);bad.objects[0].rig.joints.leftHand="999";
 assert.equal(await capturePage.evaluate(s=>window.formaOpenStoryCapture(s),bad),false);
 assert.match(await capturePage.evaluate(()=>window.formaStoryCaptureError),/映射/);
 await capturePage.close();
 assert.deepEqual(errors,[]);
 await browser.close();browser=undefined;
 const after=await native(mapped.revision,project_id,"after");
 // Decode either actual native video and inspect real character-motion pixels.
 const decode=path=>execFileSync(mediaTool("ffmpeg"),["-nostdin","-v","error","-i",path,"-vf","scale=240:135","-pix_fmt","rgb24","-f","rawvideo","-"],{maxBuffer:4000000});
 const baseline=decode(before),driven=decode(after),length=240*135*3;
 assert.equal(baseline.length,length*24);assert.equal(driven.length,length*24);
 const difference=(x,y)=>{let sum=0;for(let i=0;i<x.length;i+=3){if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>45)sum++;}return sum;};
 const frame=(buf,i)=>buf.subarray(i*length,(i+1)*length);
 // Use actual static control as a noise floor and require movement in both
 // independently sampled gesture intervals. At 240×135 the short forearm
 // wave occupies far fewer pixels than a change to the whole bind pose.
 const stationary=Math.max(...Array.from({length:23},(_,i)=>difference(frame(baseline,0),frame(baseline,i+1))));
 const primaryMotion=Math.max(...Array.from({length:14},(_,i)=>difference(frame(driven,0),frame(driven,i+1))));
 const walk=Math.max(...Array.from({length:8},(_,i)=>difference(frame(driven,15),frame(driven,i+16))));
 const changed=difference(frame(baseline,0),frame(driven,0));
 assert.ok(stationary<30,JSON.stringify({stationary,primaryGesture:firstGesture,primaryMotion,walk,changed}));
 assert.ok(primaryMotion>stationary+50&&walk>stationary+100&&changed>500,JSON.stringify({stationary,primaryGesture:firstGesture,primaryMotion,walk,changed}));
 console.log("PASS actual rig UI, saved mapping, invalid-map refusal, deterministic pixel seek, native decoded motion",JSON.stringify({stationary,primaryGesture:firstGesture,primaryMotion,walk,changed,model:pin.sha256,roles:Object.keys(o.rig.joints).length}));
 if(process.env.DIRECTOR_STORY_RIG_PROOF_DIR){
  const folder=resolve(process.env.DIRECTOR_STORY_RIG_PROOF_DIR);await mkdir(folder,{recursive:true});
  await copyFile(before,resolve(folder,"rig-before.mp4"));await copyFile(after,resolve(folder,"rig-after.mp4"));
  await writeFile(resolve(folder,"rig-evidence.json"),JSON.stringify({project_id,model_sha256:pin.sha256,before_revision:original.revision,after_revision:mapped.revision,fps:12,frames:24,width:960,height:540,stationary,primaryGesture:firstGesture,primaryMotion,walk,changed,exact_seek:true,invalid_capture_refused:true,rig:o.rig,gestures:[{time:0,gesture:firstGesture},{time:1.2,gesture:"walk"}]},null,2)+"\n");
 }
 passed=true;
}finally{
 await browser?.close();if(service.exitCode===null)service.kill();await stopped;
 if(passed)await rm(dir,{recursive:true,force:true});else console.error(logs,dir);
}
