import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/67js.mjs";

await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-workspace-"));
await mkdir(resolve(fixture,"deliverables"));
const port=process.env.DIRECTOR_SKETCH_WORKSPACE_PORT??"18862";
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
  const {id:project_id}=await call("createProject",{name:"轨道与圆 · 画布验证",goal:"验收画布切换",script:""});
  const shape=(id,name,kind,fill,x,y,w,h,rotation=0,text="")=>({
    id,name,kind,fill,x,y,w,h,rotation,text,stroke:"#272021",border:false,shadow:false,opacity:100,note:"",
    locks:{position:false,color:false,order:false}
  });
  const ring=shape("ring","轨道","ellipse","#2b2020",13,35,74,29,-13);
  const hole=shape("hole","轨道内缘","ellipse","#ece0ce",13.3,35.25,73.4,28.5,-13);
  await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id:"orbit",sketch:{
    title:"轨道与圆",anchor:null,aspect:"wide",fps:24,frames:48,keyframes:[{id:"zero",frame:0,background:"#ece0ce",
      lockBackground:false,note:"",shapes:[
        ring,hole,shape("sun","陶橙圆","ellipse","#bf5b36",36,17,30,54),
        shape("moon","卫星","ellipse","#242021",69,32,7,12.6),
        shape("title","标题","text","#2c2220",8,10,23,8,0,"轨道与圆"),
      ]}]
  }}});
  await call("upsertScene",{project_id,slug:"orbit-shot",title:"轨道镜头",intent:"验收主画布",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[],dur_frames:60});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"test"});
  await call("startRun",{id:run_id});
  const executablePath=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const sourcePage=await browser.newPage({viewport:{width:480,height:270}});
  await sourcePage.setContent('<body style="margin:0;background:#ece0ce"><svg viewBox="0 0 480 270"><ellipse cx="255" cy="147" rx="171" ry="43" transform="rotate(-13 255 147)" fill="none" stroke="#2b2020"/><circle cx="246" cy="122" r="72" fill="#bf5b36"/><circle cx="347" cy="87" r="15" fill="#242021"/></svg></body>');
  await writeFile(resolve(fixture,"deliverables","orbit.png"),await sourcePage.screenshot());
  await sourcePage.close();
  await call("addRunBatch",{run_id,note:"原片验收",outputs:[{label:"轨道镜头",ref:"deliverables/orbit.png"}]});
  await page.goto(base+`/?module=runs&run=${run_id}`);
  await page.getByRole("navigation",{name:"Forma 模块"}).waitFor();
  assert.match(await page.title(),/ · Forma$/);
  assert.equal((await fetch(base+"/api/health").then(response=>response.json())).appId,"director-desk-local");
  const review=page.getByTestId(`review-workspace-${run_id}`);
  const reviewFrame=review.getByRole("spinbutton",{name:`执行单${run_id}当前帧`});
  await reviewFrame.fill("20");
  const entry=page.getByRole("button",{name:"设计画布",exact:true}).filter({visible:true}).first();
  await entry.evaluate(node=>node.dataset.qaEntry="preserved");
  await entry.click();
  const workspace=page.getByRole("region",{name:"设计画布",exact:true});
  const canvas=workspace.getByRole("region",{name:"关键帧草图"});
  const picture=canvas.getByRole("group",{name:"关键帧画布"});
  const card=page.getByRole("button",{name:"返回工作台",exact:true});
  await picture.waitFor();
  assert.equal(await page.getByRole("dialog").count(),0);
  assert.deepEqual(await workspace.boundingBox(),{x:0,y:0,width:1440,height:960});
  assert.equal(await page.locator(".app-shell").evaluate(el=>el.inert),true);
  const tile=await card.boundingBox();
  const oldPage=await page.locator(".app-shell").boundingBox();
  assert.ok(tile.x<25&&tile.y+tile.height>940&&oldPage.width<=tile.width+1);
  const rail=canvas.getByRole("group",{name:"画布绘图工具"});
  const board=await picture.boundingBox();
  assert.ok(board.width>=800);
  assert.ok((await rail.boundingBox()).x<board.x);
  assert.ok((await canvas.getByRole("button",{name:"撤销",exact:true}).boundingBox()).y<board.y);
  if(process.env.DIRECTOR_SKETCH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_SKETCH_PROOF,"Forma-全屏画布-桌面实测.png")});
  await canvas.getByRole("button",{name:"放大画布",exact:true}).click();
  assert.equal(await canvas.getByRole("combobox",{name:"画布缩放"}).inputValue(),"125");
  assert.ok((await picture.boundingBox()).width>board.width);
  await canvas.getByRole("button",{name:"重置画布缩放",exact:true}).click();
  await canvas.getByRole("button",{name:"预览动画",exact:true}).click();
  await canvas.getByRole("slider",{name:"草图播放进度",exact:true}).waitFor();
  const preview=canvas.locator(".sketch-artboard .sketch-picture, .sketch-artboard canvas").first();
  await preview.waitFor();
  assert.ok((await preview.boundingBox()).width>=800);
  await canvas.getByRole("button",{name:"结束预览",exact:true}).click();
  await rail.getByRole("button",{name:"矩形",exact:true}).click();
  await canvas.getByRole("button",{name:"图层",exact:true}).click();
  await canvas.getByRole("complementary",{name:"图层与关系"}).getByRole("button",{name:"矩形",exact:true}).waitFor();
  await card.click();
  assert.equal(await entry.getAttribute("data-qa-entry"),"preserved");
  assert.equal(await reviewFrame.inputValue(),"20");
  assert.equal(await entry.evaluate(node=>node===document.activeElement),true);
  assert.equal((await call("getDesignSpace",{project_id})).state.sketches[0].sketch.keyframes[0].shapes.length,5);
  await entry.click();
  let layers=canvas.getByRole("button",{name:"图层",exact:true});
  await layers.click();
  await canvas.getByRole("complementary",{name:"图层与关系"}).getByRole("button",{name:"矩形",exact:true}).waitFor();
  await layers.click();
  await page.setViewportSize({width:390,height:844});
  await picture.waitFor();
  assert.equal(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  const mobileTile=await card.boundingBox();
  assert.ok(mobileTile.x<16&&mobileTile.y+mobileTile.height>830);
  if(process.env.DIRECTOR_SKETCH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_SKETCH_PROOF,"Forma-全屏画布-移动实测.png")});
  await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
  const palette=canvas.getByRole("group",{name:"添加元素"});
  await palette.waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({state:"hidden"});
  await workspace.focus();
  await page.keyboard.press("Escape");
  await workspace.waitFor({state:"hidden"});
  assert.equal(await page.locator(".app-shell").evaluate(el=>el.inert),false);
  await page.setViewportSize({width:1440,height:960});
  const toolShelf=review.locator(".review-more-tools");
  if(!await toolShelf.evaluate(el=>el.open))await toolShelf.locator(":scope > summary").click();
  await toolShelf.getByRole("button",{name:/^设计空间/}).click();
  const design=page.getByRole("dialog",{name:"设计空间",exact:true});
  await design.getByRole("button",{name:"方案与规则",exact:true}).click();
  await design.getByRole("button",{name:"设计画布",exact:true}).click();
  await picture.waitFor();
  await workspace.locator(".sketch-workspace-views summary").click();
  await workspace.getByRole("button",{name:"方案与规则",exact:true}).click();
  await workspace.getByRole("region",{name:"逐段设计",exact:true}).waitFor();
  await card.click();
  await design.getByRole("button",{name:"方案与规则",exact:true,pressed:true}).waitFor();
  assert.equal(await design.evaluate(el=>el.matches(":modal")),true);
  await design.getByRole("button",{name:/返回审片/}).click();
  await entry.click();
  await picture.waitFor();
  // Work on an independent paper without overwriting the saved original.
  await workspace.getByRole("button",{name:"新建稿纸",exact:true}).click();
  assert.equal(await picture.locator("[data-shape]").count(),0);
  await rail.getByRole("button",{name:"圆形",exact:true}).click();
  await rail.getByRole("button",{name:"打开时间轴",exact:true}).click();
  const copyTarget=canvas.getByRole("spinbutton",{name:"复制关键帧的目标时间（秒）"});
  await copyTarget.fill("1.4");
  await canvas.getByRole("button",{name:"复制到指定时间",exact:true}).click();
  await canvas.getByText("已复制到 1.4 秒（第 42 帧）",{exact:true}).waitFor();
  assert.equal(await canvas.getByRole("group",{name:"草图关键帧",exact:true}).getByRole("button").count(),2);
  const timestamp=canvas.getByRole("spinbutton",{name:"编辑位置（秒）"});
  await timestamp.fill("0");
  await timestamp.press("Enter");
  await copyTarget.fill("1.4");
  await canvas.getByRole("button",{name:"复制到指定时间",exact:true}).click();
  await canvas.getByText("目标已有关键帧，不会覆盖。请换一个时间。",{exact:true}).waitFor();
  const sourcePaperId=await workspace.getByRole("combobox",{name:"当前稿纸"}).inputValue();
  const [savedFile]=await Promise.all([page.waitForEvent("download"),canvas.getByRole("button",{name:"存为设计数据",exact:true}).click()]);
  const path=resolve(fixture,savedFile.suggestedFilename());
  await savedFile.saveAs(path);
  const payload=JSON.parse(await readFile(path,"utf8"));
  assert.equal(payload.format,"forma-sketch-paper/v1");
  assert.deepEqual(payload.sketch.keyframes.map(item=>item.frame),[0,42]);
  await workspace.getByRole("button",{name:"新建稿纸",exact:true}).click();
  assert.equal(await picture.locator("[data-shape]").count(),0);
  const paperList=workspace.getByRole("combobox",{name:"当前稿纸"});
  assert.ok((await paperList.locator("option").count())>=3,"previous local drafts are selectable");
  await paperList.selectOption(sourcePaperId);
  await picture.locator("[data-shape]").waitFor();
  await workspace.locator('input[aria-label="选择稿纸设计数据文件"]').setInputFiles(path);
  await picture.locator("[data-shape]").waitFor();
  await rail.getByRole("button",{name:"打开时间轴",exact:true}).click();
  assert.equal(await canvas.getByRole("group",{name:"草图关键帧",exact:true}).getByRole("button").count(),2);
  await canvas.getByRole("button",{name:"保存草图",exact:true}).click();
  await canvas.getByText("草图已保存",{exact:true}).waitFor();
  const result=await call("getDesignSpace",{project_id});
  assert.equal(result.state.sketches.find(item=>item.id==="orbit").sketch.keyframes[0].shapes.length,5);
  assert.deepEqual(result.state.sketches.find(item=>item.id!=="orbit").sketch.keyframes.map(item=>item.frame),[0,42]);
  // Create and revise a complete action without opening the frame editor.
  await workspace.getByRole("button",{name:"新建稿纸",exact:true}).click();
  await rail.getByRole("button",{name:"圆形",exact:true}).click();
  const action=canvas.getByRole("group",{name:"设计动作",exact:true});
  await canvas.getByRole("button",{name:"设计动作",exact:true}).click();
  assert.equal(await canvas.locator(".sketch-keyframes").evaluate(el=>el.open),false);
  await action.getByRole("combobox",{name:"动作路线"}).selectOption("arc");
  await action.getByRole("combobox",{name:"动作节奏"}).selectOption("settle");
  await action.getByRole("button",{name:"在画布点终点"}).click();
  const imageBox=await picture.boundingBox();
  await picture.click({position:{x:imageBox.width*.72,y:imageBox.height*.47}});
  await picture.locator("[data-motion-route]").waitFor();
  const x=Number(await action.getByRole("spinbutton",{name:"终点横向位置"}).inputValue());
  assert.ok(Math.abs(x-72)<1);
  if(process.env.DIRECTOR_SKETCH_PROOF) {
    await action.scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(process.env.DIRECTOR_SKETCH_PROOF,"Forma-怎么动-实测.png")});
  }
  await action.getByRole("button",{name:"生成动作并预览"}).click();
  const actionPlayhead=canvas.getByRole("slider",{name:"动作播放头"});
  await actionPlayhead.waitFor();
  assert.equal(await actionPlayhead.getAttribute("max"),"60");
  const sample=canvas.locator(".motion-replay [data-shape]").first();
  const fromTransform=await sample.getAttribute("transform");
  await actionPlayhead.focus();
  await actionPlayhead.press("End");
  const toTransform=await sample.getAttribute("transform");
  assert.notEqual(fromTransform,toTransform,"the SVG preview moves the selected circle");
  await action.getByRole("spinbutton",{name:"动作时长（秒）"}).fill("1");
  await action.getByRole("button",{name:"更新动作并预览"}).click();
  assert.equal(await actionPlayhead.getAttribute("max"),"30");
  await actionPlayhead.focus();
  await actionPlayhead.press("End");
  assert.equal(await sample.getAttribute("transform"),toTransform,"retiming keeps the original destination");
  await canvas.getByRole("button",{name:"保存草图",exact:true}).click();
  await canvas.getByText("草图已保存",{exact:true}).waitFor();
  const savedAction=(await call("getDesignSpace",{project_id})).state.sketches.find(item=>item.sketch.keyframes[1]?.shapes[0]?.motion?.authored);
  assert.deepEqual(savedAction.sketch.keyframes.map(f=>f.frame),[0,30]);
  assert.equal(savedAction.sketch.keyframes[1].shapes[0].motion.path_lift,12);
  assert.equal(await canvas.locator(".sketch-keyframes").evaluate(el=>el.open),false);
  assert.deepEqual(errors,[]);
  console.log("PASS: full-window canvas, real return thumbnail, drawing tools, zoom, draft continuity, mobile, Escape and focus, exact keyframe copy, paper JSON round-trip, and click-to-create arc with in-place retiming");
} finally {
  if(browser)await browser.close();
  service.kill();await stopped;
  await rm(fixture,{recursive:true,force:true});
}
