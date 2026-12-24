import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-scripts-"));
await mkdir(resolve(fixture,"deliverables"));
const port=process.env.DIRECTOR_SKETCH_SCRIPTS_PORT??"18867";
const base="http://127.0.0.1:"+port;
const call=(name,args)=>directorCall(name,args,base);
const service=spawn(process.env.DIRECTOR_TEST_BUN??resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},
  stdio:["ignore","pipe","pipe"],
});
const stopped=new Promise(done=>service.on("close",done));
let logs="",browser;
service.stdout.on("data",chunk=>{logs+=chunk;});
service.stderr.on("data",chunk=>{logs+=chunk;});
try {
  for(let attempt=0;attempt<60;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(600)}).then(r=>r.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(attempt===59||service.exitCode!==null)throw Error(logs||"测试服务未启动");
    await delay(180);
  }
  const {id:project_id}=await call("createProject",{name:"动作脚本验证",goal:"验收画布切换",script:""});
  const shapes=Array.from({length:14},(_,i)=>({
    id:"lamp"+i,name:"灯柱 "+(i+1),kind:"rect",fill:["#f2a05a","#ffdb7f","#7adfce"][i%3],
    x:5+i*6.5,y:12,w:5,h:76,rotation:0,text:"",stroke:"#272021",border:false,shadow:false,
    opacity:100,note:"",locks:{position:false,color:false,order:false},
  }));
  await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id:"lamps",sketch:{
    title:"光阵",anchor:null,aspect:"wide",fps:30,frames:90,keyframes:[{id:"zero",frame:0,background:"#0b1b2a",
      lockBackground:false,note:"",shapes}]
  }}});
  const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath}:{channel:"msedge"});
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const button=name=>page.getByRole("button",{name,exact:true});
  const input=name=>page.getByLabel(name,{exact:true});
  const dialog=page.getByRole("dialog",{name:"动作脚本"});
  const inspect=async name=>{
    if(process.env.DIRECTOR_SCRIPT_SHOTS)await page.screenshot({path:resolve(process.env.DIRECTOR_SCRIPT_SHOTS,name+".png")});
  };
  await page.goto(base+"/?module=design&designView=sketch&project="+project_id);
  await button("动作脚本").waitFor();
  await inspect("canvas");
  await button("动作脚本").click();
  await button("全选可用").click();
  await dialog.locator("summary").first().click();
  await input("作用方式").selectOption("lamp");
  await input("脚本预览帧").fill("34");
  await button("固定对照").click();
  await button("匀速巡航").click();
  await input("方向").selectOption("out");
  await inspect("compare");
  const views=dialog.locator("svg.sketch-picture");
  assert.equal(await views.count(),2);
  const opacity=svg=>svg.locator("g[opacity]").first().getAttribute("opacity");
  assert.notEqual(await opacity(views.first()),await opacity(views.last()));
  await button("恢复对照").click();
  assert.equal(await opacity(views.first()),await opacity(views.last()));
  await button("关闭对照").click();
  await input("间隔").fill("3.5");
  async function exportFile(name){
    const download=page.waitForEvent("download");
    await button(name).click();
    return readFile(await (await download).path(),"utf8");
  }
  const json=await exportFile("导出 JSON");
  const source=await exportFile("导出 JS");
  const module=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
  assert.equal(module.value(0,0),0);
  assert.equal(module.value(13,3),1);
  const upload=text=>input("节奏文件").setInputFiles({name:"stagger.json",mimeType:"application/json",buffer:Buffer.from(text)});
  await upload('{"params":{}}');
  await dialog.getByRole("alert").waitFor();
  await button("中段提速").click();
  await upload(json);
  await dialog.getByRole("alert").waitFor({state:"hidden"});
  assert.equal(await input("间隔帧数").inputValue(),"3.5");
  await dialog.getByText("编辑节奏 JSON",{exact:true}).click();
  await input("节奏 JSON").fill("{}");
  await button("更新预览").click();
  await dialog.getByRole("alert").waitFor();
  assert.ok(await button("应用到画布").isDisabled());
  await input("节奏 JSON").fill(json);
  await button("更新预览").click();
  await button("应用到画布").click();
  await page.getByText("动作脚本 · 1",{exact:true}).waitFor();
  await button("撤销").click();
  assert.equal(await button("动作脚本").textContent(),"动作脚本");
  await button("重做").click();
  await button("保存草图").click();
  await page.getByText("草图已保存",{exact:true}).waitFor();
  const saved=(await call("getDesignSpace",{project_id})).state.sketches[0].sketch;
  assert.deepEqual(saved.motion_scripts[0].params,JSON.parse(json).params);
  assert.equal(saved.motion_scripts[0].targets.length,14);
  assert.equal(saved.keyframes.length,1);
  assert.deepEqual(saved.keyframes[0].shapes,shapes);
  await page.reload();
  await button("预览动画").click();
  await input("草图播放进度").fill("0");
  await inspect("playback");
  assert.equal(await opacity(page.locator(".sketch-stage svg.sketch-picture").first()),"0.2");
  await button("结束预览").click();
  await page.setViewportSize({width:390,height:844});
  await button("动作脚本").click();
  assert.equal(await input("间隔帧数").inputValue(),"3.5");
  await input("脚本预览帧").fill("34");
  await inspect("phone");
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await button("动作脚本").click();
  await button("移除脚本").click();
  assert.equal(await button("动作脚本").textContent(),"动作脚本");
  assert.deepEqual(errors,[]);
  console.log("PASS: script comparison, JS and JSON reuse, undo/redo, persisted native playback, mobile and removal");
} finally {
  if(browser)await browser.close();
  service.kill();await stopped;
  await rm(fixture,{recursive:true,force:true});
}
