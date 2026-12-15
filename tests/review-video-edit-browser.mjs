import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { mediaTool, runFfmpeg } from "../scripts/lib/video-output.mjs";

const root=process.cwd();
const fixture=mkdtempSync(resolve(root,"work/review-video-edit-browser-"));
const deliverables=resolve(fixture,"deliverables");
mkdirSync(deliverables);
const original=resolve(deliverables,"original.mp4");
const newer=resolve(deliverables,"newer.mp4");
const insert=resolve(fixture,"added.webm");
await runFfmpeg(["-v","error","-f","lavfi","-i","testsrc2=s=320x180:r=30:d=2","-f","lavfi","-i","sine=d=2",
  "-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-shortest",original]);
await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=maroon:s=320x180:r=30:d=2","-c:v","libx264","-pix_fmt","yuv420p",newer]);
await runFfmpeg(["-v","error","-f","lavfi","-i","nullsrc=s=180x180:r=24:d=1,geq=lum=32+7*N:cb=128:cr=128","-c:v","libvpx-vp9",insert]);
const port="18747", base=`http://127.0.0.1:${port}`;
const service=spawn(process.env.DIRECTOR_TEST_BUN||resolve(root,"node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  cwd:root,windowsHide:true, stdio:["ignore","pipe","pipe"],
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables},
});
let logs="", browser;
service.stderr.on("data",chunk=>{logs+=chunk;});
service.stdout.on("data",chunk=>{logs+=chunk;});
async function call(action,args) {
  const res=await fetch(`${base}/actions`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const body=await res.json();
  assert.ok(body.ok,`${action} ${body.error}`);
  return body.data;
}
try {
  for(let n=0;n<100;n++) {
    if(await fetch(base+"/api/health").then(res=>res.ok).catch(()=>false)) break;
    assert.ok(n<99,logs);
    await new Promise(resolve=>setTimeout(resolve,160));
  }
  const {id:project}=await call("createProject",{name:"剪辑浏览器验收",script:"",goal:""});
  await call("upsertScene",{project_id:project,title:"原始场景",slug:"original",dur_frames:60,intent:"原片",
    style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
  const {id:run}=await call("createRun",{project_id:project});
  await call("claimRun",{id:run,claimed_by:"验收"});
  await call("startRun",{id:run});
  const ref="deliverables/original.mp4";
  await call("addRunBatch",{run_id:run,note:"第一批",full_timeline:true,outputs:[{label:"原片",ref}]});
  await call("addRunBatch",{run_id:run,note:"第二批",full_timeline:true,outputs:[{label:"新版对照",ref:"deliverables/newer.mp4"}]});
  const batch=(await call("listRuns",{run_id:run})).runs[0].batches[0].id;
  for (const frame of [15,45]) {
    await call("createAnnotation",{project_id:project,run_id:run,batch_id:batch,output_label:"原片",
      address:"original",kind:"change",text:`原片第 ${frame} 帧`,
      anchor:{frame,x:0.5,y:0.5,output_ref:ref,media_time:frame/30}});
  }
  const note=(await call("listAnnotations",{run_id:run})).annotations.find(a=>a.anchor.frame===15);
  const inspect=()=>JSON.parse(execFileSync(process.execPath,[resolve(root,"scripts/director.mjs"),
    "context","--run",String(run),"--annotation",String(note.id)],
    {cwd:fixture,env:{...process.env,DIRECTOR_URL:base},encoding:"utf8",windowsHide:true})).frame_preview;
  const preview=inspect();
  assert.equal(preview.status,"ready",preview.reason);
  assert.equal(preview.original.center,15);
  assert.equal(preview.original.frames.length,13);
  assert.equal(preview.revised,undefined);
  const originalRun=(await call("listRuns",{run_id:run})).runs[0];

  const executablePath=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1360,height:820}});
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  const query=new URLSearchParams({module:"runs",project:String(project),run:String(run),editSourceRun:String(run),editSourceBatch:batch,editSourceRef:ref});
  await page.goto(`${base}/?${query}`);
  const ruler=page.getByRole("slider",{name:"审片播放头",exact:true});
  await ruler.evaluate(node=>{node.dataset.originalRuler="true";});
  assert.equal(await page.locator('.review-frame-preview,option[value="frames"]').count(),0);
  const scissors=page.getByRole("button",{name:/剪刀/});
  await scissors.click();
  const editor=page.getByRole("region",{name:"时间轴剪辑"});
  await editor.getByText("1 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  assert.equal(await ruler.getAttribute("data-original-ruler"),"true");
  assert.equal(await scissors.getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator(".review-ruler").count(),1);
  const timeline=page.locator(".review-timeline").filter({has:ruler});
  const aux=timeline.getByRole("button",{name:/辅助轨道/});
  await aux.click();
  for (const label of ["时间","场景","第 1 批","批注"]) {
    await timeline.locator(".review-track-label").getByText(label,{exact:true}).waitFor();
  }
  const video=page.getByLabel("剪辑预览视频",{exact:true});
  await video.waitFor();
  assert.equal(await editor.locator("video").count(),0);
  async function select(start,end,total) {
    await ruler.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await ruler.boundingBox();
    await page.mouse.move(x+width*start/total,y+height/2);
    await page.mouse.down();
    await page.mouse.move(x+width*end/total,y+height/2,{steps:5});
    await page.mouse.up();
  }
  await page.getByRole("button",{name:"放大时间轴"}).click();
  assert.equal(await timeline.locator(".review-timeline-content").evaluate(node=>node.style.width),"200%");
  await page.getByRole("button",{name:"缩小时间轴"}).click();
  await ruler.press("ArrowRight");
  assert.equal(await ruler.getAttribute("aria-valuenow"),"1");
  await select(12,12,60);
  assert.equal(await ruler.getAttribute("aria-valuenow"),"12");
  assert.equal(await ruler.locator(".review-edit-selection").count(),0);
  await editor.getByRole("button",{name:"在播放头分割"}).click();
  await editor.getByText("2 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await timeline.getByRole("button",{name:/选择第 2 段/}).click();
  await editor.getByText(/已选 00:00:00:12 至 00:00:02:00/).waitFor();
  await editor.getByRole("button",{name:"撤销"}).click();
  await editor.getByRole("button",{name:"重做"}).click();
  await editor.getByText("2 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await ruler.press("Control+z");
  await editor.getByText("1 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await select(10,24,60);
  await ruler.locator(".review-edit-selection").waitFor();
  const grip=timeline.getByRole("slider",{name:"选段开始",exact:true});
  const film=timeline.locator(".cut-film");
  const box=await film.boundingBox();
  await page.mouse.move(box.x+box.width*10/60-12,box.y+24);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*7/60-12,box.y+24,{steps:4});
  await page.mouse.up();
  assert.equal(await grip.inputValue(),"7");
  assert.equal(await ruler.getAttribute("aria-valuenow"),"7");
  await select(10,10,60);
  assert.equal(await grip.inputValue(),"7");
  await ruler.press("i");
  assert.equal(await grip.inputValue(),"10");
  await timeline.getByRole("slider",{name:"选段结束",exact:true}).press("ArrowRight");
  await editor.getByText(/已选 00:00:00:10 至 00:00:00:25/).waitFor();
  await editor.getByRole("button",{name:"试看选段"}).click();
  await page.waitForFunction(()=>!document.querySelector(".review-edit-video").paused);
  await page.waitForFunction(()=>document.querySelector(".review-edit-video").paused);
  assert.equal(await ruler.getAttribute("aria-valuenow"),"24");
  await editor.getByRole("button",{name:"删除选段"}).click();
  await editor.getByText("2 段 · 1.5 秒 · 30 fps",{exact:true}).waitFor();
  assert.equal(await timeline.getByRole("button",{name:/定位第 15 帧批注/}).count(),0);
  await timeline.getByRole("button",{name:/定位第 30 帧批注/}).click();
  assert.equal(await ruler.getAttribute("aria-valuenow"),"30");
  assert.equal(await timeline.getByRole("button",{name:"定位场景 原始场景",exact:true}).count(),2);
  assert.equal(await timeline.locator(".review-batch-track button").count(),2);
  await editor.getByRole("button",{name:"撤销"}).click();
  await editor.getByText("1 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await select(25,10,60);
  await editor.getByRole("button",{name:"删除选段"}).click();
  await select(5,20,45);
  await editor.getByRole("button",{name:"更多",exact:true}).click();
  await editor.getByRole("button",{name:"替换选段",exact:true}).click();
  await editor.locator("input[type=file]").setInputFiles(insert);
  await editor.getByText("3 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await timeline.getByRole("button",{name:"定位场景 added.webm",exact:true}).waitFor();
  await editor.getByRole("button",{name:"播放剪辑预览"}).click();
  await page.waitForFunction(() => document.querySelector(".review-edit-preview video")?.currentSrc.startsWith("blob:"));
  await page.waitForFunction(() => document.querySelector(".review-edit-preview video")?.currentSrc.endsWith("original.mp4"));
  await page.waitForFunction(() => document.querySelector(".review-edit-preview video")?.paused);
  const decodedPreview=[];
  for(const frame of [6,11,16,21,26,31]) {
    await select(frame,frame,60);
    await page.waitForFunction(time=>{
      const v=document.querySelector(".review-edit-preview video");
      return v?.currentSrc.startsWith("blob:") && !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-time)<.001;
    },(frame-5)/30);
    const light=await video.evaluate(v=>{
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=1;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(v,0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[0];
    });
    decodedPreview.push({frame,light});
  }
  await page.screenshot({path:resolve(fixture,"cut-editor.png")});
  await editor.getByRole("button",{name:"另存剪辑版"}).click();
  const link=editor.getByRole("link",{name:/打开剪辑版/});
  await link.waitFor();
  const saved=Number(new URL(await link.getAttribute("href"),base).searchParams.get("run"));
  assert.notEqual(saved,run);
  await link.click();
  await page.getByRole("link",{name:"打开原片"}).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("video")].some(v=>v.currentSrc.endsWith("/cut.mp4") && v.readyState>=1));
  const revised=(await call("listRuns",{run_id:saved})).runs[0];
  const pack=JSON.parse(revised.task_pack_json);
  assert.deepEqual(pack.scenes.map(item=>item.dur),[5,30,25]);
  assert.deepEqual(pack.review_edit.clips.map(item=>[item.start,item.end]),[[0,5],[0,30],[35,60]]);
  assert.deepEqual(pack.review_edit.origin,{run_id:run,batch_id:batch,ref});
  assert.equal(revised.batches[0].outputs.length,1);
  const exported=resolve(fixture,revised.batches[0].outputs[0].ref);
  const pixels=execFileSync(mediaTool("ffmpeg"),["-v","error","-i",exported,"-vf","crop=2:2","-pix_fmt","rgb24","-f","rawvideo","pipe:1"]);
  for(const {frame,light} of decodedPreview) {
    assert.ok(Math.abs(pixels[frame*12]-light)<=3,`preview and MP4 disagree at ${frame}: ${light}/${pixels[frame*12]}`);
  }

  assert.deepEqual((await call("listRuns",{run_id:run})).runs[0],originalRun);
  await page.getByRole("link",{name:"打开原片"}).click();
  await page.waitForFunction(() => [...document.querySelectorAll("video")].some(v=>v.currentSrc.endsWith("/original.mp4") && v.readyState>=1));
  await scissors.click();
  await editor.getByText("1 段 · 2 秒 · 30 fps",{exact:true}).waitFor();
  await select(20,35,60);
  await ruler.press("Escape");
  assert.equal(await timeline.locator(".cut-grip").count(),0);
  await select(20,20,60);
  await ruler.press("i");
  await ruler.press("o");
  await editor.getByText(/已选 00:00:00:20 至 00:00:00:21/).waitFor();
  await editor.getByRole("button",{name:"只保留选段"}).click();
  assert.equal(await ruler.getAttribute("aria-valuemax"),"1");
  page.once("dialog",dialog=>dialog.dismiss());
  await scissors.click();
  assert.ok(await editor.isVisible());
  await editor.getByRole("button",{name:"撤销"}).click();
  await scissors.click();
  await ruler.press("Home");
  assert.equal(await ruler.getAttribute("aria-valuenow"),"0");
  assert.equal(await ruler.getAttribute("aria-valuemax"),"59");
  assert.equal(await ruler.locator(".review-edit-selection").count(),0);
  await timeline.getByRole("button",{name:/定位第 15 帧批注/}).waitFor();
  assert.deepEqual(errors,[]);
  await call("addRunBatch",{run_id:run,note:"回应画面批注",responds_to:[note.id],
    response_versions:{[note.id]:note.req_version},full_timeline:true,outputs:[{label:"对照",ref:"deliverables/newer.mp4"}]});
  const compared=inspect();
  assert.ok(compared.comparison,compared.comparison_error);
  assert.deepEqual(compared.revised.frames,compared.original.frames);
  assert.equal(readFileSync(compared.comparison,"utf8").match(/<img /g).length,26);
  console.log(JSON.stringify({passed:["按批注取帧与同帧对照","手柄拖动、单帧微调、选段试看和退出保护","原时间标尺拖选、单击、缩放和键盘定位","场景、批次和批注映射","分割和删段撤销","跨两个片段替换","原播放器跨素材预览","24→30 fps 六处预览与导出同帧","另存剪辑版","回到原批次和原时间轴"],fixture}));
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  service.kill();
}
