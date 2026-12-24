// npm run build && node tests/shot-controls-browser.mjs
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";
import { renderBrowser } from "../scripts/lib/media-tools.mjs";
import { testDir } from "../scripts/lib/test-work.mjs";

const dir=testDir("shot-controls");
const url="http://127.0.0.1:18857";
const output=process.env.DIRECTOR_SHOT_TEST_OUTPUT||resolve(dir,"trials");
const env={...process.env,DIRECTOR_PORT:"18857",DIRECTOR_URL:url,DIRECTOR_SHOT_CONTROLS:"1",
  DIRECTOR_DATA_DIR:resolve(dir,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables")};
await mkdir(env.DIRECTOR_DELIVERABLES_DIR);
const server=spawn(env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{env,stdio:"inherit"});
let browser;
async function call(action,args) {
  const r=await fetch(url+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const result=await r.json();
  assert.ok(result.ok,action+" "+result.error);
  return result.data;
}
try {
  for(let i=0;i<200;i++){
    if(await fetch(url+"/api/health").then(r=>r.ok).catch(()=>false))break;
    assert.equal(server.exitCode,null);
    await new Promise(done=>setTimeout(done,150));
  }
  const {id:project_id}=await call("createProject",{name:"风与根",goal:"扬尘范围再大一点，人物和镜头别动",script:""});
  for(const [slug,title,dur_frames] of [["intro","开场",45],["cover","落罩",60]])
    await call("upsertScene",{project_id,slug,title,dur_frames,intent:"玻璃罩落地扬尘"});
  const {id:video}=await call("createRun",{project_id});
  await call("claimRun",{id:video,claimed_by:"local"});
  await call("startRun",{id:video});
  await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=navy:s=160x90:r=30:d=3.5","-c:v","libx264",resolve(env.DIRECTOR_DELIVERABLES_DIR,"only.mp4")]);
  await call("addRunBatch",{run_id:video,full_timeline:true,outputs:[{label:"参考片",ref:"deliverables/only.mp4"}]});
  assert.equal((await call("getRunFocus",{run_id:video,scene_id:"cover"})).editability.status,"unbound");
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[{scene_id:"cover",adapter:"shelter"}]});
  const shot={run_id,scene_id:"cover"};
  const focus=await call("getRunFocus",shot);
  const controls=await call(focus.editability.next,{...shot,object_id:"dust"});
  const plan=await call(controls.next,{...shot,object_id:"dust",control:"impact",intent:"扬尘范围再大一点",
    timebase:"scene",fps:30,expected_revision:controls.revision,span:[0,60],variants:[.3,.7,1.5],
    preserve:["actor","camera","glass"],target:"video"});
  assert.equal(plan.status,"checked",JSON.stringify(plan));
  console.log("response bytes",[focus,controls,plan].map(x=>Buffer.byteLength(JSON.stringify(x))));
  browser=await chromium.launch({headless:true,executablePath:renderBrowser()});
  const page=await browser.newPage({viewport:{width:1400,height:1000}});
  page.setDefaultTimeout(13000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(url+"/?module=runs&run="+run_id);
  const region=page.getByRole("region",{name:"试改镜头对象"});
  try {
    await page.getByLabel("审片布局",{exact:true}).selectOption("shot");
    await region.getByText("生成对照").click();
    const a=region.getByLabel("试改基准"), b=region.getByLabel("试改候选");
    await b.waitFor();
    const png=canvas=>canvas.evaluate(c=>c.toDataURL());
    const first=await png(a),trial=await png(b);
    assert.notEqual(first,trial);
    for(const label of ["候选 2 · 0.7","候选 3 · 1.5"]){
      await region.getByText(label).click();
      assert.equal(first,await png(a));
      assert.notEqual(trial,await png(b));
      assert.equal(await a.getAttribute("data-frame"),await b.getAttribute("data-frame"));
    }
    await region.getByText("上一帧").click();
    await region.getByText("下一帧").click();
    assert.equal(first,await png(a));
    await page.setViewportSize({width:390,height:844});
    assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await region.getByText("返回预览").click();
    await region.waitFor({state:"detached"});
    assert.deepEqual(errors,[]);
    console.log("desktop, synced candidates, seek, mobile and discard passed");
  } catch(e) {
    console.error(errors,(await page.locator("body").innerText()).slice(-1000));
    throw e;
  }
  await browser.close();
  const spec=resolve(dir,"plan.json");
  const render=()=>promisify(execFile)(process.execPath,["scripts/live-preview.mjs",spec,output],{env,timeout:180000});
  await writeFile(spec,JSON.stringify({...plan.execution,plan_hash:"0".repeat(64)}));
  await assert.rejects(render(),/重新预检/);
  await writeFile(spec,JSON.stringify(plan.execution));
  const start=performance.now();
  await render();
  const report=JSON.parse(await readFile(resolve(output,"report.json"),"utf8"));
  assert.equal(report.reports.length,3);
  assert.deepEqual(report.global_span,[45,105]);
  for(const r of report.reports){
    assert.equal(r.media.frames,60);
    assert.deepEqual([r.difference.first,r.difference.last,r.difference.frames],[25,40,16]);
    assert.ok(r.difference.repeat_seek.identical);
  }
  assert.deepEqual((await call("listRuns",{run_id})).runs[0].batches,[]);
  console.log("CLI ms",Math.round(performance.now()-start),"draws",report.reports.map(r=>r.drawn_frames));
} finally {
  await browser?.close();
  server.kill();
}
