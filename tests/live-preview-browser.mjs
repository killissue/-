import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";

const fixture=testDir("live-preview");
const port=18779,base="http://127.0.0.1:"+port;
const dir=resolve(fixture,"deliverables");
await mkdir(dir);
const bun=process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe");
const server=spawn(bun,["runtime/server.ts"],{windowsHide:true,env:{...process.env,DIRECTOR_PORT:String(port),
  DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:dir}});
let log="",browser;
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
    if(await fetch(base+"/api/health").then(res=>res.ok).catch(()=>false)) break;
    assert.ok(i!==200,log);
    await new Promise(r=>setTimeout(r,200));
  }
  const {id:project_id}=await call("createProject",{name:"局部试演验收",script:"",goal:""});
  await call("upsertScene",{project_id,title:"单镜头",slug:"original",dur_frames:60,intent:"复查画面"});
  const {id:run_id}=await call("createRun",{project_id});
  const exe=process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{channel:"msedge"})});
  const page=await browser.newPage({viewport:{width:1400,height:1000}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(!r.ok()&&r.url().includes("/api/")) console.log(r.url(),r.status());});
  page.setDefaultTimeout(15000);
  const button=name=>page.getByRole("button",{name,exact:true});
  const input=(name)=>page.getByLabel(name,{exact:true});

  const png=el=>el.evaluate(canvas=>canvas.toDataURL());
  const goto=async()=>{
    await page.goto(base+"/?module=runs&run="+run_id,{waitUntil:"domcontentloaded"});
    const layout=input("审片布局");
    await layout.waitFor();
    assert.equal(await button("局部试演").count(),0);
    return layout;
  };
  try {
    const layout=await goto();
    assert.equal(await layout.locator("option[value=changes]").count(),0);
    assert.equal((await call("listRuns",{run_id})).runs[0].batches.length,0);
    await call("claimRun",{id:run_id,claimed_by:"local"});
    await call("startRun",{id:run_id});
    for(const color of ["navy","orange"]) {
      const name=color+".mp4";
      await runFfmpeg(["-v","error","-f","lavfi","-i","color=c="+color+":s=160x90:r=30:d=2","-c:v","libx264",resolve(dir,name)]);
      await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:color,ref:"deliverables/"+name}]});
    }

    await goto();
    await layout.selectOption("changes");
    const region=page.getByRole("region",{name:"修改前后对照"});
    await region.waitFor();
    assert.equal(await page.getByRole("dialog",{name:"局部试演"}).count(),0);
    await page.waitForFunction(()=>[...document.querySelectorAll(".lp-pair canvas")].filter(c=>c.width===512).length===2);
    assert.notEqual(await png(input("基准取帧")),await png(input("当前取帧")));
    await region.getByRole("button",{name:"半速"}).click();
    await region.getByRole("button",{name:"循环播放"}).click();
    await page.waitForFunction(()=>Number(document.querySelector(".lp-scrub").value)>0);
    await region.getByRole("button",{name:"暂停循环"}).click();
    await region.getByRole("button",{name:"片段盲评"}).click();
    const trial=page.getByRole("dialog",{name:"片段盲评"});
    await trial.locator("canvas").first().waitFor();
    assert.equal(await trial.getByText(/修改前 ·|修改后 ·/).count(),0);
    await trial.getByText("A 更好").click();
    await trial.getByText(/已记录/).waitFor({timeout:4000}).catch(async e=>{console.error(await trial.innerText());throw e;});
    const [recorded]=(await call("listCreativeTrials",{project_id})).items;
    assert.equal(recorded.clip.run_id,run_id);
    assert.equal(recorded.factor,"version");
    await trial.getByText("关闭").click();
    await input("起帧").fill("8");
    await input("末帧").fill("16");
    await button("应用区间").click();
    await page.waitForFunction(()=>document.querySelector(".lp-scrub")?.max==="16");
    await page.setViewportSize({width:390,height:844});
    assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await button("返回预览").click();
    await region.waitFor({state:"detached"});
    await page.setViewportSize({width:1400,height:1000});
    await layout.selectOption("changes");
    await region.waitFor();
    await page.keyboard.press("Escape");
    await region.waitFor({state:"detached"});
    assert.equal((await call("listRuns",{run_id})).runs[0].batches.length,2);
    assert.deepEqual(errors,[]);
    console.log("PASS: conditional inline comparison, MP4, loop, range, mobile, escape and preserved batches");
  } catch(error) {
    console.error(log,errors,await page.locator("body").innerText().then(s=>s.slice(-900)));
    if(process.env.DIRECTOR_LIVE_SHOT) await page.screenshot({path:process.env.DIRECTOR_LIVE_SHOT+".failure.png"});
    throw error;
  }
} finally {await browser?.close();server.kill();}
