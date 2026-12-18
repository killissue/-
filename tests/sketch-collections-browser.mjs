import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-collection-ui-"));
const port=process.env.DIRECTOR_COLLECTION_TEST_PORT ?? "18857";
const base="http://127.0.0.1:"+port;
const call=(name,args={})=>directorCall(name,args,base);
const service=spawn(resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},
  stdio:["ignore","pipe","pipe"],
});
const stopped=new Promise(done=>service.once("close",done));
let browser,page,passed=false,logs="";
service.stdout.on("data",chunk=>{logs+=chunk;});
service.stderr.on("data",chunk=>{logs+=chunk;});
try {
  for(let i=0;i<50;i++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(500)}).then(r=>r.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(i===49||service.exitCode!==null)throw Error(logs||"服务未启动");
    await delay(200);
  }
  await fetch(base+"/api/backup",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(async r=>assert.ok(r.ok,await r.text()));
  const {id:from}=await call("createProject",{name:"原始画布",goal:"逐元素参考",script:""});
  const {id:to}=await call("createProject",{name:"新项目画布",goal:"跨项目重用",script:""});
  const slug="canvas-test-skill";
  await call("upsertCapability",{slug,name:"画布测试 Skill",description:"",version:"1",repo_url:"",license:"",attribution:"",
    kind:"skill",status:"registered-manual",interfaces:[],inputs:"",outputs:"",checks:[],triggers:[],notes:""});
  const resource="public-sign-figure";
  const usageBefore=await Promise.all([call("getCapabilityUsage"),call("getDesignResourceUsage")]);
  const executablePath=process.env.DIRECTOR_COLLECTION_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1500,height:1020}});
  const canvas=page.getByRole("region",{name:"关键帧草图",exact:true});
  const picture=canvas.getByRole("group",{name:"关键帧画布",exact:true});
  const palette=canvas.getByRole("group",{name:"添加元素"});
  const layers=canvas.locator(".sketch-layer-list");
  const button=name=>canvas.getByRole("button",{name,exact:true});
  const open=async id=>{
    await page.goto(base+"/?module=runs&project="+id);
    await page.getByRole("button",{name:"设计画布",exact:true}).click();
    await picture.waitFor();
  };
  const dropAt=async (source,x,y)=>{
    const bounds=await picture.boundingBox();
    assert.ok(bounds);
    await source.dragTo(picture,{targetPosition:{x:Math.round(bounds.width*x),y:Math.round(bounds.height*y)}});
  };
  const current=async id=>(await call("getDesignSpace",{project_id:id})).state.sketches.at(-1).sketch;
  await open(from);
  assert.equal(await button("画布专注布局").count(),0);
  assert.equal(await palette.isVisible(),false);
  await button("插入元素").click();
  assert.equal(await palette.isVisible(),true);
  for (const width of [390,836,1500]) {
    await page.setViewportSize({width,height:width===1500?1020:780});
    await button("插入元素").scrollIntoViewIfNeeded();
    const popup=await palette.boundingBox();
    assert.ok(popup.x>=0&&popup.x+popup.width<=width+1);
    if(process.env.DIRECTOR_TOOLS_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_TOOLS_PROOF,"insert-"+width+".png")});
  }
  await page.keyboard.press("Escape");
  assert.equal(await palette.isVisible(),false);
  await button("插入元素").click();
  await dropAt(palette.getByRole("button",{name:"矩形",exact:true}),.28,.26);
  await button("图层").click();
  await layers.getByRole("button",{name:"矩形",exact:true}).waitFor();
  assert.equal(await palette.isVisible(),false);
  await button("调整位置").click();
  assert.equal(await canvas.getByRole("spinbutton",{name:"横向位置",exact:true}).evaluate(node=>node===document.activeElement),true);
  await button("打开时间轴").click();
  assert.equal(await canvas.locator(".sketch-keyframes").evaluate(node=>node.open),true);
  await canvas.locator(".sketch-keyframes > summary").click();
  assert.equal(await canvas.getByText("绑定设计资源",{exact:true}).isVisible(),false);
  await canvas.getByText("制作参考",{exact:true}).click();
  await canvas.getByText("绑定设计资源",{exact:true}).click();
  await canvas.getByRole("searchbox",{name:"搜索设计资源"}).fill("公共标志小人");
  await canvas.getByRole("checkbox",{name:/公共标志小人/}).check();
  await canvas.getByText("绑定设计资源 · 1",{exact:true}).waitFor();
  await button("插入元素").click();
  await dropAt(palette.getByRole("button",{name:"圆形",exact:true}),.7,.61);
  await layers.getByRole("button",{name:"圆形",exact:true}).waitFor();
  assert.equal(await canvas.getByText("绑定 Skill",{exact:true}).isVisible(),false);
  await canvas.getByText("制作参考",{exact:true}).click();
  await canvas.getByText("绑定 Skill",{exact:true}).click();
  await canvas.getByRole("combobox",{name:"已登记 Skill"}).selectOption(slug);
  await button("追加").click();
  await canvas.getByText("绑定 Skill · 1",{exact:true}).waitFor();
  await picture.scrollIntoViewIfNeeded();
  await button("框选").click();
  const bounds=await picture.boundingBox();
  assert.ok(bounds);
  await page.mouse.move(bounds.x+bounds.width*.1,bounds.y+bounds.height*.1);
  await page.mouse.down();
  await page.mouse.move(bounds.x+bounds.width*.86,bounds.y+bounds.height*.84,{steps:8});
  await page.mouse.up();
  await canvas.getByText(/已选 2 个元素/).waitFor();
  await button("左对齐").click();
  await canvas.getByText("所选元素已左对齐",{exact:true}).waitFor();
  await button("顶对齐").click();
  await canvas.getByText("所选元素已顶对齐",{exact:true}).waitFor();
  for (let i=0;i<2;i++) {
    await button("撤销").click();
  }
  await button("收藏").click();
  const collectedElements=canvas.getByRole("group",{name:"要收录的元素"}).getByRole("checkbox",{checked:true});
  await collectedElements.last().waitFor();
  assert.equal(await collectedElements.count(),2);
  await canvas.getByRole("textbox",{name:"收藏名称"}).fill("逐元素收藏验证");
  await button("插入元素").click();
  await button("收藏").click();
  assert.equal(await collectedElements.count(),2);
  assert.equal(await canvas.getByRole("textbox",{name:"收藏名称"}).inputValue(),"逐元素收藏验证");
  if(process.env.DIRECTOR_TOOLS_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_TOOLS_PROOF,"favorites.png")});
  await button("确认收录").click();
  await canvas.getByText("已收录到媒体与草图收藏",{exact:true}).waitFor();
  await button("保存草图").click();
  await canvas.getByText("草图已保存",{exact:true}).waitFor();
  const original=(await current(from)).keyframes[0].shapes;
  assert.deepEqual(original.map(shape=>shape.references),[
    {resources:[{id:resource,title:"公共标志小人"}],skills:[]},{resources:[],skills:[slug]}
  ]);
  assert.ok(Math.abs(original[0].x+original[0].w/2-28)<1);
  assert.ok(Math.abs(original[1].y+original[1].h/2-61)<1);
  const originals=(await call("listCollections",{kind:"shapes"})).items;
  assert.deepEqual(originals[0].design.shapes,original);

  await open(to);
  await button("收藏").click();
  await canvas.getByText("逐元素收藏验证",{exact:true}).click();
  // Keep the collection control and the canvas onscreen together for native drag.
  await page.setViewportSize({width:1500,height:1400});
  const insertButton=button("插入本帧");
  await insertButton.evaluate(el=>el.scrollIntoView({block:"center"}));
  const dropBounds=await picture.boundingBox();
  await insertButton.hover();
  await page.mouse.down();
  await page.mouse.move(dropBounds.x+dropBounds.width*.76,dropBounds.y+dropBounds.height*.90,{steps:18});
  await page.mouse.up();
  await canvas.getByText(/已选 2 个元素/).waitFor();
  await canvas.getByRole("button",{name:"画布设置",exact:true}).click();
  await canvas.getByText("后台渲染",{exact:true}).click();
  await button("提交草图预演任务").click();
  await canvas.getByText(/草图预演任务已提交/).waitFor();
  const state=(await call("getDesignSpace",{project_id:to})).state;
  const copied=state.sketches[0].sketch.keyframes[0].shapes;
  assert.deepEqual(copied.map(shape=>shape.references),original.map(shape=>shape.references));
  assert.notDeepEqual(copied.map(shape=>shape.id),original.map(shape=>shape.id));
  assert.ok(Math.abs((copied[1].x-copied[0].x)-(original[1].x-original[0].x))<.0001);
  assert.notEqual(copied[0].x,original[0].x);
  const {renders:[run]}=await call("listSketchRenders",{project_id:to,sketch_id:state.sketches[0].id});
  const {runs:[detail]}=await call("listRuns",{run_id:run.run_id});
  const frozen=await call("getSketchRenderRequest",{run_id:run.run_id,key:detail.steps[0].key});
  assert.deepEqual(frozen.sketch.keyframes[0].shapes,copied);
  assert.deepEqual((await call("getCollection",{id:originals[0].id})).design.shapes,original);
  assert.deepEqual(await Promise.all([call("getCapabilityUsage"),call("getDesignResourceUsage")]),usageBefore);
  passed=true;
  console.log("画布验证通过：工具拖入、逐元素绑定、框选收藏、跨项目拖入、冻结草图保留引用，使用次数不变。");
} finally {
  if(!passed&&page)await page.screenshot({path:resolve(fixture,"failure.png")}).catch(()=>{});
  await browser?.close();
  if(service.exitCode===null)service.kill();
  await stopped;
  if(!passed)console.error(logs,fixture);
  else await rm(fixture,{recursive:true,force:true});
}
