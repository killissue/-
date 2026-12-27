import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const fixture = mkdtempSync(resolve(root, "work/review-browser-"));
const media = resolve(fixture, "media"); mkdirSync(media);
copyFileSync("library/试跑证据/trial/look-hero.png", resolve(media, "preview.png"));
copyFileSync("library/试跑证据/trial/render-hero4.png", resolve(media, "revised.png"));
const port = process.env.DIRECTOR_REVIEW_TEST_PORT || "18736";
const base = `http://127.0.0.1:${port}`;
const data = resolve(fixture, "data");
let logs = "";
const service = spawn(process.env.DIRECTOR_TEST_BUN || resolve(root, "node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], { cwd:root, windowsHide:true, env:{ ...process.env, DIRECTOR_PORT:port, DIRECTOR_DATA_DIR:data, DIRECTOR_DELIVERABLES_DIR:media }, stdio:["ignore","pipe","pipe"] });
service.stdout.on("data", (chunk) => { logs += chunk; });
service.stderr.on("data", (chunk) => { logs += chunk; });
async function waitFor(check, label, timeout=15000) {
  const start=Date.now();
  while(Date.now()-start<timeout) { try { const result=await check(); if(result) return result; } catch {} await new Promise((done)=>setTimeout(done,100)); }
  throw new Error(`Timed out: ${label}\n${logs}`);
}
async function call(action,args={},ok=true) {
  const response=await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const value=await response.json();
  if(ok && (!response.ok || !value.ok)) throw new Error(JSON.stringify(value));
  if(!ok) { assert.equal(response.ok,false); return value; }
  return value.data;
}
let browser;
try {
  await waitFor(async()=>{
    const response=await fetch(base+"/api/health");
    return response.ok && (await response.json()).database===resolve(data,"app.db");
  },"test service");
  await call("importAll", { json: readFileSync(resolve(root, "tests/fixtures/synthetic-legacy-export.json"), "utf8") });
  browser=await chromium.launch(process.env.DIRECTOR_TEST_BROWSER?{executablePath:process.env.DIRECTOR_TEST_BROWSER,headless:true}:{channel:"msedge",headless:true});
  const context=await browser.newContext({viewport:{width:1560,height:1100}});
  const page=await context.newPage();
  await page.bringToFront();
  const errors=[];
  page.on("pageerror",(error)=>errors.push(error.message));
  // Fixed, locally generated canvas clip avoids background-tab MediaRecorder flakiness.
  copyFileSync(resolve(root,"tests/fixtures/review-sample.webm"),resolve(media,"sample.webm"));
  await call("addRunBatch",{run_id:2,note:"Browser test fixture",outputs:[{label:"审片测试静帧（t=1.0s）",ref:"deliverables/preview.png"},{label:"测试视频",ref:"deliverables/sample.webm"}],covers:["comp"],responds_to:[]});
  const originalRun=(await call("listRuns",{run_id:2})).runs[0];
  const contextProject=await call("createProject",{name:"独立架构上下文项目",goal:"验证多项目工作台上下文",script:""});
  const contextRun=await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:contextProject.id,title:"独立活动执行单",acceptance_checks:["媒体校验"]});
  const failedRun=await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:contextProject.id,title:"独立失败执行单"});
  for(const id of [contextRun.id,failedRun.id]) {
    await call("planRunSteps",{run_id:id,steps:[{key:"inspect",title:"验证上下文",tool:"Playwright"}]});
    await call("claimRun",{id,claimed_by:"fixture"});await call("startRun",{id});
    await call("updateRunStep",{run_id:id,key:"inspect",status:"running",note:"fixture operation"});
  }
  await call("failRun",{id:failedRun.id,failure_reason:"独立验收故障"});
  const range=await fetch(base+"/deliverables/sample.webm",{headers:{Range:"bytes=0-15"}});
  assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,16);
  await page.goto(base+"/?module=runs&run=2",{waitUntil:"domcontentloaded"});
  const review=page.getByTestId("review-workspace-2");await review.waitFor();
  await waitFor(()=>review.locator("video").evaluate((element)=>element.readyState>=2),"video metadata");
  const frameInput=review.getByRole("spinbutton",{name:"执行单2当前帧"});
  await review.focus();
  await page.keyboard.press("Space");
  await waitFor(async()=>Number(await frameInput.inputValue())>3,"video playhead");
  await review.getByRole("button",{name:"暂停预览",exact:true}).click();
  const before=Number(await frameInput.inputValue());
  await review.getByRole("button",{name:"前进一帧",exact:true}).click();
  assert.equal(Number(await frameInput.inputValue()),before+1);
  const retainedFrame=await frameInput.inputValue();
  const retainedAsset=await review.getByRole("combobox",{name:"执行单2预览产物"}).inputValue();
  const navigation=page.getByRole("navigation",{name:"Forma 模块"});
  await navigation.getByRole("link",{name:"Forma · AI 执行进度",exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get("run"),"2");
  // 当前项目只有一个执行单时界面省略切换器；仍须显示正确的执行单。
  await page.locator(".execution-project").getByText(/执行单 #2/).waitFor();
  const switcher=page.getByRole("combobox",{name:"当前AI进度执行单"});
  if(await switcher.count()) assert.equal(await switcher.inputValue(),"2");
  assert.equal(await review.isVisible(),false);
  await navigation.getByRole("button",{name:/^工作台/}).click();
  assert.equal(await frameInput.inputValue(),retainedFrame);
  assert.equal(await review.getByRole("combobox",{name:"执行单2预览产物"}).inputValue(),retainedAsset);
  assert.equal(await review.locator(".review-header button").count(),0);
  assert.equal(await review.locator(".review-corner-actions button").count(),4);
  for(const [name,panel,pref] of [["批次与素材",".review-library","studio_library"],["批注面板",".review-inspector","studio_inspector"]]) {
    const corner=review.getByRole("button",{name,exact:true});
    const wasOpen=await corner.getAttribute("aria-expanded")==="true";
    await corner.press("Enter");
    await waitFor(async()=>(await review.locator(panel).count()>0)===!wasOpen,`${name} corner toggle`).catch(async error=>{ console.error(JSON.stringify({name,wasOpen,expanded:await corner.getAttribute("aria-expanded"),preferences:await call("getPreferences",{})}));await review.screenshot({path:resolve(fixture,"corner-failure.png")});throw error; });
    await waitFor(async()=>{const p=(await call("getPreferences",{})).preferences;return pref==="studio_library"?p[pref]===(wasOpen?"hide":"show"):p[pref]===!wasOpen;},`${name} preference`);
    await corner.click();
    await waitFor(async()=>(await review.locator(panel).count()>0)===wasOpen,`${name} corner restore`);
    await waitFor(async()=>{const p=(await call("getPreferences",{})).preferences;return pref==="studio_library"?p[pref]===(wasOpen?"show":"hide"):p[pref]===wasOpen;},`${name} restored preference`);
  }
  await review.getByRole("button",{name:"放大审片",exact:true}).click();
  await waitFor(()=>page.evaluate(()=>!!document.fullscreenElement),"corner fullscreen");
  assert.equal(await frameInput.inputValue(),retainedFrame);
  await review.getByRole("button",{name:"工作台设置",exact:true}).click();
  await page.getByRole("dialog",{name:"工作台设置",exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  await page.getByRole("button",{name:"返回审片 ×",exact:true}).click();
  assert.equal(await frameInput.inputValue(),retainedFrame);
  assert.equal(await review.getByRole("combobox",{name:"执行单2预览产物"}).inputValue(),retainedAsset);
  await review.locator(".review-more-tools > summary").click();
  for(const label of ["视觉规划","评价与复盘","方案对比","能力与资料"]) {
    await review.getByRole("button",{name:label+" ↗",exact:true}).click();
    await page.getByRole("dialog",{name:label,exact:true}).waitFor();
    if(label==="视觉规划") assert.equal(await page.getByRole("dialog").getByRole("combobox",{name:"规划所属项目",exact:true}).inputValue(),String(originalRun.project_id));
    if(label==="评价与复盘") assert.equal(await page.getByRole("dialog").getByRole("combobox",{name:"评价所属项目",exact:true}).inputValue(),String(originalRun.project_id));
    if(label==="方案对比") { await page.getByRole("dialog").getByRole("button",{name:"＋ 新建对比",exact:true}).click();assert.equal(await page.getByRole("dialog").getByRole("combobox",{name:"选场景的项目",exact:true}).inputValue(),String(originalRun.project_id)); }
    assert.equal(new URL(page.url()).searchParams.get("module"),"runs");
    await page.getByRole("button",{name:"返回审片 ×",exact:true}).click();
    assert.equal(await frameInput.inputValue(),retainedFrame);
    assert.equal(await review.getByRole("combobox",{name:"执行单2预览产物"}).inputValue(),retainedAsset);
  }
  const ruler=review.getByRole("slider",{name:"审片播放头"});
  const bounds=await ruler.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.15,bounds.y+20);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.75,bounds.y+20,{steps:8});await page.mouse.up();
  assert.ok(Math.abs(Number(await frameInput.inputValue())-180)<=2);
  await review.getByText("这个时刻没有对应画面",{exact:true}).waitFor();
  assert.equal(await review.getByRole("button",{name:"标注工具",exact:true}).isDisabled(),true);
  await frameInput.fill("15");
  await waitFor(async()=>Math.abs(await review.locator("video").evaluate((element)=>element.currentTime)-.5)<.05,"video seek");
  await ruler.focus(); await page.keyboard.press("ArrowRight"); assert.equal(Number(await frameInput.inputValue()),16);
  await review.getByRole("combobox",{name:"执行单2预览产物"}).selectOption("batch-4:deliverables/preview.png");
  await waitFor(()=>review.locator(".review-viewers img").first().evaluate((element)=>element.complete&&element.naturalWidth>0),"still preview");
  assert.equal(Number(await frameInput.inputValue()),30);
  await review.getByRole("button",{name:"标注工具",exact:true}).click();
  await review.getByRole("button",{name:"点画面批注",exact:true}).click();
  const hit=review.getByRole("button",{name:"在画面标记位置，方向键移动，回车确认"});
  const mediaBounds=await hit.boundingBox();
  await hit.click({position:{x:mediaBounds.width*.3,y:mediaBounds.height*.4}});
  await waitFor(()=>review.getByRole("textbox",{name:"执行单2画面批注内容"}).evaluate(element=>document.activeElement===element),"point annotation transfers focus to its editor");
  const suggestions = review.locator(".review-draft details").filter({has:page.getByText("审片核对建议",{exact:true})});
  const suggestionToggle = suggestions.locator("summary");
  const suggestionButton = suggestions.getByRole("button",{name:"主动 AI",exact:true});
  assert.equal(await suggestions.evaluate(details=>details.open),false);
  assert.equal(await suggestionButton.isVisible(),false);
  await suggestionToggle.press("Enter");
  await suggestionButton.waitFor();
  await suggestionToggle.click();
  await suggestionButton.waitFor({state:"hidden"});
  await review.getByRole("textbox",{name:"执行单2画面批注内容"}).fill("调整白球高光（审片验收）");
  await review.getByRole("button",{name:"保存批注",exact:true}).click();
  let annotation=await waitFor(async()=>{const result=await call("listAnnotations",{run_id:2});return result.annotations.find((item)=>item.text==="调整白球高光（审片验收）");},"saved annotation");
  assert.equal(annotation.anchor.frame,30);assert.ok(Math.abs(annotation.anchor.x-.3)<.02);assert.ok(Math.abs(annotation.anchor.y-.4)<.02);
  await review.getByRole("textbox",{name:`跟进批注${annotation.id}`}).fill("补充：保持红块颜色不变");
  await review.getByRole("button",{name:"发送跟进",exact:true}).click();
  await review.getByText("补充：保持红块颜色不变",{exact:true}).waitFor();
  await review.getByRole("button",{name:"修改要求",exact:true}).click();
  await review.getByRole("textbox",{name:"新批注要求",exact:true}).fill("调整白球高光，并保留红块颜色");
  await review.getByRole("button",{name:"保存新要求",exact:true}).click();
  annotation=await waitFor(async()=>{const result=await call("listAnnotations",{run_id:2});const item=result.annotations.find((item)=>item.id===annotation.id);return item.req_version===2?item:null;},"new requirement version");
  const batch={run_id:2,note:"按批注重渲",outputs:[{label:"重渲静帧（t=1.0s）",ref:"deliverables/revised.png"}],covers:["comp"],responds_to:[annotation.id]};
  const stale=await call("addRunBatch",{...batch,response_versions:{[annotation.id]:1}},false);assert.match(stale.error,/当前 v2/);
  await call("addRunBatch",{...batch,response_versions:{[annotation.id]:2}});
  await review.getByRole("button",{name:"对照第 5 批回应",exact:true}).click();
  await waitFor(async()=>await review.locator(".review-viewers img").count()===2,"comparison views");
  assert.match(await review.locator(".review-viewers img").first().getAttribute("src"),/preview.png/);assert.match(await review.locator(".review-viewers img").nth(1).getAttribute("src"),/revised.png/);
  await review.getByRole("button",{name:"确认已解决",exact:true}).click();
  await review.getByRole("button",{name:"重新打开",exact:true}).waitFor();
  await review.screenshot({path:resolve(fixture,"review-desktop.png")});
  await review.getByRole("button",{name:"重新打开",exact:true}).click();
  await page.reload({waitUntil:"domcontentloaded"});
  await review.locator(".review-annotation-list button").filter({hasText:"调整白球高光，并保留红块颜色"}).click();
  await review.getByText("补充：保持红块颜色不变",{exact:true}).waitFor();
  await review.getByText("已替换的要求",{exact:true}).waitFor();
  const pin=review.getByRole("button",{name:`画面批注 #${annotation.id}：调整白球高光，并保留红块颜色`});await pin.waitFor();
  for(const width of [390,320]) {
    await page.setViewportSize({width,height:900});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    if(overflow>1) { writeFileSync(resolve(fixture,`overflow-${width}.json`),JSON.stringify(await page.evaluate(()=>Array.from(document.querySelectorAll("body *")).map((el)=>({tag:el.tagName,class:el.className,rect:el.getBoundingClientRect().toJSON()})).filter((item)=>item.rect.right>innerWidth+1)),null,2));await page.screenshot({path:resolve(fixture,`overflow-${width}.png`),fullPage:true}); }
    assert.ok(overflow<=1,`Mobile overflow at ${width}: ${overflow}`);
    const point=await pin.boundingBox();const image=await review.locator(".review-media-box").first().boundingBox();
    assert.ok(Math.abs((point.x+point.width/2-image.x)/image.width-.3)<.02);
    assert.ok(Math.abs((point.y+point.height/2-image.y)/image.height-.4)<.02);
  }
  await review.screenshot({path:resolve(fixture,"review-mobile.png")});
  await page.goto(base+"/?module=settings",{waitUntil:"domcontentloaded"});
  await page.getByRole("combobox",{name:"界面主题",exact:true}).selectOption("dark");
  await waitFor(()=>page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme==="dark"),"dark theme");
  await page.emulateMedia({colorScheme:"light"});
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),"dark");
  await waitFor(async()=>!await page.getByRole("combobox",{name:"界面主题",exact:true}).isDisabled(),"theme saved");
  await page.getByRole("combobox",{name:"界面主题",exact:true}).selectOption("system");
  await waitFor(()=>page.evaluate(()=>document.querySelector('meta[name="color-scheme"]').content==="light dark"),"system scheme");
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await waitFor(() => page.evaluate(scheme => {
      const token = getComputedStyle(document.documentElement).getPropertyValue("--bg-" + scheme).trim();
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = token;
      return token && getComputedStyle(document.body).backgroundColor === swatch.style.backgroundColor;
    }, colorScheme), "system " + colorScheme + " update");
  }
  await waitFor(async()=>!await page.getByRole("combobox",{name:"界面主题",exact:true}).isDisabled(),"system setting saved");
  await page.getByRole("combobox",{name:"界面主题",exact:true}).selectOption("dark");
  await waitFor(async()=>!await page.getByRole("combobox",{name:"界面密度",exact:true}).isDisabled(),"dark setting saved");
  await page.getByRole("combobox",{name:"界面密度",exact:true}).selectOption("compact");
  await waitFor(()=>page.evaluate(()=>document.documentElement.dataset.density==="compact"),"compact density");
  await page.getByRole("combobox",{name:"默认播放速度",exact:true}).selectOption("0.5");
  await waitFor(async()=>!await page.getByRole("checkbox",{name:"视频默认静音",exact:true}).isDisabled(),"settings saved");
  await page.getByRole("checkbox",{name:"视频默认静音",exact:true}).uncheck();
  await waitFor(async()=>!await page.getByRole("checkbox",{name:"默认显示批注标记",exact:true}).isDisabled(),"mute setting saved");
  await page.getByRole("checkbox",{name:"默认显示批注标记",exact:true}).uncheck();
  await waitFor(async()=>!await page.getByRole("combobox",{name:"界面主题",exact:true}).isDisabled(),"marker setting saved");
  await page.reload({waitUntil:"domcontentloaded"});
  assert.equal(await page.getByRole("combobox",{name:"界面主题",exact:true}).inputValue(),"dark");
  assert.equal(await page.getByRole("combobox",{name:"界面密度",exact:true}).inputValue(),"compact");
  assert.equal(await page.getByRole("combobox",{name:"默认播放速度",exact:true}).inputValue(),"0.5");
  await page.getByRole("button",{name:"立即备份",exact:true}).click();
  await page.getByText(/已备份：/).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await page.screenshot({path:resolve(fixture,"settings-mobile.png"),fullPage:true});
  await page.getByRole("button",{name:"导航",exact:true}).click();
  await page.getByRole("navigation",{name:"Forma 模块"}).getByRole("button",{name:/^工作台/}).click();
  await page.getByRole("combobox",{name:"当前审片执行单",exact:true}).selectOption("2");
  await review.waitFor();
  await review.getByRole("combobox",{name:"执行单2预览产物"}).selectOption("batch-4:deliverables/sample.webm");
  await waitFor(()=>review.locator("video").evaluate((element)=>element.readyState>=2),"video after settings");
  assert.equal(await review.locator("video").evaluate((element)=>element.playbackRate),.5);
  assert.equal(await review.locator("video").evaluate((element)=>element.muted),false);
  // 紧凑播放栏默认收起设置，先打开再核对选择值。
  const options=review.locator(".review-playback-options");
  if(!(await options.evaluate(element=>element.open))) await options.locator("summary").click();
  assert.equal(await review.getByRole("combobox",{name:"审片播放速度"}).inputValue(),"0.5");
  await page.setViewportSize({width:1560,height:1100});
  await page.goto(base+"/?module=settings",{waitUntil:"domcontentloaded"});
  await page.screenshot({path:resolve(fixture,"settings-desktop.png"),fullPage:true});
  await page.goto(base+"/?module=overview",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"创作总览",exact:true}).waitFor();
  await page.screenshot({path:resolve(fixture,"dashboard-desktop.png"),fullPage:true});
  const touchContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const touch=await touchContext.newPage();await touch.goto(base+"/?module=runs&run=2",{waitUntil:"domcontentloaded"});
  const touchReview=touch.getByTestId("review-workspace-2");await touchReview.waitFor();
  for(const corner of await touchReview.locator(".review-corner").all()) { const box=await corner.boundingBox();assert.ok(box.width>=44&&box.height>=44); }
  await touchReview.getByRole("combobox",{name:"执行单2预览产物"}).selectOption("batch-4:deliverables/preview.png");
  await waitFor(()=>touchReview.locator(".review-viewers img").evaluate((element)=>element.complete&&element.naturalWidth>0),"touch media");
  await touchReview.getByRole("button",{name:"标注工具",exact:true}).tap();
  await touchReview.getByRole("button",{name:"点画面批注",exact:true}).tap();
  const touchHit=touchReview.getByRole("button",{name:"在画面标记位置，方向键移动，回车确认"});const touchBox=await touchHit.boundingBox();
  await touchHit.tap({position:{x:touchBox.width*.4,y:touchBox.height*.5}});
  await touchReview.getByRole("textbox",{name:"执行单2画面批注内容"}).waitFor();
  const touchPin=await touchReview.locator(".review-pin.is-draft").boundingBox();assert.ok(touchPin.width>=44);
  assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await touchReview.screenshot({path:resolve(fixture,"review-touch.png")});
  await touchReview.getByRole("button",{name:"取消批注",exact:true}).tap();
  await touchReview.getByRole("button",{name:"标注工具",exact:true}).tap();
  await touchReview.getByRole("button",{name:"选区标注",exact:true}).tap();
  const touchRegion=touchReview.getByRole("button",{name:"在画面框选",exact:true});
  await touchRegion.scrollIntoViewIfNeeded();
  const touchArea=await touchRegion.boundingBox();
  const cdp=await touchContext.newCDPSession(touch);
  const touchAt=(x,y)=>({x:touchArea.x+x*touchArea.width,y:touchArea.y+y*touchArea.height});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[touchAt(.7,.7)]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[touchAt(.29,.24)]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await touchReview.locator('.review-mark-outline[data-geometry="rectangle"][data-state="draft"]').waitFor();
  await touchReview.getByRole("button",{name:"取消批注",exact:true}).tap();
  await cdp.detach();
  await touchContext.close();
  await page.goto(base+"/?module=runs&run=2",{waitUntil:"domcontentloaded"});
  await review.waitFor();
  const preservedFrame=await review.getByRole("spinbutton",{name:"执行单2当前帧"}).inputValue();
  await review.getByRole("button",{name:"工作台设置",exact:true}).click();
  const layoutSettings=page.getByRole("dialog",{name:"工作台设置",exact:true});await layoutSettings.waitFor();
  assert.equal(await layoutSettings.getByText("本机存储与备份",{exact:true}).count(),0);
  assert.equal(await layoutSettings.getByRole("link",{name:"数据管理",exact:true}).count(),0);
  assert.equal(await layoutSettings.getByRole("link",{name:"日志",exact:true}).count(),0);
  await layoutSettings.getByRole("checkbox",{name:"显示时间轴缩略图",exact:true}).uncheck();
  await waitFor(async()=>!(await call("getPreferences",{})).preferences.studio_filmstrip,"saved filmstrip visibility");
  await layoutSettings.getByRole("combobox",{name:"批次与素材栏",exact:true}).selectOption("hide");
  await waitFor(async()=>(await call("getPreferences",{})).preferences.studio_library==="hide","saved library visibility");
  await page.getByRole("button",{name:"返回审片 ×",exact:true}).click();
  assert.equal(await review.locator(".review-library").count(),0);
  assert.equal(await review.locator(".review-filmstrip").count(),0);
  assert.equal(await review.getByRole("spinbutton",{name:"执行单2当前帧"}).inputValue(),preservedFrame);
  await page.reload({waitUntil:"domcontentloaded"});await review.waitFor();
  assert.equal(await review.locator(".review-library").count(),0);
  await review.getByRole("button",{name:"工作台设置",exact:true}).click();
  await layoutSettings.getByRole("button",{name:"恢复默认工作台布局",exact:true}).click();
  await waitFor(async()=>(await call("getPreferences",{})).preferences.studio_library==="auto","default layout restored");
  await page.getByRole("button",{name:"返回审片 ×",exact:true}).click();
  assert.equal(await review.locator(".review-batch-track").count(),1);
  // One selected run follows review, progress, URL, refresh and both history directions.
  const projectPicker=page.locator(".runs-project-picker select");
  const initialProject=await projectPicker.inputValue();
  await projectPicker.selectOption(String(contextProject.id));
  await page.getByRole("combobox",{name:"当前审片执行单",exact:true}).selectOption(String(contextRun.id));
  await page.getByTestId(`review-workspace-${contextRun.id}`).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("run"),String(contextRun.id));
  await projectPicker.selectOption(initialProject);
  await review.waitFor();
  await page.goBack();await page.getByTestId(`review-workspace-${contextRun.id}`).waitFor();
  assert.equal(await page.getByRole("combobox",{name:"当前审片执行单",exact:true}).inputValue(),String(contextRun.id));
  await page.goForward();await review.waitFor();assert.equal(await page.getByRole("combobox",{name:"当前审片执行单",exact:true}).inputValue(),"2");
  await page.reload({waitUntil:"domcontentloaded"});await review.waitFor();assert.equal(new URL(page.url()).searchParams.get("run"),"2");
  await page.goto(`${base}/?module=overview&run=${contextRun.id}`,{waitUntil:"domcontentloaded"});
  await page.getByRole("combobox",{name:"当前AI进度执行单"}).waitFor();
  assert.equal(await page.getByRole("combobox",{name:"当前AI进度执行单"}).inputValue(),String(contextRun.id));
  await page.goto(`${base}/?module=overview&project=${contextProject.id}`,{waitUntil:"domcontentloaded"});
  await waitFor(async()=>await page.getByRole("combobox",{name:"当前AI进度执行单"}).inputValue()===String(contextRun.id),"active run preferred over failed history");
  await page.goto(`${base}/?module=overview&run=${failedRun.id}`,{waitUntil:"domcontentloaded"});
  await page.getByText("执行单已失败：独立验收故障",{exact:true}).waitFor();
  assert.equal(await page.locator('.goal-map [aria-current="step"]').count(),0);
  await page.goto(`${base}/?module=runs&run=${failedRun.id}`,{waitUntil:"domcontentloaded"});
  await page.getByTestId(`review-workspace-${failedRun.id}`).locator(".review-ai-status").filter({hasText:"执行单已失败"}).waitFor();
  await page.goto(base+"/?module=runs&run=2",{waitUntil:"domcontentloaded"});await review.waitFor();
  await call("updateAnnotationRequirement",{id:annotation.id,expected_req_version:2,text:"用于验证历史回应的第三版要求"});
  await review.locator(".review-annotation-list button").filter({hasText:"用于验证历史回应的第三版要求"}).click();
  await review.getByText("当前要求 v3 尚无已知版本回应。",{exact:true}).waitFor();
  assert.equal(await review.getByRole("button",{name:"对照第 5 批回应",exact:true}).count(),0);
  await review.locator(".review-historical-responses > summary").click();
  await review.getByRole("button",{name:/查看第 5 批历史回应 · 旧要求 v2/}).waitFor();
  const unknown=await call("createAnnotation",{project_id:originalRun.project_id,run_id:2,kind:"change",text:"迁移批次版本未知测试"});
  await call("addRunBatch",{run_id:2,note:"旧版导出测试",outputs:[{label:"旧批次静帧",ref:"deliverables/revised.png"}],covers:[],responds_to:[unknown.id],response_versions:{[unknown.id]:1}});
  const legacyExport=JSON.parse((await call("exportAll",{include_logs:false})).json);
  const legacyRun=legacyExport.runs.find(run=>run.id===2);delete legacyRun.batches.at(-1).response_versions;
  legacyExport.runs.find(run=>run.id===failedRun.id).steps[0].omitted_updates=12;
  await call("importAll",{json:JSON.stringify(legacyExport)});
  await review.locator(".review-annotation-list button").filter({hasText:"迁移批次版本未知测试"}).click();
  await review.getByText("当前要求 v1 尚无已知版本回应。",{exact:true}).waitFor();
  if (!await review.locator(".review-historical-responses").evaluate(element=>element.open)) await review.locator(".review-historical-responses > summary").click();
  await review.getByRole("button",{name:/要求版本未知/}).waitFor();
  await page.goto(`${base}/?module=overview&run=${failedRun.id}`,{waitUntil:"domcontentloaded"});
  await page.locator('.goal-updates > summary').click();await page.getByText("保留最近 1 次；另有 12 次较早更新已滚动省略。",{exact:true}).waitFor();
  // Human confirmation remains available after an AI delivery has completed the run.
  await call("updateRunStep",{run_id:contextRun.id,key:"inspect",status:"completed",note:"fixture checked"});
  await call("addRunBatch",{run_id:contextRun.id,note:"交付",outputs:[{label:"已完成单静帧",ref:"deliverables/preview.png"}],covers:[],responds_to:[]});
  const doneAnnotation=await call("createAnnotation",{project_id:contextProject.id,run_id:contextRun.id,kind:"change",text:"完成后的用户确认"});
  await call("addRunBatch",{run_id:contextRun.id,note:"回应",outputs:[{label:"回应静帧",ref:"deliverables/revised.png"}],covers:[],responds_to:[doneAnnotation.id],response_versions:{[doneAnnotation.id]:1},
    checks:[{check:"媒体校验",result:"pass",note:"已核对本批次静帧",evidence:"deliverables/revised.png"},
      {check:"画面检查",result:"manual",note:"请用户检查主体构图"}]});
  const delivered=(await call("listRuns",{run_id:contextRun.id})).runs[0];
  await call("completeRun",{id:contextRun.id,summary:"fixture delivery",outputs:[{label:"交付",ref:"deliverables/revised.png"}],check_results:delivered.checks.map(check=>({check,result:"pass",note:"isolated fixture"}))});
  await page.goto(`${base}/?module=runs&run=${contextRun.id}`,{waitUntil:"domcontentloaded"});
  const doneReview=page.getByTestId(`review-workspace-${contextRun.id}`);await doneReview.waitFor();
  await doneReview.locator(".review-annotation-list button").filter({hasText:"完成后的用户确认"}).click();
  assert.equal(await doneReview.getByRole("button",{name:"修改要求",exact:true}).count(),0);
  await doneReview.getByRole("button",{name:"确认已解决",exact:true}).click();
  await waitFor(async()=>(await call("listAnnotations",{run_id:contextRun.id})).annotations.find(item=>item.id===doneAnnotation.id)?.status==="resolved","human confirmation after done");
  assert.equal(await doneReview.getByRole("button",{name:"重新打开",exact:true}).count(),0);
  await doneReview.getByRole("combobox",{name:`执行单${contextRun.id}预览产物`}).selectOption({label:"第 2 批 · 回应静帧"});
  const checkTrigger=doneReview.getByRole("button",{name:/^本批次检查/});
  const checkPanel=doneReview.getByRole("region",{name:"本批次检查明细"});
  const accept=doneReview.getByRole("button",{name:"补记验收",exact:true});
  const workspaceLayout=()=>doneReview.evaluate(workspace=>[...workspace.querySelectorAll(".review-delivery-checks,.review-body,.review-stage,.review-timeline,.review-inspector")]
    .map(element=>[element.offsetTop,element.offsetLeft,element.offsetWidth,element.offsetHeight]));
  for(const width of [1440,390,320]) {
    await page.setViewportSize({width,height:900});
    await checkTrigger.scrollIntoViewIfNeeded();
    assert.match(await checkTrigger.innerText(),/1 已验证/);
    assert.match(await checkTrigger.innerText(),/1 需审片判断/);
    const {rowRight,buttonRight}=await accept.evaluate(button=>{
      const row=button.parentElement;
      return {rowRight:row.getBoundingClientRect().right-parseFloat(getComputedStyle(row).paddingRight),buttonRight:button.getBoundingClientRect().right};
    });
    assert.ok(Math.abs(buttonRight-rowRight)<1,`验收按钮未贴右边界 (${width}px)`);
    const before=await workspaceLayout();
    await checkTrigger.press("Space");
    await checkPanel.waitFor();
    assert.deepEqual(await workspaceLayout(),before,`打开检查浮层改变审片布局 (${width}px)`);
    const bounds=await checkPanel.boundingBox();
    assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=901,`检查浮层超出视口 (${width}px)`);
    assert.equal(await checkPanel.getByRole("link",{name:"查看媒体校验的依据"}).count(),1);
    if(width===390) await page.screenshot({path:resolve(fixture,"check-panel-mobile.png")});
    await page.keyboard.press("Escape");
    await checkPanel.waitFor({state:"hidden"});
  }
  await page.setViewportSize({width:1560,height:1100});
  assert.deepEqual(errors,[]);
  const legacy = await context.newPage();
  const legacyErrors = [];
  legacy.on("pageerror", error => legacyErrors.push(error.message));
  await legacy.route("**/actions", async route => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON().action !== "listRuns") return route.continue();
    const response = await route.fetch();
    const payload = await response.json();
    for (const run of payload.data?.runs ?? []) delete run.workflow;
    return route.fulfill({ response, json: payload });
  });
  await legacy.goto(`${base}/?module=overview&run=${contextRun.id}`);
  await legacy.getByRole("status").filter({ hasText: "制作已完成" }).waitFor();
  await legacy.goto(`${base}/?module=runs&run=${contextRun.id}`);
  await legacy.getByTestId(`review-workspace-${contextRun.id}`).locator(".review-ai-status").filter({ hasText: "制作已完成" }).waitFor();
  assert.deepEqual(legacyErrors, []);
  await legacy.close();
  await accept.click();
  await doneReview.locator(".review-batch-reviewed").getByText("结单后补验",{exact:true}).waitFor();
  assert.ok((await call("listRuns",{run_id:contextRun.id})).runs[0].batches.at(-1).reviewed_at);
  const poolPage = await context.newPage();
  try {
    await poolPage.setViewportSize({ width: 390, height: 844 });
    await poolPage.goto(base + "/?module=plan&project="+originalRun.project_id);
    await poolPage.getByText("自定义执行单",{exact:true}).click();
    await poolPage.getByRole("textbox",{name:"执行单标题"}).fill("浏览器双池回归");
    const skip=poolPage.getByLabel("跳过场景规划的理由");
    if(await skip.isVisible())await skip.fill("仅验证双池进度和任务决策");
    await poolPage.getByRole("button",{name:"创建制作任务",exact:true}).click();
    await poolPage.getByRole("link",{name:"查看 AI 执行进度 →"}).click();
    await poolPage.getByText("执行单已创建。AI 拆分小目标后，操作和工具记录会在这里显示。").waitFor();
    const poolSummary = poolPage.getByRole("group",{name:"双池状态"});
    assert.equal(await poolSummary.getByText("尚未调用",{exact:true}).count(),2);
    const run_id = Number(new URL(poolPage.url()).searchParams.get("run"));
    assert.ok(run_id > 0);
    await call("planRunSteps",{run_id,steps:[{key:"design",title:"设计"}, {key:"ideas",parent_key:"design",title:"探索提示位置",tool:"Codex / 想象池"}]});
    await call("claimRun",{id:run_id,claimed_by:"fixture"});
    await call("startRun",{id:run_id});
    await call("updateRunStep",{run_id,key:"ideas",status:"running",note:"正在召回提示设计视角"});
    await call("activateRunPool",{run_id,key:"ideas",pool:"imagination",task:"光标提示"});
    const pool = poolPage.getByRole("region", {name:"选中节点的详情"}).locator(".goal-pool");
    const shortcut = poolSummary.getByRole("button",{name:/想象池/});
    await shortcut.filter({hasText:"处理中"}).waitFor({timeout:20_000});
    await poolPage.locator("[data-goal=design] > button").click();
    assert.equal(await poolPage.locator("[data-goal=design] > button").getAttribute("aria-pressed"), "true");
    assert.equal(await poolPage.getByRole("region", {name:"选中节点的详情"}).getByText("记录你的决定").count(), 0);
    assert.equal(await pool.isVisible(),false);
    await shortcut.press("Enter");
    await pool.getByText(/命中/).waitFor();
    assert.equal(await poolPage.locator("[data-goal=ideas] > button").getAttribute("aria-pressed"), "true");
    assert.ok(await pool.locator("summary").evaluate(summary=>summary===document.activeElement));
    await call("recordRunPoolResult",{run_id,key:"ideas",result:{pool:"imagination",hypotheses:[],conclusion:"记录候选取舍"}});
    await call("updateRunStep",{run_id,key:"ideas",status:"completed",note:"完成候选取舍"});
    await pool.locator("summary").filter({hasText:"已记录结果"}).waitFor({ timeout: 20_000 });
    await shortcut.filter({hasText:"已记录 · 0 个假设"}).waitFor();
    await poolPage.reload();
    await shortcut.filter({hasText:"已记录 · 0 个假设"}).press("Enter");
    await pool.locator("summary").filter({hasText:"已记录结果"}).waitFor();
    for (const width of [1440, 390, 320]) {
      await poolPage.setViewportSize({width,height:844});
      assert.ok(await poolPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  } finally { await poolPage.close(); }
  await call("updatePreferences",{patch:{show_markers:true,studio_inspector:true}});
  await page.goto(base+"/?module=runs&run=2");
  await review.getByRole("combobox",{name:"执行单2预览产物"}).selectOption("batch-4:deliverables/sample.webm");
  await frameInput.fill("21");
  const toolsButton=review.getByRole("button",{name:"标注工具",exact:true});
  const toolsPanel=review.getByRole("group",{name:"标注方式",exact:true});
  for(const width of [1560,320]) {
    await page.setViewportSize({width,height:1100});
    await toolsButton.click();
    for(const name of ["点画面批注","划线标注","选区标注","当前帧批注"]) {
      const tool=toolsPanel.getByRole("button",{name,exact:true});
      await tool.waitFor();
      assert.equal((await tool.textContent()).trim(),"");
      assert.equal(await tool.getAttribute("title"),name);
      assert.equal(await tool.locator('svg[aria-hidden="true"]').count(),1);
      const bounds=await tool.boundingBox();
      assert.ok(bounds.width>=44&&bounds.height>=44);
    }
    assert.equal(await toolsPanel.getByRole("button").count(),4);
    await page.keyboard.press("Escape");
    await toolsPanel.waitFor({state:"hidden"});
  }
  await page.setViewportSize({width:1560,height:1100});
  const chooseTool=async name=>{
    await toolsButton.click();
    await toolsPanel.getByRole("button",{name,exact:true}).click();
    await toolsPanel.waitFor({state:"hidden"});
  };
  await chooseTool("当前帧批注");
  await review.getByRole("textbox",{name:"执行单2画面批注内容"}).waitFor();
  assert.equal(await review.locator('.review-mark-outline[data-state="draft"], .review-pin.is-draft').count(),0);
  await review.getByRole("button",{name:"取消批注",exact:true}).click();
  const draw=async (label,points)=>{
    const surface=review.getByRole("button",{name:label,exact:true});
    await surface.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await surface.boundingBox();
    const [first,...rest]=points;
    await page.mouse.move(x+first[0]*width,y+first[1]*height);
    await page.mouse.down();
    for (const [px,py] of rest) await page.mouse.move(x+px*width,y+py*height,{steps:8});
    await page.mouse.up();
  };
  const saveMark=async text=>{
    await review.getByRole("textbox",{name:"执行单2画面批注内容"}).fill(text);
    await review.getByRole("button",{name:"保存批注",exact:true}).click();
    return waitFor(async()=>(await call("listAnnotations",{run_id:2})).annotations.find(note=>note.text===text),"saved mark");
  };
  const checkArrow=async outline=>{
    // Read both SVG elements in the same layout update when ResizeObserver is settling.
    const [path,head]=await outline.evaluate(node=>[
      node.querySelector("polyline")?.getAttribute("points")?.split(" "),
      node.querySelector("polygon.review-mark-arrow")?.getAttribute("points")?.split(" "),
    ]);
    assert.ok(path&&head);
    assert.equal(head[0],path.at(-1));
    const [[tipX,tipY],[leftX,leftY],[rightX,rightY]]=head.map(point=>point.split(",").map(Number));
    assert.ok(tipX>(leftX+rightX)/2 && tipY<(leftY+rightY)/2,
      "arrow follows the upward-right final segment even though the whole stroke ends below its start");
  };
  await chooseTool("划线标注");
  await draw("在画面划线",[[.21,.31],[.37,.52],[.62,.41]]);
  await checkArrow(review.locator('.review-mark-outline[data-geometry="stroke"][data-state="draft"]'));
  const stroke=await saveMark("沿这个轮廓修改");
  assert.equal(stroke.anchor.frame,21);
  assert.equal(stroke.anchor.geometry.kind,"stroke");
  assert.ok(stroke.anchor.geometry.points.length>2);
  assert.ok(Math.abs(stroke.anchor.geometry.points[0].x-.21)<.02);
  await frameInput.fill("33");
  await chooseTool("选区标注");
  const region=review.getByRole("button",{name:"在画面框选",exact:true});
  await region.press("Enter");
  await region.press("Shift+ArrowRight");
  await region.press("Shift+ArrowUp");
  await region.press("Enter");
  const rectangle=await saveMark("选区裁掉边缘光");
  assert.deepEqual(rectangle.anchor.geometry,{kind:"rectangle",left:.5,top:.4,right:.6,bottom:.5});
  assert.equal(rectangle.anchor.frame,33);
  const focus=await call("getRunFocus",{run_id:2,annotation_id:rectangle.id});
  assert.deepEqual(focus.annotation.anchor.geometry,rectangle.anchor.geometry);
  await page.reload();
  for (const [note,frame] of [[stroke,21],[rectangle,33]]) {
    await review.locator(".review-annotation-list button").filter({hasText:note.text}).click();
    assert.equal(await frameInput.inputValue(),String(frame));
    const outline=review.locator(`.review-mark-outline[data-geometry="${note.anchor.geometry.kind}"][data-state="selected"]`);
    await outline.waitFor();
    await page.setViewportSize({width:390,height:900});
    await outline.waitFor();
    if (note.anchor.geometry.kind==="stroke") await checkArrow(outline);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.setViewportSize({width:1560,height:1100});
  }
  assert.deepEqual(errors,[]);
  const report={passed:true,fixture,checks:["video playhead sync","frame stepping","pointer scrubbing","uncovered video time","video byte ranges","point annotation","discussion persistence","requirement history","stale version rejection","batch comparison","resolve and reopen","reload persistence","390/320px layout","pin alignment after resize","persistent theme and density","review preference behavior","backup from settings","mobile navigation","tool windows retain batch and frame","persistent panel layout","current batch timeline","corner panel keyboard entry","corner fullscreen and settings return","touch corner targets at least 44px","shared run route across review and progress","run selection refresh back and forward","current project in planning evaluation and comparison","terminal status overrides historical running goal","current old and unknown response versions","omitted goal history disclosure","human confirmation after completed delivery"],errors};
  report.checks.push("batch check disclosure at 1440/390/320px without layout shift","right-aligned human batch acceptance","legacy API workflow compatibility","execution link after run creation and live persisted pool results","dashboard pool status, keyboard jump to nested details, and responsive layout");
  report.checks.push("touch region drawing", "freehand and keyboard region persistence across frames, reload, resize and agent handoff", "arrowhead follows the last freehand segment");
  report.checks.push("four icon-only annotation controls with accessible names at desktop and mobile widths");
  writeFileSync(resolve(fixture,"report.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
} finally { if(browser)await browser.close();service.kill();writeFileSync(resolve(fixture,"server.log"),logs); }
