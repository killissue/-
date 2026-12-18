import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";

const exec=promisify(execFile), fixture=testDir("story-environment");
const port=process.env.DIRECTOR_STORY_ENV_TEST_PORT??"18889", base="http://127.0.0.1:"+port;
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
  const res=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args}),signal:AbortSignal.timeout(5000)});
  const data=await res.json();assert.ok(res.ok&&data.ok,action+": "+data.error);return data.data;
}
async function cli(action,args){
  const out=await exec(process.execPath,["scripts/director.mjs","call",action,"--json",JSON.stringify(args)],{env:{...process.env,DIRECTOR_URL:base},timeout:8000});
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
  await until(async()=>{const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(750)}).then(r=>r.json()).catch(()=>null);return health?.pid===service.pid&&service.pid;},logs||"isolated app did not start");
  const {id:aiProject}=await call("createProject",{name:"AI 搭景 · 傍晚街口",goal:"一次调用生成可编辑街景",script:""});
  const {id:manualProject}=await call("createProject",{name:"快速搭景 · 室内",goal:"生成可撤销的环境草稿",script:""});
  const args={project_id:aiProject,expected_revision:0,preset:"street",lighting:"dusk",title:"傍晚街口",
    props:[{id:"parcels",name:"路边纸箱",kind:"box",position:[2.8,0,1.2],scale:[.5,.45,.5],color:"#b68859"}]};
  const preview=await cli("buildStoryStageEnvironment",args);
  assert.equal(preview.applied,false);
  assert.equal((await call("getStoryStage",{project_id:aiProject})).revision,0);
  const result=await cli("buildStoryStageEnvironment",{...args,apply:true});
  assert.equal(result.revision,1);assert.equal(result.applied,true);
  assert.deepEqual(result.stage,preview.stage);
  assert.ok(result.stage.objects.find(o=>o.id==="parcels"));
  assert.ok(result.stage.environment);
  if(process.env.DIRECTOR_ENV_SAMPLE)
    await writeFile(process.env.DIRECTOR_ENV_SAMPLE,JSON.stringify({format:"forma-story-stage/v1",stage:result.stage},null,2)+"\n");
  await assert.rejects(()=>cli("buildStoryStageEnvironment",{...args,expected_revision:1,preset:"studio",apply:true}),/已有|空白|覆盖/);

  const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  const flags=["--no-sandbox","--disable-dev-shm-usage","--disable-webgl","--disable-gpu"];
  browser=await chromium.launch(executablePath?{executablePath,args:flags,headless:true}:{channel:"msedge",headless:true,args:flags});
  page=await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(20000);
  page.on("pageerror",err=>errors.push(err.message));
  const open=projectId=>page.goto(base+`/?module=design&project=${projectId}&designView=story`,{waitUntil:"domcontentloaded"});
  const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
  const obj=editor.getByRole("list",{name:"场景对象"});
  const button=(name)=>editor.getByRole("button",{name,exact:true});
  await open(aiProject);
  await obj.getByRole("button",{name:/^路边纸箱/}).waitFor();
  assert.equal(await button("快速搭景").count(),0,"nonempty project does not offer replacement");
  await obj.getByRole("button",{name:/^路边纸箱/}).click();
  const x=editor.getByRole("spinbutton",{name:"位置 X"});
  await x.fill("3.2");await x.press("Tab");
  await button("保存场景").click();
  await editor.getByText("已保存 · r2",{exact:true}).waitFor();
  const moved=await call("getStoryStage",{project_id:aiProject});
  assert.equal(moved.stage.objects.find(o=>o.id==="parcels").position[0],3.2);
  assert.deepEqual(moved.stage.environment,result.stage.environment);
  assert.deepEqual(moved.stage.camera,result.stage.camera);
  await editor.getByText("环境与灯光",{exact:true}).click();
  const intensity=editor.getByRole("spinbutton",{name:"主光强度",exact:true});
  await intensity.fill("0.9");await intensity.press("Tab");
  await button("保存场景").click();
  await editor.getByText("已保存 · r3",{exact:true}).waitFor();
  const changed=await call("getStoryStage",{project_id:aiProject});
  assert.equal(changed.stage.environment.light_intensity,.9);
  assert.deepEqual(changed.stage.objects,moved.stage.objects);
  assert.deepEqual(changed.stage.camera,moved.stage.camera);

  await page.setViewportSize({width:390,height:844});
  await open(manualProject);
  await button("快速搭景").click();
  const dialog=editor.getByRole("dialog",{name:"快速搭景",exact:true});
  await dialog.getByRole("combobox",{name:"环境类型"}).selectOption("room");
  await dialog.getByRole("combobox",{name:"环境光线"}).selectOption("night");
  await button("生成环境草稿").click();
  await dialog.waitFor({state:"hidden"});
  assert.ok(await obj.getByRole("button").count()>0);
  assert.equal((await call("getStoryStage",{project_id:manualProject})).revision,0);
  await button("撤销").click();
  assert.equal(await obj.getByRole("button").count(),0);
  assert.equal((await call("getStoryStage",{project_id:manualProject})).revision,0);
  assert.ok(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth+2),"mobile editor overflows");
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,setupWrites:1,streetObjects:result.stage.objects.length,editedOldCameraUnchanged:true,mobileDraftUndo:true}));
}catch(error){
  console.error(JSON.stringify({url:page?.url(),errors,body:await page?.locator("body").innerText({timeout:1600}).catch(()=>null)}));
  await screenshot("story-environment-failure").catch(()=>{});
  throw error;
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
