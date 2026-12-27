// Isolated real server, actual FFmpeg video, one optional concept media fixture.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,mkdtemp,copyFile,readFile,rm,writeFile} from "node:fs/promises";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
const root=resolve(import.meta.dirname,".."),fixture=await mkdtemp(join(tmpdir(),"forma-chain-e2e-"));
const dir=join(fixture,"deliverables");await mkdir(dir);
const listener=createServer();await new Promise(r=>listener.listen(0,"127.0.0.1",r));const port=listener.address().port;await new Promise(r=>listener.close(r));
const base="http://127.0.0.1:"+port;
const server=spawn(process.env.DIRECTOR_TEST_BUN||"bun",["runtime/server.ts"],{cwd:root,env:{...process.env,
  DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:dir},stdio:"inherit"});
const exited=once(server,"exit");
const post=async(path,args,ok=true)=>{
  const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(args)});
  const data=await r.json();assert.equal(data.ok,ok,data.error);return ok?data.data:data.error;
};
const call=(action,args,ok)=>post("/actions",{action,args},ok);
let browser,passed=false;
try{
  for(let i=0;i<120;i++){if((await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null))?.pid===server.pid)break;if(i===119)throw Error("workbench did not start");await delay(100);}
  const demo=process.env.DIRECTOR_CHAIN_DEMO;
  const created=await call("createProject",{goal:"给一款智能水杯做个产品宣传视频",diffusion_hints:true});
  const project_id=created.id;assert(created.diffusion_hint.fields.length===6);
  const keyWords=await call("inspectResourceKeywords",{project_id,goal:"冲击联动 动效编排",terms:["动效编排","接触帧","formamotion"],scopes:["capability"]});
  assert(keyWords.search[0].results.some(r=>r.ref==="forma-motion"));
  assert.equal(keyWords.detections[2].total,0);assert(keyWords.detections[2].similar.length);
  const cell=(value,keywords=[],status="filled")=>({value,keywords,status});
  const diffusion=await call("updateProjectDiffusion",{project_id,expected_revision:0,film_type:"feature-demo",fields:{
    audience:cell("办公室与日常通勤"),message:cell("概念温度读数与杯身设计，不宣称实测功能"),
    format:cell("6秒横屏 30 fps"),style:cell("冷青色金属质感及轻量动效编排",["动效编排"]),
    structure:cell("亮相→感应读数→品牌感收束",["接触帧"]),audio:cell("静音，仅验证管理与画面",[],"filled")},
    constraints:["不把概念温度标成实际测量"],open_questions:[]});
  assert.equal(diffusion.status,"ready");
  const recommendation=await call("recommendForProject",{project_id});assert(recommendation.type);
  await call("upsertScene",{project_id,slug:"cup",title:"智能水杯概念",intent:"亮相、温感显示、收束",dur_frames:180,
    style:"冷青金属",motion:"进入画面，接触脉冲，光带变化",carry:{out:"标识与杯身同框"}});
  const {id:run_id}=await call("createRun",{project_id,require_batch_review:true});
  const pack=JSON.parse((await call("listRuns",{run_id})).runs[0].task_pack_json);
  assert.equal(pack.diffusion.revision,diffusion.revision);
  const needs=[{key:"accent",effect:demo?"ext:impact-sync":"ext:fixture-picture",dimension:"2d",
    mode:"authored",subject:"产品节奏",outcome:"杯身与光效有共同落点",output:demo?"impact-track":"mp4",inputs:demo?["contact-events"]:[]}];
  const match=await call("matchCapabilityNeeds",{needs});
  const chosen=demo?match.results[0].candidates.find(c=>c.slug==="forma-motion"&&c.contract.id==="impact"):undefined;
  if(demo)assert(chosen,"real registered motion-score contract");
  const choices=chosen?[{need:"accent",slug:chosen.slug,version:chosen.version,route:chosen.contract.id,reason:"共用绝对帧事件"}]:[];
  await call("planRunSteps",{run_id,steps:[{key:"picture",title:"产品动效与预演",capability_plan:{scene_id:"cup",query:{needs},choices},
    technical_plan:{script_version:pack.project.version,decisions:[{need:"accent",route:chosen?"registered":"self-built",approach:chosen?"共享冲击轨控制光线与位移":"生成可解码夹具"}],
      probe:{start_frame:0,end_frame:60,needs:["accent"],question:"确认前2秒入场，时长与输出帧率正确"}}}]});
  await call("claimRun",{run_id,claimed_by:"chain-e2e",keyword_hints:false});await call("startRun",{run_id});
  const declared=await call("recordChainExpansion",{run_id,ring:"resources",expected_revision:0,expansions:[
    {item:"由同一事件轨控制光效候选",basis:"keyword",source:{kind:"capability",ref:"forma-motion",term:"动效编排"}},
    {item:"用冷青色表现风险较低的概念产品温感",basis:"invented"}]});
  assert.equal(declared.revision,1);
  await call("updateRunStep",{run_id,key:"picture",status:"running",note:"验证试拍与制作"});
  if(demo)await copyFile(demo,join(dir,"cup.mp4"));
  else await runFfmpeg(["-v","error","-f","lavfi","-i","testsrc2=size=320x180:rate=30","-t","6","-c:v","libx264","-pix_fmt","yuv420p",join(dir,"cup.mp4")]);
  // Real short preview with the same 30fps timeline and 60 frames.
  await runFfmpeg(["-v","error","-ss","0","-i",join(dir,"cup.mp4"),"-frames:v","60","-an","-c:v","libx264","-pix_fmt","yuv420p",join(dir,"cup-probe.mp4")]);
  const probe=await call("recordRunTechnicalProbe",{run_id,key:"picture",ref:"deliverables/cup-probe.mp4",review:{result:"pass",observation:"实际解码60帧，2秒试拍；不是最终视频"}});
  assert.equal(probe.end_frame-probe.start_frame,60);
  if(demo){
    assert(process.env.DIRECTOR_CHAIN_IMPACT,"demo 必须带真实 impactTrack 产物");
    const timing=JSON.parse(await readFile(process.env.DIRECTOR_CHAIN_IMPACT,"utf8"));
    assert.equal(timing.length,180);
    await copyFile(process.env.DIRECTOR_CHAIN_IMPACT,join(dir,"impact.json"));
    await call("recordRunStepCapability",{run_id,key:"picture",slug:"forma-motion",change:{kind:"use",evidence:"实际从 shared/motion-score.ts impactTrack 生成 180 帧的 deliverables/impact.json，用于位移与环光强度"}});
  }
  await call("updateRunStep",{run_id,key:"picture",status:"completed",note:"试演与成片完成，待正式登记"});
  const batch=await post("/api/publish-verified-video",{batch:{run_id,full_timeline:true,covers:["cup"],outputs:[{label:"智能水杯概念演示",ref:"deliverables/cup.mp4"},...(demo?[{label:"实际共享冲击轨",ref:"deliverables/impact.json"}]:[])],capability_evidence:[{goal_key:"picture",need:"accent",ref:demo?"deliverables/impact.json":"deliverables/cup.mp4",note:demo?"真实 motion-score 180 帧轨迹；形态审查另看成片":"自建视频夹具的实际输出"}]}});
  const pre=await call("getChainReport",{run_id});
  assert.equal(pre.rings.find(r=>r.ring==="probe").state,"done");
  assert.equal(pre.rings.find(r=>r.ring==="render").state,"done");
  assert.equal(pre.rings.find(r=>r.ring==="review").state,"active");
  if(process.env.DIRECTOR_CHAIN_BROWSER){
    const {chromium}=await import("playwright");
    browser=await chromium.launch({executablePath:process.env.DIRECTOR_CHAIN_BROWSER,args:["--no-sandbox"]});
    const page=await browser.newPage({viewport:{width:1280,height:820}});
    await page.goto(base+"/?module=overview&project="+project_id+"&run="+run_id);
    await page.getByText("功能链观察 · 需求与证据",{exact:true}).click();
    await page.getByText("需求扩散 · 冻结版",{exact:true}).waitFor();
    assert.equal(await page.locator(".chain-nine > li").count(),9);
    if(process.env.DIRECTOR_CHAIN_SCREENSHOT)await page.locator(".chain-observation").screenshot({path:process.env.DIRECTOR_CHAIN_SCREENSHOT});
    await page.setViewportSize({width:375,height:812});
    assert.equal(await page.locator(".chain-six-grid").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),1);
    const today=page.locator(".chain-today");
    await today.getByText("写想法",{exact:true}).click();
    await today.locator("textarea").fill("保留未提交的想法");
    await today.getByText("审片批注",{exact:true}).click();
    await today.getByText("定位批注",{exact:true}).first().waitFor();
    assert.equal(await today.locator(".today-review details").count(),0);
    await today.getByText("写想法",{exact:true}).click();
    assert.equal(await today.locator("textarea").inputValue(),"保留未提交的想法");
    await today.getByText("行 / 不行",{exact:true}).click();
    assert(await today.locator(".today-actions button").evaluateAll(nodes=>nodes.length===3&&nodes.every(n=>n.offsetHeight>=44&&n.getBoundingClientRect().right<=innerWidth)));
    assert((await today.locator(".today-review").first().innerText()).includes(batch.batch_id));
    await today.getByText("确认这一批",{exact:true}).first().click();
    await page.getByRole("button",{name:"行 · 验收本批",exact:true}).waitFor();
    // Only the isolated fixture server receives this acceptance.
    assert.equal(new URL(page.url()).origin,base);
    let acceptanceCount=0;
    page.on("request",req=>{
      if(req.url()===base+"/actions"&&req.method()==="POST"&&req.postDataJSON()?.action==="acceptRunBatch")acceptanceCount++;
    });
    const accepted=page.waitForResponse(response=>response.url()===base+"/actions"&&
      response.request().method()==="POST"&&response.request().postDataJSON()?.action==="acceptRunBatch");
    const confirm=today.getByRole("button",{name:"行 · 验收本批",exact:true});
    await confirm.evaluate(button=>{button.click();button.click();});
    const response=await accepted;
    assert.deepEqual(response.request().postDataJSON().args,{run_id,batch_id:batch.batch_id});
    assert(response.ok());
    await confirm.waitFor({state:"detached",timeout:5000});
    assert.equal(acceptanceCount,1);
    await browser.close();browser=undefined;
  }else await call("acceptRunBatch",{run_id,batch_id:batch.batch_id});
  await call("completeRun",{run_id});
  const report=await call("getChainReport",{run_id});
  assert.equal(report.rings.find(r=>r.ring==="delivery").state,"done");
  assert.equal(report.rings.find(r=>r.ring==="review").state,"done");
  assert.equal(report.rings.length,9);
  assert.equal(report.rings.find(r=>r.ring==="resources").supported_count,1);
  if(process.env.DIRECTOR_CHAIN_REPORT)await writeFile(process.env.DIRECTOR_CHAIN_REPORT,JSON.stringify({created,keywords:keyWords,diffusion,probe,batch,report},null,2)+"\n");
  console.log("功能链 E2E：",report.summary, "九环实况",report.rings.map(r=>[r.ring,r.state,r.observed.count]));
  passed=true;
}finally{
  await browser?.close();
  server.kill();await exited.catch(()=>{});
  if(passed)await rm(fixture,{recursive:true,force:true});
  else console.error("保留隔离测试目录",fixture);
}
