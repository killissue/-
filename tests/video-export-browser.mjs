import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";
import { runFfmpeg, mediaTool } from "../scripts/lib/video-output.mjs";

const fixture=testDir("video-export"),port=18864,base="http://127.0.0.1:"+port;
const dir=resolve(fixture,"deliverables"),original=resolve(dir,"test.mp4");
await mkdir(dir);
const bun=process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe");
const server=spawn(bun,["runtime/server.ts"],{windowsHide:true,env:{...process.env,DIRECTOR_PORT:String(port),
  DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:dir}});
let log="",browser,page;
server.stderr.on("data",data=>log+=data);
server.stdout.on("data",data=>log+=data);
async function call(action,args) {
  const reply=await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const result=await reply.json();
  assert.ok(result.ok,action+" "+result.error);
  return result.data;
}
try {
  for(let i=0;i<=200;i++){
    const health=await fetch(base+"/api/health").then(res=>res.json()).catch(()=>null);
    if(health){assert.equal(health.pid,server.pid);break;}
    assert.ok(i!==200,log);
    await new Promise(r=>setTimeout(r,200));
  }
  await runFfmpeg(["-v","error","-f","lavfi","-i","testsrc2=s=3840x2160:r=24:d=1",
    "-f","lavfi","-i","sine=d=1","-c:v","libx264","-pix_fmt","yuv420p","-threads","3","-preset","ultrafast","-c:a","aac",original]);
  const bytes=await readFile(original);
  const {id:project_id}=await call("createProject",{name:"多品质导出测试",script:"",goal:""});
  await call("upsertScene",{project_id,title:"原片",slug:"source",dur_frames:30,intent:"测试"});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"local"});
  await call("startRun",{id:run_id});
  await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"4K 测试片",ref:"deliverables/test.mp4"}]});
  const exe=process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{channel:"msedge"})});
  page=await browser.newPage({viewport:{width:910,height:686}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",async r=>{if(!r.ok()&&r.url().includes("video-export"))console.log((await r.text()).slice(-400));});
  page.setDefaultTimeout(20000);
  await page.goto(base+"/?module=runs&run="+run_id);
  await page.locator(".workbench-topbar").getByRole("button",{name:"导出视频",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"导出视频"});
  const button=name=>dialog.getByRole("button",{name,exact:true});
  async function download(name,path){
    const pending=page.waitForEvent("download");
    await dialog.getByRole("link",{name,exact:true}).click();
    const file=await pending;
    await file.saveAs(path);
    assert.equal(await file.failure(),null);
  }
  const copy=resolve(fixture,"copy.mp4");
  await download("下载原片",copy);
  assert.ok(bytes.equals(await readFile(copy)));
  const radio=q=>dialog.locator('input[value="'+q+'"]');
  await radio("2160p").check();
  await button("开始导出").click();
  await button("取消导出").click();
  await dialog.getByText("已取消",{exact:true}).waitFor();
  console.log("PASS original + cancellation",bytes.length);
  await page.setViewportSize({width:390,height:670});
  if(process.env.DIRECTOR_VIDEO_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_VIDEO_PROOF,"quality.png")});
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().bottom<=innerHeight));
  for(const [w,h] of [[854,480],[1280,720],[1920,1080],[2560,1440],[3840,2160]]) {
    await radio(h+"p").check();
    await button("开始导出").click();
    const path=resolve(fixture,h+".mp4");
    await download("下载 MP4",path);
    const info=JSON.parse(execFileSync(mediaTool("ffprobe"),["-v","error","-of","json","-show_streams",path],{encoding:"utf8",windowsHide:true}));
    const [v,a]=info.streams;
    assert.deepEqual([v.width,v.height,v.codec_name,v.avg_frame_rate,Number(v.nb_frames),a.codec_name],[w,h,"h264","24/1",24,"aac"]);
    assert.ok(Math.abs(Number(a.duration)-1)<.05);
    console.log("PASS",w,h,(await stat(path)).size,"bytes 24fps H.264 AAC");
  }
  assert.ok(bytes.equals(await readFile(original)));
  assert.equal((await call("listRuns",{run_id})).runs[0].batches.length,1);
  await button("关闭").click();
  await runFfmpeg(["-v","error","-f","lavfi","-i","color=s=360x640:r=30:d=1","-c:v","libx264",resolve(dir,"silent.mp4")]);
  const ref="deliverables/silent.mp4";
  await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"无声竖屏",ref}]});
  const batch=(await call("listRuns",{run_id})).runs[0].batches.find(b=>b.outputs.some(o=>o.ref===ref));
  async function request(body) {
    const response=await fetch(base+"/api/video-export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const result=await response.json();
    assert.ok(result.ok,result.error);
    return result.data;
  }
  let job=await request({op:"start",quality:"2160p",run_id,source:{batch_id:batch.id,ref}});
  for(let n=0;n<100&&job.state==="working";n++){
    await new Promise(r=>setTimeout(r,120));
    job=await request({op:"status",id:job.id});
  }
  assert.deepEqual([job.state,job.width,job.height],["ready",360,640]);
  const response=await fetch(base+"/api/video-export/"+job.id+".mp4",{headers:{Range:"bytes=0-7"}});
  assert.equal(response.status,206);
  assert.equal((await response.arrayBuffer()).byteLength,8);
  console.log("PASS silent portrait no upscale + partial download");
  assert.deepEqual(errors,[]);
  console.log("PASS unchanged source and batch",fixture);
} catch(error) {
  console.log(log.slice(-350),await page?.locator("dialog[open]").allTextContents());
  throw error;
} finally {await browser?.close();server.kill();}
