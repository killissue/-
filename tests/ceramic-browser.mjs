import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/67js.mjs";

const root = process.cwd();
const fixture = await mkdtemp(resolve("work/ceramic-review-"));
const artifacts = resolve(fixture, "media/ceramic");
await mkdir(artifacts, { recursive:true });
await copyFile("tests/fixtures/ceramic.interaction.json",resolve(artifacts,"ceramic.interaction.json"));
await writeFile(resolve(artifacts,"cover.svg"),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"><rect width="800" height="450" fill="#e1dccc"/></svg>');
const base = "http://127.0.0.1:18747";
const call = (action, args) => directorCall(action, args, base);
const env = { ...process.env, DIRECTOR_PORT:"18747",DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"media") };
const service = spawn(resolve(root,"node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
let logs="";
service.stdout.on("data",data=>{logs+=data;});
service.stderr.on("data",data=>{logs+=data;});
let browser;
let page;
try {
  let ready=false;
  for(let i=0;i<40;i++){
    const response=await fetch(base+"/api/health",{signal:AbortSignal.timeout(500)}).then(result=>result.json()).catch(()=>null);
    if(response?.pid===service.pid){ready=true;break;}
    if(service.exitCode!==null) break;
    await delay(180);
  }
  assert.ok(ready,logs);
  const {id:project_id}=await call("createProject",{name:"陶瓷盲看隔离验证",goal:"复位测量与反馈",script:"同档位比较。"});
  const {id:run_id}=await call("createRun",{project_id,title:"陶瓷交互回归"});
  await call("claimRun",{id:run_id,claimed_by:"browser fixture"});
  await call("startRun",{id:run_id});
  const {batch_id}=await call("addRunBatch",{run_id,outputs:[
    {label:"陶瓷交互样件",ref:"deliverables/ceramic/ceramic.interaction.json"},
    {label:"实验封面",ref:"deliverables/ceramic/cover.svg"},
  ]});
  browser=await chromium.launch({channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1440,height:1040},reducedMotion:"no-preference"});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(base+`/?module=runs&run=${run_id}&interaction=1`);
  const dialog=page.getByRole("dialog",{name:"陶瓷反馈迁移实验"});
  const cap=dialog.getByRole("button",{name:"延迟退色按钮",exact:true});
  await cap.click();
  await page.waitForFunction(()=>[...document.querySelectorAll(".ceramic-push-glaze")].every(el=>+getComputedStyle(el).opacity>.99));
  const measured=await dialog.evaluate(async element=>{
    const start=performance.now();
    element.querySelector(".ceramic-push").click();
    await new Promise(resolve=>setTimeout(resolve,405));
    const elapsed_ms=performance.now()-start;
    return {elapsed_ms,glaze:[...element.querySelectorAll(".ceramic-push-glaze")].map(el=>+getComputedStyle(el).opacity),
      travel:[...element.querySelectorAll(".ceramic-cap")].map(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).f)};
  });
  assert.deepEqual(measured.travel,[-7,-7]);
  assert.equal(measured.glaze[1],0);
  assert.ok(measured.glaze[0]>.14,JSON.stringify(measured));
  await dialog.getByRole("button",{name:"旋钮盲看",exact:true}).click();
  await dialog.getByRole("button",{name:"调到 85 档",exact:true}).click();
  const a=dialog.getByRole("slider",{name:"样件 A 档位"});
  const b=dialog.getByRole("slider",{name:"样件 B 档位"});
  assert.equal(await a.inputValue(),"85");
  assert.equal(await b.inputValue(),"85");
  await a.press("ArrowLeft");
  assert.equal(await b.inputValue(),"84");
  const dial=dialog.locator(".ceramic-dial").first();
  const box=await dial.boundingBox();
  await page.mouse.move(box.x+box.width*.72,box.y+box.height*.22);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*.8,box.y+box.height*.32,{steps:3});
  await page.mouse.up();
  assert.equal(await a.inputValue(),await b.inputValue());
  assert.notEqual(await a.inputValue(),"84");
  await dialog.getByRole("button",{name:"退回 15 档",exact:true}).click();
  assert.equal(await b.inputValue(),"15");
  assert.equal(await dialog.getByRole("button",{name:"查看样件机制"}).count(),0);
  await dialog.locator(".ceramic-pair").screenshot({path:resolve(fixture,"rotary-preview.png")});
  await dialog.getByRole("radio",{name:"无明显差别"}).check();
  await dialog.getByRole("textbox",{name:"理由"}).fill("隔离验证，退到 15 档后提交。");
  await dialog.getByRole("button",{name:"返回审片 ×",exact:true}).click();
  await page.getByText("工具与资料",{exact:false}).first().click();
  await page.getByRole("button",{name:"打开交互审阅",exact:true}).click();
  assert.equal(await dialog.getByRole("textbox",{name:"理由"}).inputValue(),"隔离验证，退到 15 档后提交。");
  await dialog.getByRole("button",{name:"保存为审片批注"}).click();
  await dialog.getByText("盲看反馈已存入本批次的审片批注。",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"查看样件机制",exact:true}).click();
  await dialog.getByText(/档位即时到达/).waitFor();
  const feedback=(await call("listAnnotations",{run_id})).annotations;
  assert.equal(feedback.length,1);
  assert.equal(feedback[0].batch_id,batch_id);
  assert.equal(feedback[0].address,"陶瓷盲看 · 无明显差别 · 15 档");
  await page.setViewportSize({width:390,height:850});
  assert.ok(await dialog.locator(".studio-tool-content").evaluate(element=>element.scrollWidth<=element.clientWidth+1));
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.deepEqual(errors,[]);
  const report={passed:true,fixture,measured,preview:resolve(fixture,"rotary-preview.png"),
    verified:["相同机械复位","仅退色曲线时长变化","指针与键盘输入同步","关闭后恢复档位和反馈草稿","提交前隐藏机制","批次和档位写入批注","390px 无横向溢出"],errors};
  await writeFile(resolve(fixture,"report.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} catch(error) {
  if(page) await page.screenshot({path:resolve(fixture,"failure.png"),fullPage:true}).catch(()=>{});
  console.error(fixture);
  throw error;
} finally {
  await browser?.close();
  service.kill();
  await writeFile(resolve(fixture,"server.log"),logs);
}
