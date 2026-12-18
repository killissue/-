import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {mkdir,readFile,rm,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";
import {testDir} from "../scripts/lib/test-work.mjs";
import {chromium} from "playwright";
import {mediaTool} from "../scripts/lib/media-tools.mjs";
import {previewCreativeArtifact} from "../scripts/lib/creative-preview.mjs";

const exec=promisify(execFile),fixture=testDir("creative-operate");
const port=process.env.DIRECTOR_OPERATE_TEST_PORT??"18894",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const deliverables=resolve(fixture,"deliverables");await mkdir(deliverables);
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(done=>service.once("close",done));let logs="",browser;
service.on("error",error=>{logs+=error.message;});
for(const out of [service.stdout,service.stderr])out.on("data",chunk=>logs=(logs+chunk).slice(-5000));
const captured=new Set();
const env={...process.env,DIRECTOR_URL:base,...(process.env.DIRECTOR_TEST_BROWSER?{DIRECTOR_DEBUG_BROWSER:process.env.DIRECTOR_TEST_BROWSER}:{})};
async function call(name,args){
  const response=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:name,args}),signal:AbortSignal.timeout(7000)});
  const output=await response.json();assert.ok(response.ok&&output.ok,name+": "+output.error);return output.data;
}
const command=async(project,target,flags=[])=>{
  const {stdout}=await exec(process.execPath,["scripts/director.mjs","operate","--project",String(project),"--target",target,...flags],{env,timeout:90000,maxBuffer:2_000_000});
  return JSON.parse(stdout);
};
async function saveArgs(name,args){const path=resolve(fixture,name+".json");await writeFile(path,JSON.stringify(args));return path;}
async function checkPreview(result,target){
  assert.equal(result.preview?.ready,true,target+" preview returned "+JSON.stringify(result.preview));
  assert.match(result.preview.preview,new RegExp("^work/ai-preview-[-a-zA-Z0-9]+/"+target+"-preview\\.png$"));
  const root=resolve(result.preview.preview,"..");captured.add(root);
  const still=await readFile(resolve(result.preview.preview));
  assert.equal(still.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  assert.ok(still.length>1000);
  assert.equal(result.preview.review_state,"awaiting_user");
  const proof=JSON.parse(await readFile(result.preview.receipt,"utf8"));
  assert.equal(proof.project_id,result.project_id);
  assert.equal(proof.target,target);
  assert.equal(proof.revision,result.revision);
  return still.length;
}
try{
  for(let attempt=0;;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(700)}).then(res=>res.json()).catch(()=>null);
    if(health?.pid===service.pid&&service.pid)break;
    if(attempt>=60||!service.pid||service.exitCode!==null)throw Error("隔离服务未启动\n"+logs);
    await delay(150);
  }
  const {id:project}=await call("createProject",{name:"AI 端直接制作验收",goal:"不点界面即可建、改、预览",script:"旧开场。"});
  const initial=await command(project,"manuscript");
  const wordEdit=await saveArgs("manuscript",{kind:"save_version",expected_version_id:initial.locator.version_id,
    script:"黄昏的街口。\n\n演员从柱子后走出，停在路灯旁。",change_reason:"加上表演动机"});
  const word=await command(project,"manuscript",["--apply",wordEdit,"--preview"]);
  assert.equal(word.applied,true);
  assert.equal((await command(project,"manuscript")).state.script,"黄昏的街口。\n\n演员从柱子后走出，停在路灯旁。");
  const manuscriptBytes=await checkPreview(word,"manuscript");
  await assert.rejects(()=>command(project,"manuscript",["--apply",wordEdit]),/版本|新版|不一致|变化/);
  const boardEdit=await saveArgs("board",{kind:"sync_storyboard",expected_version_no:word.locator.version_no,
    markdown:"| 镜头与时间 | 口播与重音 | 画面动作 |\n| --- | --- | --- |\n| 01 0–2 | 环境声 | 街口全景，演员走出门柱 |"});
  const board=await command(project,"storyboard",["--apply",boardEdit,"--preview"]);
  assert.equal(board.applied,true);
  const boardBytes=await checkPreview(board,"storyboard");
  const repeat=await command(project,"storyboard",["--apply",boardEdit]);
  assert.equal(repeat.applied,false,"repeated synchronization doesn't imply a new write");

  const initialDesign=await command(project,"canvas");
  const rect={id:"column",kind:"rect",name:"暖色门柱",x:14,y:21,w:28,h:42,rotation:0,fill:"#dca066",stroke:"#202633",
    border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
  const canvasEdit=await saveArgs("canvas",{kind:"put_sketch",expected_revision:initialDesign.revision,expected_sketch_revision:null,sketch_id:"intro",
    sketch:{title:"街口调度",anchor:null,aspect:"wide",fps:24,frames:24,
      keyframes:[{id:"first",frame:0,background:"#263746",lockBackground:false,note:"",shapes:[rect]},
        {id:"last",frame:23,background:"#263746",lockBackground:false,note:"",shapes:[{...rect,x:24}]}]}});
  const canvas=await command(project,"canvas",["--apply",canvasEdit,"--preview","--frame","12"]);
  assert.equal(canvas.applied,true);
  const canvasBytes=await checkPreview(canvas,"canvas");
  assert.equal(canvas.preview.frame,12);

  const stagePlan=await saveArgs("stage",{kind:"build_environment",expected_revision:0,preset:"street",title:"黄昏街口",lighting:"dusk"});
  const stage=await command(project,"studio",["--apply",stagePlan]);
  assert.equal(stage.applied,true);
  const patch=await saveArgs("stage-change",{kind:"patch_stage",expected_revision:stage.revision,operations:[
    {kind:"update_environment",changes:{light_color:"#e4a95c"}},
    {kind:"add_object",object:{id:"actor",name:"行人",kind:"actor",position:[0,0,2],rotation:[0,0,0],scale:[1,1,1],color:"#c8ac91",gesture:"idle",keys:[{time:1,position:[0,0,2],rotation:[0,0,0],gesture:"wave"}]}},
  ]});
  const studio=await command(project,"studio",["--apply",patch,"--preview","--time","1.5"]);
  assert.equal(studio.applied,true);
  const studioBytes=await checkPreview(studio,"studio");
  assert.ok(Math.abs(studio.preview.seconds-1.5)<.001);
  const current=await command(project,"studio");
  assert.equal(current.state.stage.objects.find(o=>o.id==="actor").keys[0].gesture,"wave");
  assert.equal(current.state.stage.environment.light_color,"#e4a95c");
  const still=await readFile(resolve(studio.preview.preview));
  assert.equal(still.readUInt32BE(16),960);
  assert.equal(still.readUInt32BE(20),540);
  // The stage at t=0 is idle; at t=1.5 the actor is waving. Timing must
  // affect output pixels, not merely be copied into the preview receipt.
  const opening=await command(project,"studio",["--preview","--time","0"]);
  await checkPreview(opening,"studio");
  assert.notDeepEqual(await readFile(resolve(opening.preview.preview)),still);
  const staleDir=resolve(fixture,"stale-still");await mkdir(staleDir);
  const stale=await previewCreativeArtifact({
    base,projectId:project,target:"studio",locator:{stage_revision:stage.revision},time:1.5,
  },staleDir);
  assert.equal(stale.ready,false);
  assert.equal(stale.issues[0].code,"preview_studio_version_changed");
  await assert.rejects(readFile(resolve(staleDir,"studio-preview.png")),/ENOENT/);
  const pastEnd=await previewCreativeArtifact({
    base,projectId:project,target:"studio",locator:{stage_revision:studio.revision},time:current.state.stage.duration+.01,
  },staleDir);
  assert.equal(pastEnd.issues[0].code,"preview_position_invalid");
  assert.equal((await command(project,"studio")).revision,studio.revision,"taking a still cannot change stage data");


  const {id:run}=await call("createRun",{project_id:project,title:"本机取审片帧验证"});
  await call("claimRun",{id:run,claimed_by:"CLI-fixture"});
  const planning=await call("listScenes",{project_id:project}),fps=planning.fps;
  await exec(mediaTool("ffmpeg"),["-hide_banner","-loglevel","error","-threads","1","-f","lavfi","-i",`color=c=royalblue:s=192x108:r=${fps}:d=2`,"-f","lavfi","-i","sine=frequency=440:duration=2",
    "-c:a","aac","-shortest","-c:v","libx264","-pix_fmt","yuv420p","-threads","1",resolve(deliverables,"test.mp4")],{timeout:20000});
  const {batch_id}=await call("addRunBatch",{run_id:run,full_timeline:true,outputs:[{label:"街口测试",ref:"deliverables/test.mp4"}]});
  const review=await command(project,"review",["--run",String(run),"--batch",batch_id,"--output-ref","deliverables/test.mp4","--preview","--frame","12"]);
  assert.equal(review.applied,false);
  const reviewBytes=await checkPreview(review,"review");
  assert.equal((await call("listAnnotations",{run_id:run})).annotations.length,0);
  await call("createTextReviewNote",{project_id:project,range:{version_id:word.locator.version_id,start:0,end:5},text:"稿件批注：保留开头"});
  const scene=planning.scenes[0];
  await call("setSceneDirectorReference",{project_id:project,scene_id:scene.id,director_source:{revision:studio.revision,time:1.5,object_id:"actor"},note:"分镜批注：保留停步"});
  await call("createAnnotation",{project_id:project,run_id:run,batch_id,kind:"change",output_label:"街口测试",text:"画面批注：机位不动",
    anchor:{frame:10,x:.4,y:.5,output_ref:"deliverables/test.mp4",media_time:null}});
  await call("createAnnotation",{project_id:project,run_id:run,batch_id,kind:"change",output_label:"街口测试",text:"音频批注：脚步轻一点",
    audio_anchor:{kind:"time",frame:12,output_ref:"deliverables/test.mp4"}});
  const mailboxResponse=await fetch(base+"/api/review-mailbox").then(r=>r.json());
  const items=mailboxResponse.data.projects.find(p=>p.project_id===project).items;
  assert.deepEqual(new Set(items.map(x=>x.source)),new Set(["video","text","storyboard"]));
  assert.ok(items.some(x=>x.source==="video"&&x.frame===12&&x.text.startsWith("音频批注")));
  const fromScene=items.find(x=>x.source==="storyboard");
  assert.equal(fromScene.scene_id,scene.id);
  assert.equal(fromScene.director_reference.revision,studio.revision);
  const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--disable-gpu","--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  await page.goto(base+"/?module=mailbox",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"分镜",exact:true}).click();
  await page.getByText("分镜批注：保留停步",{exact:true}).waitFor();
  await page.getByRole("link",{name:/打开分镜批注/}).click();
  const linked=page.locator(`details.plan-scene-card[data-guide-scene="${scene.id}"]`);
  await linked.getByText("分镜批注：保留停步",{exact:true}).waitFor();
  assert.equal(await linked.evaluate(el=>el.open),true);

  console.log(JSON.stringify({passed:true,manuscriptBytes,boardBytes,canvasBytes,studioBytes,reviewBytes,revision:studio.revision}));
}finally{
  await browser?.close();
  if(service.exitCode===null)service.kill();
  await stopped;
  for(const folder of captured)await rm(folder,{recursive:true,force:true});
}
