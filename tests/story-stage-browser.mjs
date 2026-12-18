import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {mkdir,readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";

const exec=promisify(execFile), fixture=testDir("story-stage");
const port=process.env.DIRECTOR_STORY_TEST_PORT??"18871", base="http://127.0.0.1:"+port;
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
const object=(id,name,kind,color,position,scale,keys=[])=>({id,name,kind,color,position,rotation:[0,0,0],scale,keys});
const key=(time,position)=>({time,position,rotation:[0,0,0]});

try{
  await until(async()=>{
    if(service.exitCode!==null||!service.pid)throw Error(logs||"service exited");
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(750)}).then(r=>r.json()).catch(()=>null);
    return health?.pid===service.pid;
  },"isolated app did not start");
  const {id:project_id}=await call("createProject",{name:"Forma · 剧情影棚验收",goal:"验证空间遮挡与 AI 场景编辑",script:""});
  const stage={title:"坐标决定遮挡",duration:4,camera:{position:[0,1,8],target:[0,1,0],fov:42,keys:[]},objects:[
    object("post","固定柱","box","#185ec5",[0,0,0],[1.9,2,1]),
    object("ball","穿行球","sphere","#ff5020",[0,0,-2],[1.7,1.7,1.7],[key(0,[0,0,-2]),key(1,[2,0,-2]),key(2,[2,0,2]),key(4,[0,0,2])]),
  ]};
  const first=await cli("getStoryStage",{project_id});assert.equal(first.revision,0);
  const seeded=await cli("saveStoryStage",{project_id,expected_revision:first.revision,stage});
  const operations=[{kind:"update_object",id:"post",changes:{name:"蓝色固定柱"}}];
  const patched=await cli("patchStoryStage",{project_id,expected_revision:seeded.revision,operations});
  assert.equal(patched.revision,seeded.revision+1);
  assert.deepEqual(patched.stage.objects.find(x=>x.id==="ball"),seeded.stage.objects.find(x=>x.id==="ball"),"AI patch preserves untouched object and motion keys");
  assert.deepEqual(patched.stage.camera,seeded.stage.camera);
  await assert.rejects(()=>cli("patchStoryStage",{project_id,expected_revision:seeded.revision,operations}),/修订/);
  assert.equal((await cli("getStoryStage",{project_id})).revision,patched.revision);

  const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  const args=["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"];
  browser=await chromium.launch(executablePath?{executablePath,args,headless:true}:{channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1440,height:960},deviceScaleFactor:1});
  page.setDefaultTimeout(9000);
  page.on("pageerror",e=>errors.push(e.message));
  const open=()=>page.goto(base+"/?module=design&project="+project_id+"&designView=story",{waitUntil:"domcontentloaded"});
  await open();
  const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
  const button=name=>editor.getByRole("button",{name,exact:true});
  const view=editor.getByTestId("story-viewport");
  const canvas=view.locator("canvas");
  const list=editor.getByRole("list",{name:"场景对象",exact:true});
  async function ready(){
    await editor.locator('[data-story-webgl="ready"]').waitFor();
    await canvas.waitFor();
  }
  await list.getByRole("button",{name:/^蓝色固定柱/}).waitFor();
  await ready();
  assert.equal(await view.getAttribute("data-story-view"),"editor");
  await button("镜头预览").click();
  await until(async()=>await view.getAttribute("data-story-view")==="shot","directed camera was not activated");

  const time=editor.getByRole("slider",{name:"播放位置（秒）",exact:true});
  async function seekEdge(edge,expected){
    await time.focus();await time.press(edge);
    await until(async()=>Number(await time.inputValue())===expected,"playhead did not seek");
  }
  async function center(){
    const png=(await canvas.screenshot({animations:"disabled"})).toString("base64");
    return page.evaluate(async data=>{
      const raw=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([raw],{type:"image/png"}));
      const ctx=new OffscreenCanvas(7,7).getContext("2d");
      ctx.drawImage(bitmap,Math.floor(bitmap.width/2)-3,Math.floor(bitmap.height/2)-3,7,7,0,0,7,7);
      const pixels=ctx.getImageData(0,0,7,7).data;bitmap.close();
      return [0,1,2].map(c=>Math.round(pixels.filter((_,i)=>i%4===c).reduce((a,n)=>a+n,0)/49));
    },png);
  }
  const fixedCamera="0.000,1.000,8.000";
  const cameraIs=(expected)=>until(async()=>await view.getAttribute("data-story-camera")===expected,"actual WebGL camera did not reach "+expected);
  let behind,front;
  await seekEdge("Home",0);
  await cameraIs(fixedCamera);
  await until(async()=>{behind=await center();return behind[2]-behind[0]>22;},()=>"behind: did not see blue post at overlap; RGB "+behind);
  await seekEdge("End",4);
  await until(async()=>{front=await center();return front[0]-front[2]>32;},()=>"in front: did not see orange ball at overlap; RGB "+front);
  assert.equal(await view.getAttribute("data-story-camera"),fixedCamera,"occlusion change uses the same camera");
  await button("播放").click();
  await until(async()=>{const value=Number(await time.inputValue());return value>0&&value<4;},"clock did not advance during playback");
  if(await button("暂停").isVisible())await button("暂停").click();

  await button("排练视角").click();
  await button("演员").click();
  await seekEdge("End",4);
  const x=editor.getByRole("spinbutton",{name:"位置 X",exact:true});
  await x.fill("2.5");await x.press("Tab");
  await editor.getByRole("combobox",{name:"表演",exact:true}).selectOption("wave");
  await button("记录表演").click();
  await button("保存场景").click();
  const saved=await until(async()=>{const v=await call("getStoryStage",{project_id});return v.revision>patched.revision?v:null;},"UI save did not persist");
  const actor=saved.stage.objects.find(x=>x.kind==="actor");
  const mark=actor?.keys.find(k=>k.time===4);
  assert.equal(mark?.position[0],2.5,"the real editor recorded X at the 4s mark");
  assert.equal(mark?.gesture,"wave","the real editor recorded a wave cue");

  const cameraEdit=await cli("patchStoryStage",{project_id,expected_revision:saved.revision,operations:[
    {kind:"set_camera_key",key:{time:4,position:[1.5,1.4,7],target:[0,1,0]}},
  ]});
  assert.deepEqual(cameraEdit.stage.objects,saved.stage.objects,"AI camera edit preserves the UI-authored performance");
  await open();
  await list.getByRole("button",{name:/^蓝色固定柱/}).waitFor();
  await editor.getByText("已保存 · r"+cameraEdit.revision,{exact:true}).waitFor();
  await ready();
  await button("镜头预览").click();
  await seekEdge("Home",0);await cameraIs(fixedCamera);
  await seekEdge("End",4);await cameraIs("1.500,1.400,7.000");
  await button("排练视角").click();
  await until(async()=>await view.getAttribute("data-story-camera")!=="1.500,1.400,7.000","editor camera should be independent");

  const downloading=page.waitForEvent("download");
  await editor.getByText("场景工具",{exact:true}).click();
  await button("导出场景 JSON").click();
  const download=await downloading;
  const json=await readFile(await download.path());
  const exported=JSON.parse(json);
  assert.equal(exported.format,"forma-story-stage/v1");
  assert.equal(exported.source_revision,cameraEdit.revision);
  assert.deepEqual(exported.stage,cameraEdit.stage);
  const choosing=page.waitForEvent("filechooser");
  await editor.getByText("场景工具",{exact:true}).click();
  await button("导入场景 JSON").click();
  await (await choosing).setFiles({name:"story.json",mimeType:"application/json",buffer:json});
  await editor.getByText("已导入为草稿，确认后再保存。",{exact:true}).waitFor();
  assert.equal((await call("getStoryStage",{project_id})).revision,cameraEdit.revision,"import into editor does not immediately write into project data");

  // An inspection pose should not affect the shot until explicitly adopted.
  await button("排练视角").click();
  await seekEdge("End",4);
  const inspection=await until(async()=>{
    const actual=await view.getAttribute("data-story-camera");
    return actual&&actual!=="1.500,1.400,7.000"?actual:null;
  },"inspection pose did not draw");
  await button("把当前视角存为机位").click();
  await until(async()=>await view.getAttribute("data-story-view")==="shot","adopting an inspection pose should show the shot camera");
  await cameraIs(inspection);
  await button("保存场景").click();
  const adopted=await until(async()=>{const v=await call("getStoryStage",{project_id});return v.revision>cameraEdit.revision?v:null;},"adopted camera key did not persist");
  const adoptedEnd=adopted.stage.camera.keys.find(k=>k.time===4);
  assert.equal(adoptedEnd?.position.map(v=>v.toFixed(3)).join(","),inspection);
  assert.deepEqual(adopted.stage.objects,cameraEdit.stage.objects,"adopting a camera does not edit the play");

  await editor.getByText("场景工具",{exact:true}).click();
  await button("载入示例").click();
  await seekEdge("Home",0);
  await screenshot("Forma-剧情影棚-实测");
  await page.setViewportSize({width:390,height:844});
  assert.ok(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth+2),"390px stage controls should not overflow the editor");
  await button("镜头预览").click();
  await ready();
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,behindRGB:behind,frontRGB:front,revision:adopted.revision,proof}));
}catch(e){
  console.error(JSON.stringify({url:page?.url(),errors,body:await page?.locator("body").innerText({timeout:1500}).catch(()=>null)}));
  await screenshot("story-stage-failure").catch(error=>console.error(String(error)));throw e;
}
finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
