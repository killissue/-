// Requires project FFmpeg or FFmpeg/FFprobe on PATH. All writes use an isolated fixture.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { buildRunContext } from "../scripts/run-context.mjs";
const port = process.env.DIRECTOR_REFERENCE_TEST_PORT ?? "18938";
const base = "http://127.0.0.1:" + port;
await mkdir("work",{recursive:true});
const fixture = await mkdtemp(resolve("work/reference-e2e-"));
const dir = resolve(fixture,"deliverables");
await mkdir(dir);
const bun = process.env.DIRECTOR_TEST_BUN ?? resolve("node_modules/bun/bin/bun.exe");
const service = spawn(bun, ["runtime/server.ts"], { env: { ...process.env, DIRECTOR_PORT:port, DIRECTOR_DATA_DIR:resolve(fixture,"data"), DIRECTOR_DELIVERABLES_DIR:dir }, stdio:["ignore","pipe","pipe"] });
let logs = "";
service.stdout.on("data", data => logs += data);
service.stderr.on("data", data => logs += data);
const exited = new Promise(done => service.once("close", done));
const request = async (endpoint, data, success = true) => {
  const result = await (await fetch(base+endpoint,{ method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(data) })).json();
  assert.equal(result.ok, success, result.error);
  return success ? result.data : result.error;
};
const call = (action, args, success) => request("/actions", { action, args }, success);
const ff = (...args) => execFileSync(process.env.DIRECTOR_FFMPEG || "ffmpeg", ["-v","error",...args], {timeout:20000, maxBuffer:8_000_000});
const width=160, height=96, fps=25, frames=88;
const size=width*height*3;
async function createMeasuredVideo(name, broken=false) {
  const path=resolve(dir,name+".mp4");
  const sequence=Buffer.alloc(size*frames);
  for (let frame=0;frame<frames;frame++) {
    const grow=Math.min(1,Math.max(0,(frame-10)/(broken ? 14:8)));
    const body=Math.round(45+(broken ? 37:61)*grow);
    for(let y=28;y<60;y++) for(let x=20;x<20+(frame<58?body:45);x++){
      const at=frame*size+(y*width+x)*3;
      sequence[at]=230;sequence[at+1]=230;sequence[at+2]=230;
    }
    const position=broken && frame>=58 ? frame-58 : frame;
    for(let x=10;x<10+position;x++) {
      const at=frame*size+(82*width+x)*3;
      sequence[at+1]=238;
    }
  }
  execFileSync(process.env.DIRECTOR_FFMPEG || "ffmpeg",["-v","error","-f","rawvideo","-pix_fmt","rgb24","-s",width+"x"+height,"-framerate",String(fps),
    "-i","pipe:0","-c:v","libx264rgb","-crf","0","-threads","2",path],{input:sequence,timeout:20000});
  const captured=ff("-i",path,"-f","rawvideo","-pix_fmt","rgb24","pipe:1");
  const count=(frame,y,channel)=>Array.from({length:width},(_,x)=>captured[frame*size+(y*width+x)*3+channel]).filter(value=>value>140).length;
  const widths=Array.from({length:40},(_,i)=>count(i,44,0));
  const start=widths.findIndex(value=>value>widths[0]);
  const settled=widths.indexOf(Math.max(...widths));
  return { ref:"deliverables/"+name+".mp4", sha256:createHash("sha256").update(await readFile(path)).digest("hex"),samples:{
    opening:{ start_ms:start*40,settled_ms:settled*40 },expanded:{ at_ms:settled*40,width_px:widths[settled],canvas_width_px:width },
    playback:{ before:{at_ms:54*40,position_ms:count(54,82,1)*40},after:{at_ms:67*40,position_ms:count(67,82,1)*40} },
  }};
}
let passed=false, browser;
try {
  for(let i=0;i<100;i++){
    if ((await fetch(base+"/api/health").then(res=>res.json()).catch(()=>null))?.pid===service.pid) break;
    if(i===99 || service.exitCode!==null) throw new Error(logs);
    await wait(100);
  }
  const reference=await createMeasuredVideo("reference");
  const good=await createMeasuredVideo("good");
  const wrong=await createMeasuredVideo("wrong",true);
  const unknown=await createMeasuredVideo("unknown");
  const {id:project}=await call("createProject",{name:"从参考到验收",goal:"量化三条动作目标",script:""});
  const scene=await call("upsertScene",{project_id:project,slug:"unfold",title:"展开与收起",intent:"核对动效原件",dur_frames:105,style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[],carry:{in:"暗场",out:"收束",hold_frames:5}});
  await call("upsertScene",{project_id:project,id:scene.id,carry:{performance_handoff:false}});
  assert.deepEqual((await call("listScenes",{project_id:project})).scenes[0].carry,{in:"暗场",out:"收束",hold_frames:5});
  const start=async()=>{
    const {id}=await call("createRun",{project_id:project}); await call("claimRun",{id,claimed_by:"reference-test"}); await call("startRun",{id}); return id;
  };
  const prior=await start();
  const {batch_id}=await call("addRunBatch",{run_id:prior,outputs:[{label:"参考",ref:reference.ref}]});
  let view=await call("applyDesignSpace",{project_id:project,expected_revision:0,operation:{kind:"initialize",from:"scenes"}});
  const part=view.state.segments[0].id;
  const apply=async operation=>(view=await call("applyDesignSpace",{project_id:project,expected_revision:view.revision,operation}));
  const proposed={ version:1,...reference,tolerances:{opening_ms:40,width_pp:1,playback_ms:40} };
  const candidate={title:"参考动效",description:"保留展开节奏与播放器连续性",preview:{run_id:prior,batch_id,ref:reference.ref},reference_measurement:proposed};
  await apply({kind:"candidate",segment_id:part,candidate});
  const option=view.state.segments[0].candidates[0];
  await apply({kind:"select",segment_id:part,option:{id:option.id,revision:option.revision}});
  await apply({kind:"confirm",segment_id:part});
  const contract=view.state.segments[0].confirmation;
  assert.deepEqual(contract.reference_measurement,proposed);
  const id=await start();
  const getRun=async()=>(await call("listRuns",{run_id:id})).runs[0];
  const packed=JSON.parse((await getRun()).task_pack_json).designContracts[0];
  assert.equal(packed.reference_scene_slug,"unfold");
  assert.deepEqual(packed.reference_measurement,proposed);
  const {ref:output_ref,...observation}=good;
  const publish=(ref,obs,success=true)=>request("/api/publish-verified-video",{
    batch:{run_id:id,covers:["unfold"],outputs:[{label:"动效成片",ref}]},reference_observations:obs,
  },success);
  const actual={contract_id:contract.id,output_ref,...observation};
  assert.match(await publish(good.ref,[{...actual,sha256:"f".repeat(64)}],false),/成片与取样时的文件不一致/);
  assert.equal((await getRun()).batches.length,0);
  assert.match(await publish(good.ref,[{...actual,contract_id:"00000000-0000-4000-8000-000000000000"}],false),/冻结的设计契约/);
  await publish(good.ref,[actual]);
  let run=await getRun();
  let check=run.batches.at(-1).checks.find(item=>item.check.startsWith("参考实测"));
  assert.equal(check.result,"pass");
  let report=JSON.parse(await readFile(resolve(dir,check.evidence.slice(13)),"utf8"));
  assert.equal(report.observed.sha256,good.sha256);
  assert.equal(report.reference_values.opening_ms,(reference.samples.opening.settled_ms-reference.samples.opening.start_ms));
  const {ref:wrongRef,...wrongObservation}=wrong;
  await publish(wrongRef,[{contract_id:contract.id,output_ref:wrongRef,...wrongObservation}]);
  run=await getRun();
  check=run.batches.at(-1).checks.find(item=>item.check.startsWith("参考实测"));
  report=JSON.parse(await readFile(resolve(dir,check.evidence.slice(13)),"utf8"));
  assert.equal(check.result,"fail");
  assert.deepEqual(report.checks.map(row=>row.result),["fail","fail","fail"]);
  const badBatch=run.batches.at(-1);
  assert.match(await call("recordBatchChecks",{run_id:id,batch_id:badBatch.id,checks:[{...check,result:"pass"}]},false),/不能覆盖/);
  assert.match(await call("addRunBatch",{run_id:id,outputs:[{label:"伪造",ref:unknown.ref},{label:"证据",ref:check.evidence}],checks:[{...check,result:"pass"}]},false),/工作台计算/);
  assert.equal((await getRun()).batches.at(-1).checks.find(c=>c.check===check.check).result,"fail");
  await publish(unknown.ref,[]);
  run=await getRun();
  assert.equal(run.batches.at(-1).checks.find(item=>item.check.startsWith("参考实测")).result,"manual");
  assert.deepEqual(buildRunContext(run,[],base).reference_measurements.latest_batch,{pass:0,fail:0,manual:1});
  // V2 reference is an opt-in advisory measurement of real pixel frames, not a second comparison store.
  const visual={version:2,ref:reference.ref,sha256:reference.sha256,samples:{},tolerances:{opening_ms:0,width_pp:0,playback_ms:0},
    visual:{reference_start_ms:400,duration_ms:1400,sample_count:4,roi:[.12,.25,.72,.45],
      tolerances_pp:{mean_luminance:1,dark_ratio:1,pure_black_ratio:1}}};
  await apply({kind:"candidate",segment_id:part,candidate:{...candidate,title:"视觉量尺",reference_measurement:visual}});
  const visualOption=view.state.segments[0].candidates.find(c=>c.title==="视觉量尺");
  await apply({kind:"select",segment_id:part,option:{id:visualOption.id,revision:visualOption.revision}});
  await apply({kind:"confirm",segment_id:part});
  const visualId=view.state.segments[0].confirmation.id;
  const visualRun=await start();
  const submitVisual=async (video,start)=>call("addRunBatch",{run_id:visualRun,covers:["unfold"],outputs:[{label:"视觉样片",ref:video.ref}],
    reference_observations:[{contract_id:visualId,output_ref:video.ref,sha256:video.sha256,samples:{},visual_start_ms:start}]});
  const latestVisual=async()=>((await call("listRuns",{run_id:visualRun})).runs[0]).batches.at(-1);
  const visualReport=async batch=>JSON.parse(await readFile(resolve(dir,batch.reference_evidence[0].report_ref.slice(13)),"utf8"));
  await submitVisual(good,400);
  let visualBatch=await latestVisual(), measured=await visualReport(visualBatch);
  assert.equal(measured.visual.status,"measured");
  assert(measured.visual.checks.every(c=>c.result==="within" && Math.abs(c.delta)<1e-9));
  assert.equal(visualBatch.checks[0].result,"manual");
  await submitVisual(unknown,3000);
  visualBatch=await latestVisual();measured=await visualReport(visualBatch);
  assert.equal(measured.visual.status,"incomparable");
  await submitVisual(wrong,400);
  visualBatch=await latestVisual();measured=await visualReport(visualBatch);
  assert.equal(measured.visual.status,"measured");
  assert(measured.visual.checks.some(c=>c.result==="outside"));
  assert.equal(visualBatch.checks[0].result,"manual","visual delta must never be a blocking fail");
  console.log("视觉量尺对照",JSON.stringify(measured.visual.checks));
  const reportFile=resolve(dir,visualBatch.reference_evidence[0].report_ref.slice(13));
  const reportBytes=await readFile(reportFile);
  await writeFile(reportFile,Buffer.concat([reportBytes,Buffer.from(" ")]));
  assert.match(await call("acceptRunBatch",{run_id:visualRun,batch_id:visualBatch.id},false),/实测回执已变化/);
  await writeFile(reportFile,reportBytes);
  const movieFile=resolve(dir,wrong.ref.slice(13)), movieBytes=await readFile(movieFile);
  await writeFile(movieFile,Buffer.concat([movieBytes,Buffer.from(" ")]));
  assert.match(await call("acceptRunBatch",{run_id:visualRun,batch_id:visualBatch.id},false),/实测成片已变化/);
  await writeFile(movieFile,movieBytes);
  await call("acceptRunBatch",{run_id:visualRun,batch_id:visualBatch.id});
  const {id:probeRun}=await call("createRun",{project_id:project});
  const probePack=JSON.parse((await call("listRuns",{run_id:probeRun})).runs[0].task_pack_json);
  const probeFps=probePack.fps;
  const key="visual-probe";
  await call("planRunSteps",{run_id:probeRun,steps:[{key,title:"试拍视觉量尺",
    capability_plan:{scene_id:"unfold",query:{needs:[{key:"visual",effect:"ext:test-visual",dimension:"2d",mode:"authored",subject:"纸片",outcome:"同窗口测量",output:"mp4"}]}},
    technical_plan:{script_version:probePack.project.version,decisions:[{need:"visual",route:"self-built",approach:"已有本地试样视频"}],
      probe:{start_frame:0,end_frame:probeFps*2,needs:["visual"],question:"测视觉差值"}}}]});
  await call("claimRun",{id:probeRun,claimed_by:"reference-test"});await call("startRun",{id:probeRun});
  await call("updateRunStep",{run_id:probeRun,key,status:"running",note:"测试真实试样"});
  const probeFile=resolve(dir,"probe.mp4");
  ff("-i",resolve(dir,good.ref.slice(13)),"-t","2","-vf","fps="+probeFps,"-c:v","libx264rgb","-crf","0","-threads","2",probeFile);
  const probeRef="deliverables/probe.mp4",probeSha=createHash("sha256").update(await readFile(probeFile)).digest("hex");
  const proof=await call("recordRunTechnicalProbe",{run_id:probeRun,key,ref:probeRef,reference_observations:[
    {contract_id:visualId,output_ref:probeRef,sha256:probeSha,samples:{},visual_start_ms:400}]});
  assert.equal(proof.reference_evidence[0].output.sha256,probeSha);
  const probeReport=JSON.parse(await readFile(resolve(dir,proof.reference_evidence[0].report_ref.slice(13)),"utf8"));
  assert.equal(probeReport.visual.status,"measured");
  assert.equal((await call("listRuns",{run_id:probeRun})).runs[0].batches.length,0);

  if (process.env.DIRECTOR_REFERENCE_TEST_BROWSER) {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ executablePath: process.env.DIRECTOR_REFERENCE_TEST_BROWSER, headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(`${base}/?module=runs&project=${project}`);
    await page.getByRole("button",{name:"设计画布",exact:true}).click();
    const dialog = page.locator(".sketch-workspace");
    await dialog.locator(".sketch-workspace-views > summary").click();
    await dialog.getByRole("button",{name:"方案与规则",exact:true}).click();
    await dialog.getByText("参考实测：",{exact:false}).first().waitFor();
    await dialog.getByText("添加候选或保存新版本",{exact:true}).click();
    await dialog.getByText("参考实测与验收（可选）",{exact:true}).click();
    await dialog.getByLabel("候选名称").fill("界面导入实测");
    await dialog.getByLabel("设计表达与验收依据").fill("保留已经量过的特征");
    await dialog.getByLabel("来源预览").selectOption(JSON.stringify([prior,batch_id,reference.ref]));
    await dialog.getByLabel("参考实测 JSON").fill(JSON.stringify(proposed));
    await dialog.getByRole("button",{name:"保存候选",exact:true}).click();
    const card = dialog.locator(".cds-candidates article").filter({hasText:"界面导入实测"});
    await card.getByText("参考实测：",{exact:false}).waitFor();
    assert.match(await card.innerText(), /百分点/);
  }
  passed=true;
  console.log("参考实测闭环通过：成片实测三项通过、有意偏差三项失败、未测留人工、拒绝不匹配证据。");
} finally {
  if(!passed) console.error(logs,fixture);
  await browser?.close();
  if(service.exitCode===null) service.kill();
  await exited;
  if(passed) await rm(fixture,{recursive:true,force:true});
}
