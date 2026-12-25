// npm run build && node tests/wind-shot-revisions-e2e.mjs
// Real Forma service, native wind pose loader, trusted Canvas browser and managed MP4.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {testDir} from "../scripts/lib/test-work.mjs";
import {chromium} from "playwright";
import {renderBrowser} from "../scripts/lib/media-tools.mjs";
import {verifyVideoOutput} from "../scripts/lib/video-output.mjs";

const dir=testDir("wind-title-revisions"),port="18861",url="http://127.0.0.1:"+port;
const out=process.env.DIRECTOR_WIND_TEST_OUTPUT||resolve(dir,"evidence");
await mkdir(out,{recursive:true});
let server,browser;
async function stop(){
  if(server&&server.exitCode===null&&server.signalCode===null){
    const closed=once(server,"close");server.kill();await closed;
  }
}
async function start(name) {
  const data=resolve(dir,name);
  await mkdir(data,{recursive:true});
  server=spawn(process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],
    {stdio:"inherit",env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:data,DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables"),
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
async function ready(job_id){
  for(let i=0;i<600;i++){
    const data=await call("getShotTrial",{job_id});
    if(data.status==="failed")throw Error(data.error);
    if(data.status==="ready")return data;
    await sleep(200);
  }
  throw Error("等待试演超时");
}
async function titleCheck(shot,label){
  const info=await call("listShotControls",shot);
  assert.equal(info.title,label);
  const args={...shot,object_id:"glyphs",control:"wind",intent:"加大风力，只调标题",expected_revision:info.revision,timebase:"scene",
    fps:30,span:[0,60],variants:[1.3],preserve:["background","camera"],target:"video"};
  const plan=await call("planShotChange",args);
  assert.equal(plan.status,"checked",JSON.stringify(plan));
  assert.equal(plan.preview.title,label);
  assert.deepEqual(plan.effect_span,[1,145]);assert.deepEqual(plan.unverified_spans,[[60,145]]);
  const request={execution:plan.execution,request_key:randomUUID()};
  const begin=performance.now(),{job_id}=await call("runShotTrials",request);
  const result=await ready(job_id);
  assert.equal(result.completed.length,1);
  const evidence=result.completed[0];
  // Frame 0 is identical in the native pose evaluator; before/after pixels
  // become observably different after entry. This is verified pre-encode.
  assert.ok(evidence.first>0&&evidence.changed_frames>0&&evidence.changed_frames<60,JSON.stringify(evidence));
  assert.equal(evidence.last,59);
  const media=await call("getShotTrial",{job_id,trial:1});
  const file=resolve(out,label+".mp4");
  await writeFile(file,Buffer.from(media.video,"base64"));
  const decoded=await verifyVideoOutput(file,{fps:30,frames:60,width:560,height:498});
  const summary={title:label,source_hash:info.source_hash,elapsed_ms:Math.round(performance.now()-begin),evidence,decoded};
  console.log("verified wind trial",summary);
  return {info,plan,job_id,evidence,summary};
}
try {
  await mkdir(resolve(dir,"deliverables"));
  await start("original");
  const {id:project_id}=await call("createProject",{goal:"风吹立体字的真实局部试改",keyword_hints:false});
  await call("upsertScene",{project_id,slug:"heading",title:"标题",intent:"风吹标题",dur_frames:145});
  const bind=async title=>{
    const {id:run_id}=await call("createRun",{project_id,keyword_hints:false,
      shot_bindings:[{scene_id:"heading",adapter:"wind-title",...(title&&{title})}]});
    return {run_id,scene_id:"heading"};
  };
  const original=await bind(),custom=await bind("星海漫游");
  const a=await titleCheck(original,"风吹立体字"),b=await titleCheck(custom,"星海漫游");
  assert.equal(a.info.source_hash,b.info.source_hash);
  assert.notEqual(a.info.revision,b.info.revision);
  assert.notEqual(a.evidence.media_hash,b.evidence.media_hash);
  const read=()=>call("listShotControls",custom);
  const frozen=async()=>JSON.stringify((await call("listRuns",{run_id:custom.run_id})).runs[0]);
  const before=await frozen(), actor={...custom,actor:"user",reason:"标题风力对照后选择"};
  const tiny=await call("planShotChange",{...b.plan.execution.shot_change,span:[1,2]});
  const tinyJob=await call("runShotTrials",{execution:tiny.execution,request_key:randomUUID()});
  const tinyResult=await ready(tinyJob.job_id);
  assert.equal(tinyResult.completed[0].changed_frames,0);
  await assert.rejects(call("adoptShotTrial",{...actor,expected_revision:b.info.revision,job_id:tinyJob.job_id,trial:1,
    media_hash:tinyResult.completed[0].media_hash,request_key:randomUUID()}),/未观察到/);
  assert.equal((await read()).sequence,0);
  const pick={...actor,expected_revision:b.info.revision,job_id:b.job_id,trial:1,media_hash:b.evidence.media_hash,request_key:randomUUID()};
  await assert.rejects(call("adoptShotTrial",{...pick,media_hash:"0".repeat(64)}),/原件/);
  const chosen=await call("adoptShotTrial",pick);
  assert.equal(chosen.title,"星海漫游");
  assert.equal(chosen.sequence,1);
  assert.deepEqual(chosen.evidence.unverified_spans,[[60,145]]);
  assert.equal((await read()).controls[0].value,1.3);
  assert.deepEqual(await call("adoptShotTrial",pick),chosen);
  const undone=await call("restoreShotRevision",{...actor,expected_revision:chosen.revision,restore_sequence:0,request_key:randomUUID()});
  assert.equal(undone.title,"星海漫游");assert.equal((await read()).controls[0].value,.85);
  const restored=await call("restoreShotRevision",{...actor,expected_revision:undone.revision,restore_sequence:1,request_key:randomUUID()});
  assert.equal(restored.title,"星海漫游");assert.equal((await read()).controls[0].value,1.3);
  assert.equal(await frozen(),before);
  const {json}=await call("exportAll",{include_logs:false});
  await stop();await start("restored");
  const bad=JSON.parse(json);
  const record=JSON.parse(bad.shotRevisions[0].recordJson);
  record.title="其他标题";
  bad.shotRevisions[0].recordJson=JSON.stringify(record);
  await assert.rejects(call("importAll",{json:JSON.stringify(bad)}),/校验/);
  await call("importAll",{json});
  assert.equal((await read()).title,"星海漫游");
  assert.equal((await read()).revision,restored.revision);
  const archive=await call("listShotRevisions",{...custom,evidence_sequence:1});
  assert.equal(archive.items.length,3);
  assert.equal(archive.media_hash,pick.media_hash);
  assert.ok(archive.items.every(item=>item.title==="星海漫游"));
  const file=resolve(out,"restored-custom.mp4");
  await writeFile(file,Buffer.from(archive.video,"base64"));
  await verifyVideoOutput(file,{fps:30,frames:60,width:560,height:498});
  const browserErrors=[];
  browser=await chromium.launch({headless:true,executablePath:renderBrowser()});
  const page=await browser.newPage({viewport:{width:1400,height:1000}});
  page.setDefaultTimeout(20000);page.on("pageerror",e=>browserErrors.push(e.message));
  await page.goto(url+"/?module=runs&run="+custom.run_id);
  const panel=page.getByRole("region",{name:"试改镜头对象"});
  await page.getByLabel("审片布局",{exact:true}).selectOption("shot");
  await panel.getByText("冻结标题：星海漫游",{exact:true}).waitFor();
  await panel.getByText("生成对照").click();
  const left=panel.getByLabel("试改基准"),right=panel.getByLabel("试改候选"),slider=panel.getByLabel("对照帧");
  await right.waitFor();
  await slider.fill("32");
  const png=canvas=>canvas.evaluate(el=>el.toDataURL());
  await page.waitForFunction(()=>[...document.querySelectorAll("canvas")].filter(c=>c.getAttribute("data-frame")==="32").length>=2);
  const base=await png(left),candidate=await png(right);
  assert.notEqual(base,candidate);
  await panel.getByText("上一帧").click();
  await panel.getByText("下一帧").click();
  assert.equal(await png(left),base);assert.equal(await png(right),candidate);
  await page.screenshot({path:resolve(out,"browser-wind-title.png")});
  await panel.getByText("调整试演区间").click();
  await panel.getByLabel("起帧",{exact:true}).fill("60");
  await panel.getByLabel("末帧",{exact:true}).fill("144");
  await panel.getByText("应用区间").click();
  const lateResponse=page.waitForResponse(r=>r.url().endsWith("/actions")&&r.request().postDataJSON()?.action==="planShotChange");
  await panel.getByText("生成对照").click();
  const late=(await (await lateResponse).json()).data;
  assert.deepEqual(late.unverified_spans,[[1,60]]);
  assert.deepEqual([late.preview.start,late.preview.end],[60,145]);
  await right.waitFor();
  assert.equal(await slider.getAttribute("min"),"60");
  assert.equal(await slider.getAttribute("max"),"144");
  await slider.fill("90");
  await page.waitForFunction(()=>[...document.querySelectorAll("canvas")].filter(c=>c.getAttribute("data-frame")==="90").length>=2);
  assert.notEqual(await png(left),await png(right));
  await panel.getByText("调整试演区间").click();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(browserErrors,[]);
  await writeFile(resolve(out,"report.json"),JSON.stringify({reference:a.summary,transfer:b.summary,
    record:chosen,undo:undone.sequence,restore:restored.sequence,backupRestored:true,browser:true},null,2));
  console.log("PASS: two real titles, source/plan/parameter binding, verified 60-frame MP4s, adoption, undo and restore, backup original, source-checked desktop and mobile preview");
} finally {await browser?.close();await stop();}
