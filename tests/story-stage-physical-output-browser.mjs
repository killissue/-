import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";
const fixture=testDir("story-stage-physical-output"),port=process.env.DIRECTOR_PHYSICAL_TEST_PORT??"18912",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
const closed=new Promise(r=>service.once("close",r));let logs="",browser;for(const s of [service.stdout,service.stderr])s.on("data",c=>{logs=(logs+c).slice(-5000)});
async function action(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const j=await r.json();assert.ok(j.ok,j.error);return j.data;}
async function until(fn,why){for(let i=0;i<200;i++){if(await fn())return;await delay(100)}throw Error(why)}
const object=(id,name,kind,color,position,scale,keys=[])=>({id,name,kind,color,position,rotation:[0,0,0],scale,keys});
try{
 await until(async()=>{if(service.exitCode!==null)throw Error(logs);return fetch(base+"/api/health").then(r=>r.json()).then(j=>j.pid===service.pid).catch(()=>false)},"service failed");
 const {id:project_id}=await action("createProject",{name:"影棚五项能力验收",goal:"验证接触、物理、渲染",script:""});
 const stage={title:"物理与接触",duration:1,camera:{position:[0,2.4,7],target:[0,1,0],fov:45,keys:[]},objects:[
  object("box-a","穿模盒甲","box","#315fca",[-1.5,0,0],[1,1,1]),
  object("box-b","穿模盒乙","box","#cb6531",[-1.1,0,0],[1,1,1]),
  object("drop","掉落球","sphere","#5dbb90",[1.5,2,0],[.6,.6,.6]),
  object("carrier","挂接目标","box","#994d94",[0,0,2],[.4,.7,.4],[{time:1,position:[.5,0,2],rotation:[0,0,0]}]),
  object("prop","挂接道具","sphere","#ead087",[0,2,2],[.3,.3,.3]),
  {...object("actor","挂接演员","actor","#e0a06e",[2.5,0,-1],[1,1,1]),gesture:"wave"},
 ]};
 await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
 browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true,deviceScaleFactor:1});
 page.setDefaultTimeout(30000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story",{waitUntil:"domcontentloaded"});
 const edit=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await edit.locator('[data-story-webgl="ready"]').waitFor();
 const objects=edit.getByRole("list",{name:"场景对象",exact:true});
 const byName=name=>objects.getByRole("button",{name:new RegExp(name)});
 const current=edit.getByRole("slider",{name:"播放位置（秒）"});
 await edit.locator(".story-physics-report summary").click();
 assert.match(await edit.locator(".story-physics-report").innerText(),/穿模盒甲 × 穿模盒乙|穿模盒乙 × 穿模盒甲/);
 await edit.getByRole("button",{name:"检查全时间轴（12 次/秒）"}).click();
 await edit.locator(".story-timeline-audit").getByRole("status").waitFor();
 assert.match(await edit.locator(".story-timeline-audit").innerText(),/检查 13 个采样点/);
 await byName("掉落球").click();
 await edit.locator(".story-physics-settings summary").click();
 await edit.getByLabel("物理模式",{exact:true}).selectOption("dynamic");
 await current.focus();await current.press("End");
 await until(async()=>Number(await edit.getByLabel("位置 Y",{exact:true}).inputValue())<1,"ball did not fall");
 const y=await edit.getByLabel("位置 Y",{exact:true}).inputValue();
 await current.focus();await current.press("Home");await current.focus();await current.press("End");
 assert.equal(await edit.getByLabel("位置 Y",{exact:true}).inputValue(),y,"seek changed physical result");
 await current.press("Home");await byName("挂接道具").click();
 await edit.locator(".story-physics-settings summary").click();
 await edit.getByLabel("接触目标",{exact:true}).selectOption("carrier");
 await current.focus();await current.press("End");
 assert.match(await edit.locator(".story-physics-report").innerText(),/挂接道具 → 挂接目标：锚点偏差 0.0000 m/);
 await edit.getByLabel("接触目标",{exact:true}).selectOption("actor");
 await edit.getByLabel("演员骨骼锚点",{exact:true}).selectOption("leftHand");
 assert.match(await edit.locator(".story-physics-report").innerText(),/挂接道具 → 挂接演员：锚点偏差 0.0000 m/);
 await edit.getByRole("button",{name:"保存场景",exact:true}).click();
 await until(async()=>!(await action("getStoryStage",{project_id})).stage.objects.find(x=>x.id==="drop")?.physics?false:true,"save physics missing");
 const saved=await action("getStoryStage",{project_id});
 assert.equal(saved.stage.objects.find(x=>x.id==="prop").contact.target_id,"actor");assert.equal(saved.stage.objects.find(x=>x.id==="prop").contact.target_joint,"leftHand");
 await edit.locator(".story-output-tools summary").click();
 const trace=edit.getByRole("button",{name:"路径追踪静帧 · 320×180",exact:true});
 const download=async()=>{const [d]=await Promise.all([page.waitForEvent("download",{timeout:60000}),trace.click()]);return d;};
 const first=await download(),firstPath=await first.path();assert.ok(firstPath);const a=await readFile(firstPath);assert.equal(a.readUInt32BE(16),320);assert.equal(a.readUInt32BE(20),180);
 await current.focus();await current.press("Home");await current.focus();await current.press("End");
 const second=await download(),b=await readFile(await second.path());assert.deepEqual(a,b,"path trace changed after out-of-order seek");
 if(process.env.DIRECTOR_STORY_PHYSICAL_PROOF){await mkdir(process.env.DIRECTOR_STORY_PHYSICAL_PROOF,{recursive:true});await first.saveAs(resolve(process.env.DIRECTOR_STORY_PHYSICAL_PROOF,"路径追踪静帧.png"));await page.screenshot({path:resolve(process.env.DIRECTOR_STORY_PHYSICAL_PROOF,"影棚能力.png"),fullPage:true});}
 await edit.getByLabel("影棚视频帧率").selectOption("12");await edit.getByRole("button",{name:"导出影棚 MP4（无声）"}).click();
 await edit.getByRole("link",{name:/下载 MP4/}).waitFor({timeout:120000});
 const [film]=await Promise.all([page.waitForEvent("download",{timeout:30000}),edit.getByRole("link",{name:/下载 MP4/}).click()]);
 assert.ok((await readFile(await film.path())).length>1000);
 if(process.env.DIRECTOR_STORY_PHYSICAL_PROOF)await film.saveAs(resolve(process.env.DIRECTOR_STORY_PHYSICAL_PROOF,"影棚物理样片.mp4"));
 assert.deepEqual(errors,[]);
 console.log("PASS: full real UI; current/timeline overlap, dynamic fall/seek, saved contact, deterministic path-traced PNG, native MP4 UI download.");
}finally{await browser?.close();if(service.exitCode===null)service.kill();await closed}
