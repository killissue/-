// Start a real local service, discard its entire data directory, and restore solely from JSON.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { testDir } from "../scripts/lib/test-work.mjs";
import { chromium } from "playwright";
import { renderBrowser } from "../scripts/lib/media-tools.mjs";
import { verifyVideoOutput } from "../scripts/lib/video-output.mjs";

const dir=testDir("shot-revisions"),url="http://127.0.0.1:18858";
let server;
async function stop(){
  if(server&&server.exitCode===null&&server.signalCode===null){
    const closed=once(server,"close");server.kill();await closed;
  }
}
async function start(name){
  const data=resolve(dir,name);
  await mkdir(data,{recursive:true});
  server=spawn(process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{stdio:"inherit",
    env:{...process.env,DIRECTOR_PORT:"18858",DIRECTOR_DATA_DIR:data,DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables"),
      DIRECTOR_SHOT_CONTROLS:"1",DIRECTOR_SHOT_ADOPTION:"1"}});
  for(let i=0;i<150;i++){
    assert.equal(server.exitCode,null);
    const health=await fetch(url+"/api/health").then(r=>r.json()).catch(()=>null);
    if(health?.database===resolve(data,"app.db"))return;
    await sleep(150);
  }
  throw Error("服务未启动");
}
async function call(action,args){
  const response=await fetch(url+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const result=await response.json();
  if(!result.ok)throw Error(action+" "+result.error);
  return result.data;
}
async function poll(job_id,until){
  for(let i=0;i<600;i++){
    const data=await call("getShotTrial",{job_id});
    if(data.status==="failed")throw Error(data.error);
    if(until(data))return data;
    await sleep(200);
  }
  throw Error("等待试演超时");
}
try {
  await mkdir(resolve(dir,"deliverables"));
  await start("original");
  const {id:project_id}=await call("createProject",{name:"试演恢复",goal:"验证采用与撤销",script:""});
  await call("upsertScene",{project_id,slug:"cover",title:"落罩",intent:"扬尘",dur_frames:60});
  const {id:run_id}=await call("createRun",{project_id,shot_bindings:[{scene_id:"cover",adapter:"shelter"}]});
  const shot={run_id,scene_id:"cover"};
  const read=()=>call("listShotControls",shot);
  const {revision}=await read();
  const frozen=async()=>JSON.stringify((await call("listRuns",{run_id})).runs[0]);
  const before=await frozen();
  const args={...shot,object_id:"dust",control:"impact",intent:"扬尘更明显",expected_revision:revision,timebase:"scene",
    fps:30,span:[0,60],variants:[.7,1.5],preserve:["camera","actor"],target:"video"};
  const plan=await call("planShotChange",args);
  assert.equal(plan.status,"checked",JSON.stringify(plan));
  const input=resolve(dir,"trial-input.json");
  await writeFile(input,JSON.stringify(args));
  const submit={execution:plan.execution,request_key:plan.execution.plan_hash.slice(0,32)};
  const {job:{job_id}}=JSON.parse(execFileSync(process.execPath,["scripts/scene-review.mjs","--run",String(run_id),
    "--scene","cover","--trial",input,"--execute"],{encoding:"utf8",env:{...process.env,DIRECTOR_URL:url}}));
  assert.equal((await call("runShotTrials",submit)).job_id,job_id);
  const alt=await call("planShotChange",{...args,variants:[.2]});
  await assert.rejects(call("runShotTrials",{...submit,execution:alt.execution}),/幂等/);
  const cancelled=await call("runShotTrials",{execution:alt.execution,request_key:randomUUID()});
  assert.equal((await call("cancelShotTrial",{job_id:cancelled.job_id})).status,"cancelled");
  const first=await poll(job_id,j=>j.completed.length>0);
  assert.equal(first.completed.length,1);
  await stop();
  await start("original");
  const interrupted=await call("getShotTrial",{job_id});
  assert.equal(interrupted.status,"cancelled");
  assert.equal(interrupted.completed[0].media_hash,first.completed[0].media_hash);
  const discovered=await call("listShotTrials",shot);
  assert.equal(discovered.jobs.find(j=>j.job_id===job_id).request_key,submit.request_key);
  assert.equal((await call("getShotTrial",{job_id,trial:1})).completed[0].media_hash,first.completed[0].media_hash);
  assert.equal((await read()).sequence,0);
  assert.equal((await call("runShotTrials",{...submit,resume:true})).job_id,job_id);
  let ready=await poll(job_id,j=>j.status==="ready");
  await stop();
  // Fault injection only in the isolated test database; do not trust corrupt checkpoints.
  execFileSync(process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe"),["-e",
    'import {Database} from "bun:sqlite"; const d=new Database(process.argv[1]); d.query("UPDATE candidates SET bytes=? WHERE job_id=? AND trial=2").run(new Uint8Array([1,2,3]),process.argv[2]); d.close();',
    resolve(dir,"original","shot-trials.sqlite"),job_id]);
  await start("original");
  assert.equal((await call("getShotTrial",{job_id})).status,"ready");
  await assert.rejects(call("getShotTrial",{job_id,trial:2}),/原件损坏/);
  await call("runShotTrials",{...submit,resume:true});
  ready=await poll(job_id,j=>j.status==="ready");
  assert.equal(ready.completed[0].media_hash,first.completed[0].media_hash);
  assert.equal(ready.completed[0].media_hash,first.completed[0].media_hash);
  assert.equal(ready.completed.length,2);
  const actor={...shot,actor:"user",reason:"保留人物与机位"};
  const pick={...actor,expected_revision:revision,job_id,trial:2,media_hash:ready.completed[1].media_hash,request_key:randomUUID()};
  await assert.rejects(call("adoptShotTrial",{...pick,media_hash:"0".repeat(64)}),/原件/);
  const chosen=await call("adoptShotTrial",pick);
  assert.equal(chosen.sequence,1);
  assert.deepEqual(chosen.evidence.effect_span,[24,41]);
  assert.deepEqual(chosen.evidence.unverified_spans,[]);
  assert.equal((await read()).controls[0].value,1.5);
  assert.deepEqual(await call("adoptShotTrial",pick),chosen);
  await assert.rejects(call("adoptShotTrial",{...pick,reason:"不同请求"}),/幂等/);
  await assert.rejects(call("adoptShotTrial",{...pick,request_key:randomUUID(),trial:1,media_hash:ready.completed[0].media_hash}),/已被修改/);
  await assert.rejects(call("planShotChange",args),/expected_revision/);
  const undo={...actor,expected_revision:chosen.revision,restore_sequence:0,request_key:randomUUID()};
  const race=await Promise.allSettled([call("restoreShotRevision",undo),call("restoreShotRevision",{...undo,request_key:randomUUID()})]);
  assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await read()).controls[0].value,1);
  const restored=await call("restoreShotRevision",{...actor,restore_sequence:1,expected_revision:(await read()).revision,request_key:randomUUID()});
  assert.equal(restored.sequence,3);
  assert.equal((await read()).controls[0].value,1.5);
  assert.equal(before,await frozen());
  const {json}=await call("exportAll",{include_logs:false});
  await stop();
  await rm(resolve(dir,"original"),{recursive:true});
  await start("clean");
  const bad=JSON.parse(json);
  bad.shotRevisions[0].archiveJson="{}";
  await assert.rejects(call("importAll",{json:JSON.stringify(bad)}),/校验/);
  const missing=JSON.parse(json);
  missing.shotRevisions.splice(1,1);
  await assert.rejects(call("importAll",{json:JSON.stringify(missing)}),/不连续/);
  await call("importAll",{json});
  const {editability}=await call("getRunFocus",shot);
  assert.equal(editability.revision,revision);
  assert.equal(editability.working_revision,restored.revision);
  assert.equal((await read()).revision,restored.revision);
  const archive=await call("listShotRevisions",{...shot,evidence_sequence:1});
  assert.equal(archive.items.length,3);
  assert.equal(archive.media_hash,pick.media_hash);
  assert.deepEqual(await call("adoptShotTrial",pick),chosen);
  const video=resolve(dir,"restored.mp4");
  await writeFile(video,Buffer.from(archive.video,"base64"));
  const media=await verifyVideoOutput(video,{fps:30,frames:60,width:432,height:384});
  console.log("PASS cancel, resume, deduplication, stale choice, race, undo, redo, immutable run, backup integrity, clean restore",media);
  const browser=await chromium.launch({headless:true,executablePath:renderBrowser()});
  const errors=[];
  async function review(width,height){
    const page=await browser.newPage({viewport:{width,height}});
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(url+"/?module=runs&run="+run_id);
    await page.getByLabel("审片布局",{exact:true}).selectOption("shot");
    const panel=page.getByRole("region",{name:"试改镜头对象"});
    await panel.getByText("当前修订 3",{exact:true}).waitFor();
    return Object.assign(panel,{ownerPage:page});
  }
  try {
    const desktop=await review(1400,1000),mobile=await review(390,844);
    await desktop.getByText("修订历史与原件").click();
    await desktop.getByText("回看修订 1").click();
    await desktop.locator("video").evaluate(async el=>{
      if(!el.readyState)await new Promise((ok,fail)=>{el.onloadedmetadata=ok;el.onerror=fail;});
      if(el.duration!==2)throw Error("归档视频不能播放");
    });
    await desktop.getByText("修订历史与原件").click();
    for(const panel of [desktop,mobile]){
      await panel.getByText("生成对照").click();
      await panel.getByText("候选 2 · 0.7").click();
    }
    const observer=await review(1280,900);
    await observer.getByText("生成对照").click();
    await observer.getByText("候选 2 · 0.7").click();
    await desktop.getByText("验证候选 2").click();
    await desktop.getByRole("button",{name:"取消验证"}).waitFor();
    await observer.getByText("验证候选 2").click();
    await observer.getByRole("button",{name:"取消验证"}).waitFor();
    // Leaving a viewer must not silently cancel another viewer's durable job.
    await observer.ownerPage.close();
    const choose=desktop.getByRole("button",{name:/采用候选 2/});
    await choose.waitFor({timeout:90000});
    assert.ok(await choose.isDisabled());
    await desktop.getByLabel("选择理由").fill("减少扬尘对前景的遮挡");
    await choose.click();
    await desktop.getByText("当前修订 4",{exact:true}).waitFor();
    await mobile.getByText("载入新版本").waitFor();
    assert.equal(await mobile.getByText("候选 2 · 0.7").getAttribute("aria-pressed"),"true");
    await mobile.getByText("载入新版本").click();
    await mobile.getByText("当前修订 4",{exact:true}).waitFor();
    assert.ok(await mobile.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await mobile.getByText("撤销本次修订").click();
    await mobile.getByText("当前修订 5",{exact:true}).waitFor();
    const overview=await browser.newPage({viewport:{width:1400,height:1000}});
    await overview.goto(url+"/?module=overview&run="+run_id);
    await overview.getByRole("button",{name:"执行记录",exact:true}).click();
    const progress=overview.getByRole("region",{name:"镜头试演进度"});
    await progress.getByText("cover · impact",{exact:true}).first().waitFor();
    await progress.getByText("1 / 1 已核对",{exact:true}).first().waitFor();
    await overview.close();
    assert.equal((await read()).controls[0].value,1.5);
    await call("claimRun",{id:run_id,claimed_by:"fixture"});
    await call("startRun",{id:run_id});
    await call("failRun",{id:run_id,failure_reason:"测试结单后修改保护"});
    const closed=await read();
    assert.equal(closed.can_adopt,false);
    await assert.rejects(call("restoreShotRevision",{...undo,expected_revision:closed.revision,request_key:randomUUID()}),/已结单/);
    assert.equal((await read()).sequence,5);
    assert.deepEqual(errors,[]);
    console.log("PASS archived playback, explicit adoption, live two-window conflict notice and mobile undo");
    // A trial slice verifies only the slice. Adoption changes the entire control
    // map; the real full cold replay must expose later affected pixels.
    const shortRun=await call("createRun",{project_id,shot_bindings:[{scene_id:"cover",adapter:"shelter"}]});
    const shortTarget={run_id:shortRun.id,scene_id:"cover"};
    const shortControls=await call("listShotControls",shortTarget);
    const shortArgs={...args,...shortTarget,expected_revision:shortControls.revision,span:[24,30],variants:[1.5]};
    const shortPlan=await call("planShotChange",shortArgs);
    assert.deepEqual(shortPlan.unverified_spans,[[30,41]]);
    const tiny=await call("runShotTrials",{execution:shortPlan.execution,request_key:randomUUID()});
    const tinyReady=await poll(tiny.job_id,j=>j.status==="ready");
    const adopted=await call("adoptShotTrial",{...actor,...shortTarget,expected_revision:shortControls.revision,
      job_id:tiny.job_id,trial:1,media_hash:tinyReady.completed[0].media_hash,request_key:randomUUID()});
    assert.deepEqual(adopted.evidence.unverified_spans,[[30,41]]);
    const full=await call("planShotChange",{...shortArgs,expected_revision:adopted.revision,span:[0,60],variants:[1]});
    assert.deepEqual(full.unverified_spans,[]);
    const fullJob=await call("runShotTrials",{execution:full.execution,request_key:randomUUID()});
    const checked=await poll(fullJob.job_id,j=>j.status==="ready");
    assert.deepEqual([checked.completed[0].first,checked.completed[0].last,checked.completed[0].changed_frames],[25,40,16]);
    console.log("PASS partial preview adoption preserves unverified influence and full cold replay detects later changes");
  } catch(e) {
    for(const c of browser.contexts())for(const page of c.pages())console.error((await page.locator("body").innerText()).slice(-1200));
    throw e;
  } finally {await browser.close();}
} finally {await stop();}
