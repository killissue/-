import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {mkdir,copyFile,readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";

const exec=promisify(execFile), fixture=testDir("director-reference");
const port=process.env.DIRECTOR_DIRECTOR_REF_TEST_PORT??"18872", base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??process.env.DIRECTOR_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{
  windowsHide:true,env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"],
});
const stopped=new Promise(done=>service.once("close",done));
let logs="", browser,page;
const errors=[];
service.on("error",e=>{logs+=e.message;});
for(const stream of [service.stdout,service.stderr])stream.setEncoding("utf8").on("data",line=>{logs=(logs+line).slice(-5000);});

async function call(action,args){
  const token=(await readFile(resolve(fixture,"data","control-token"),"utf8")).trim();
  const res=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({action,args}),signal:AbortSignal.timeout(5000)});
  const data=await res.json();assert.ok(res.ok&&data.ok,action+": "+data.error);return data.data;
}
async function cli(action,args){
  const out=await exec(process.execPath,["scripts/director.mjs","call",action,"--json",JSON.stringify(args)],{env:{...process.env,DIRECTOR_URL:base,DIRECTOR_DATA_DIR:resolve(fixture,"data")},timeout:8000});
  return JSON.parse(out.stdout);
}
async function until(task,message){
  for(let i=0;i<55;i++){const found=await task();if(found)return found;await delay(120);}
  assert.fail(typeof message==="function"?message():message);
}
const proof=process.env.DIRECTOR_STORY_PROOF;
async function screenshot(name){
  if(!proof||!page)return;
  await mkdir(proof,{recursive:true});
  await page.screenshot({path:resolve(proof,name+".png"),animations:"disabled",timeout:12000});
}
try {
  await until(async()=>{const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(750)}).then(r=>r.json()).catch(()=>null);return health?.pid===service.pid;},"isolated app did not start");
  await mkdir(resolve(fixture,"deliverables"),{recursive:true});
  await copyFile(resolve("library/试跑证据/trial/look-hero.png"),resolve(fixture,"deliverables/preview.png"));
  const {id:project_id}=await call("createProject",{name:"导演数据浏览器验收",goal:"跨场景和审片引用",script:"门柱前转身挥手。"});
  const {id:scene_id}=await call("upsertScene",{project_id,title:"第一个分镜",slug:"first",dur_frames:180,intent:"门柱入画后演员挥手"});
  const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  const args=["--no-sandbox","--disable-dev-shm-usage","--disable-webgl","--disable-gpu"];
  browser=await chromium.launch(executablePath?{executablePath,args,headless:true}:{channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1440,height:940}});
  page.setDefaultTimeout(25000);
  page.on("pageerror",err=>errors.push(err.message));
  const open=(module,extra="")=>page.goto(base+`/?module=${module}&project=${project_id}${extra}`,{waitUntil:"domcontentloaded"});
  const button=(host,name)=>host.getByRole("button",{name,exact:true});

  await open("design","&designView=story");
  const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
  await editor.getByText("场景工具",{exact:true}).click();
  await button(editor,"载入示例").click();
  await button(editor,"镜头预览").click();
  await button(editor,"构图辅助线").click();
  await button(editor,"沉浸").click();
  const frame = await editor.getByTestId("story-viewport").boundingBox();
  assert.ok(frame && Math.abs(frame.width / frame.height - 16 / 9) < .01);
  await page.keyboard.press("Escape");
  await button(editor,"沉浸").waitFor();
  await button(editor,"构图辅助线").click();
  await button(editor,"排练视角").click();
  const stageReference=button(editor,"引用导演数据");
  assert.equal(await stageReference.isDisabled(),true,"unsaved demos cannot be cited");
  await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/^行人/}).click();
  await button(editor,/4\.80.*招手/).click();
  await button(editor,"保存场景").click();
  await until(async()=>!(await stageReference.isDisabled()),"stage reference is ready");
  await screenshot("Forma-剧情影棚-优化桌面");
  await stageReference.click();
  await page.getByRole("dialog",{name:"导演数据引用去向"}).getByRole("link",{name:"去分镜"}).click();
  const card=page.locator(`details.plan-scene-card[data-guide-scene="${scene_id}"]`);
  await card.locator(":scope > summary").click();
  const plan=card.getByRole("region",{name:"分镜导演数据"});
  await button(plan,"引用导演数据").click();
  await button(plan,/使用影棚选中的时刻.*4\.80/).click();
  await plan.getByRole("textbox",{name:"分镜导演批注"}).fill("保留门柱前挥手，镜头不要再推近。");
  await button(plan,"保存导演批注").click();
  const scene=await until(async()=>(await call("listScenes",{project_id})).scenes.find(s=>s.id===scene_id&&s.director_reference),"scene reference saved");
  assert.equal(scene.director_reference.object.id,"actor");
  assert.equal(scene.director_reference.time,4.8);
  assert.match(scene.director_reference.object.cue,/招手/);
  await plan.locator(".director-link-card summary").click();
  await plan.getByText("保留门柱前挥手，镜头不要再推近。",{exact:true}).waitFor();
  await plan.scrollIntoViewIfNeeded();
  await screenshot("Forma-分镜导演数据-实测");

  const run=await call("createRun",{project_id,title:"导演数据审片"});
  const run_id=run.id;
  const pack=JSON.parse((await call("listRuns",{run_id})).runs[0].task_pack_json);
  assert.deepEqual(pack.scenes[0].director_reference,scene.director_reference);
  await call("claimRun",{id:run_id,claimed_by:"browser-fixture"});
  await call("startRun",{id:run_id});
  await call("addRunBatch",{run_id,note:"独立媒体",outputs:[{label:"预演静帧（t=1.0s）",ref:"deliverables/preview.png"}],covers:["first"],responds_to:[]});
  await open("runs",`&run=${run_id}`);
  const review=page.getByTestId("review-workspace-"+run_id);
  await review.waitFor();
  await until(()=>review.locator(".review-viewers img").first().evaluate(el=>el.complete&&el.naturalWidth>0),"still loaded");
  await button(review,"标注工具").click();
  await button(review,"点画面批注").click();
  await button(review,"在画面标记位置，方向键移动，回车确认").click();
  await review.getByRole("textbox",{name:`执行单${run_id}画面批注内容`}).fill("对照影棚里的挥手姿态");
  await button(review,"导演数据").click();
  await button(review,/使用影棚选中的时刻.*4\.80/).click();
  await button(review,"保存批注").click();
  const annotation=await until(async()=>(await call("listAnnotations",{run_id})).annotations.find(a=>a.director_reference),"review reference did not persist");
  assert.equal(annotation.anchor.frame,30);
  assert.deepEqual(annotation.director_reference,scene.director_reference,"same snapshot independent of review frame");

  const revision=scene.director_reference.revision;
  await cli("patchStoryStage",{project_id,expected_revision:revision,operations:[{kind:"update_object",id:"actor",changes:{name:"更新后的演员"}}]});
  await button(review,"修改要求").click();
  await review.getByRole("textbox",{name:"新批注要求"}).fill("对照旧版的挥手，确认演员手的位置");
  await button(review,"保存新要求").click();
  const replacement=await until(async()=>(await call("listAnnotations",{run_id})).annotations.find(a=>a.id===annotation.id&&a.req_version===2),"review text editing failed");
  assert.deepEqual(replacement.director_reference,scene.director_reference);
  const savedCards=review.locator(".director-link-card summary");
  await savedCards.first().click();
  await review.locator(".director-link-card").first().getByText(/引用时保存的快照/).waitFor();
  await screenshot("Forma-审片导演数据-实测");

  await page.setViewportSize({width:390,height:844});
  await open("design","&designView=story");
  await editor.getByTestId("story-viewport").waitFor();
  assert.ok(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth+2),"mobile editor overflows");
  await screenshot("Forma-剧情影棚-优化手机");
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,scene:scene_id,revision,stageTime:scene.director_reference.time,reviewFrame:annotation.anchor.frame,reviewRequirement:replacement.req_version}));
}catch(error){
  console.error(JSON.stringify({url:page?.url(),errors,body:await page?.locator("body").innerText({timeout:1600}).catch(()=>null)}));
  await screenshot("director-reference-failure").catch(()=>{});
  throw error;
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
