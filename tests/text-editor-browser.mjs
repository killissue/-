import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const base = "http://127.0.0.1:18744";
const fixture = await mkdtemp(resolve("work/text-editor-browser-"));
const service = spawn(process.env.DIRECTOR_TEST_BUN || resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT:"18744", DIRECTOR_DATA_DIR:resolve(fixture,"data") },
  windowsHide:true, stdio:["ignore","pipe","pipe"],
});
const call = (name,args) => directorCall(name,args,base);
let logs = "";
service.stdout.on("data", chunk => {logs += chunk;});
service.stderr.on("data", chunk => {logs += chunk;});
let browser;
let page;
try {
  let ready = false;
  for (let remaining = 40; remaining > 0; remaining--) {
    const health = await fetch(base+"/api/health",{signal:AbortSignal.timeout(500)}).then(response=>response.json()).catch(()=>null);
    if (health?.pid===service.pid) {ready=true;break;}
    if (service.exitCode!==null) break;
    await delay(180);
  }
  assert.ok(ready,logs);
  const repeated="甲说：信号还在。乙问：信号还在？";
  const changed="甲说：已经收到。乙问：信号还在？";
  const repeatedProject=await call("createProject",{name:"重句指令验收",goal:"不把保护指令绑到另一句",script:repeated});
  const executablePath=process.env.DIRECTOR_COLLECTION_BROWSER;
  browser = await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const programPage=await browser.newPage();
  try {
    await programPage.goto(`${base}/?module=projects&project=${repeatedProject.id}`);
    await programPage.getByText("改稿",{exact:true}).and(programPage.locator(".text-editor-views span")).click();
    const body=programPage.getByRole("textbox",{name:"文案正文",exact:true});
    const selectSpan=async(start,end)=>body.evaluate((node,[a,b])=>{
      node.focus();node.setSelectionRange(a,b);node.dispatchEvent(new Event("select",{bubbles:true}));
    },[start,end]);
    await selectSpan(3,7);
    await programPage.getByRole("button",{name:"@保留 保护",exact:true}).click();
    await programPage.getByRole("button",{name:"添加",exact:true}).click();
    const card=programPage.locator(".sp-item").filter({hasText:"@保留"});
    await card.getByText(/L1/).waitFor();
    await body.fill(changed);
    await card.getByText("待重新关联",{exact:true}).waitFor();
    await programPage.reload();
    await card.getByText("待重新关联",{exact:true}).waitFor();
    assert.equal(await programPage.locator(".sp-copy [data-ink]").count(),0);
    const kept=changed.indexOf("信号还在");
    await card.getByRole("button",{name:/@保留/}).click();
    await selectSpan(kept,kept+4);
    await card.getByRole("button",{name:"绑定当前选区",exact:true}).click();
    await card.getByText(/L1/).waitFor();
  } finally { await programPage.close(); }
  const script = "第一幕\n\n小镇的人点亮灯塔。\n\n第二幕\n\n船只从海面归来。";
  const {id} = await call("createProject",{name:"文本编辑验收",goal:"审阅并改写文字",script});
  page = await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", error=>errors.push(error.message));
  await page.goto(`${base}/?module=projects&project=${id}`);
  const editor = page.getByRole("textbox",{name:"文案正文",exact:true});
  const note = page.getByRole("textbox",{name:"批注内容",exact:true});
  const reason = page.getByRole("textbox",{name:"修改原因",exact:true});
  const button = name => page.getByRole("button",{name,exact:true});
  const switchView = name => page.getByText(name,{exact:true}).and(page.locator(".text-editor-views span")).click();
  const select = quote => editor.evaluate((element,quote) => {
    element.focus();
    const start = element.value.indexOf(quote);
    element.setSelectionRange(start,start+quote.length);
  },quote);
  const read = page.getByRole("article",{name:"读稿正文"});
  assert.ok(await page.getByRole("radio",{name:"读稿"}).isChecked());
  assert.equal(await read.locator("[data-paragraph]").count(),4);
  await page.screenshot({path:resolve(fixture,"text-editor-reader.png")});
  const outline = page.getByRole("navigation",{name:"段落目录"});
  const outlineToggle=button("段落目录");
  assert.equal(await button("文案专注布局").count(),0);
  assert.equal(await page.getByRole("group",{name:"Piper 配音"}).count(),0);
  assert.equal(await page.getByRole("region",{name:"选段处理结果"}).count(),0);
  await outlineToggle.click();
  assert.equal(await outline.isVisible(),false);
  const checkFocusedReadingColumn = async () => {
    const layout=await read.evaluate(node=>{
      const column=node.getBoundingClientRect(), spread=node.parentElement.getBoundingClientRect();
      return {
        left:column.left-spread.left, right:spread.right-column.right,
        columns:getComputedStyle(node.parentElement).gridTemplateColumns.split(/\s+/).length,
        align:getComputedStyle(node.querySelector("[data-text-start]")).textAlign,
      };
    });
    assert.equal(layout.columns,1,"a hidden outline must not create an implicit second column");
    assert.ok(Math.abs(layout.left-layout.right)<=2,`reading column isn't centered: ${JSON.stringify(layout)}`);
    assert.ok(layout.left>=-1 && layout.right>=-1,"the reading column fits inside the available space");
    assert.ok(["left","start"].includes(layout.align),"body text remains left aligned");
  };
  await checkFocusedReadingColumn();
  await page.screenshot({path:resolve(fixture,"text-editor-focused-desktop.png")});
  await page.setViewportSize({width:390,height:844});
  await checkFocusedReadingColumn();
  await page.screenshot({path:resolve(fixture,"text-editor-focused-mobile.png")});
  await page.setViewportSize({width:1440,height:960});
  assert.equal(await button("全文配音").count(),0);
  assert.equal(await read.locator("[data-paragraph]").count(),4);
  await button("段落目录").click();
  assert.equal(await outline.isVisible(),true);
  await button("段落目录").click();
  await checkFocusedReadingColumn();
  await outlineToggle.click();
  await outline.getByRole("button",{name:/小镇的人点亮灯塔/}).click();
  assert.equal(await page.locator("[data-paragraph]:focus p").innerText(),"小镇的人点亮灯塔。");
  await read.locator("[data-text-start]").nth(1).evaluate(element => {
    const start = element.textContent.indexOf("点亮灯塔");
    const range = document.createRange();
    range.setStart(element.firstChild,start);
    range.setEnd(element.firstChild,start+4);
    const selection=window.getSelection();
    selection.removeAllRanges();selection.addRange(range);
  });
  await page.locator('.text-editor[data-text-focus="true"]').waitFor();
  assert.equal(await button("配音选段").count(),0);
  await button("批注所选文字").click();
  await note.fill("这里需要动作动机。");
  await page.reload();
  assert.equal(await note.inputValue(),"这里需要动作动机。");
  await button("保存批注").click();
  await page.getByText("已定位",{exact:true}).waitFor();
  await page.getByRole("button",{name:"查看本段 1 条批注"}).click();
  await page.getByRole("heading",{name:"本段批注"}).waitFor();
  await button("定位原文").click();
  assert.equal(await read.locator("mark").innerText(),"点亮灯塔");
  await read.locator("[data-paragraph]").nth(1).getByRole("button",{name:"编辑本段"}).click();
  const local = page.getByRole("textbox",{name:"本段正文"});
  assert.equal(await local.inputValue(),"小镇的人点亮灯塔。");
  await local.fill("小镇的人点亮灯塔。\n起风了。");
  await button("编辑全文").click();
  assert.equal(await editor.inputValue(),script.replace("灯塔。","灯塔。\n起风了。"));

  const draft = "序章\n\n"+script;
  await editor.fill(draft);
  await reason.fill("新增序章");
  await select("点亮灯塔");
  const originalEditor=await editor.elementHandle();
  const selectionBefore=await editor.evaluate(node=>[node.selectionStart,node.selectionEnd]);
  await page.locator('.text-editor[data-text-focus="true"]').waitFor();
  assert.equal(await originalEditor.evaluate(node=>node.isConnected),true);
  assert.equal(await editor.inputValue(),draft);
  assert.equal(await reason.inputValue(),"新增序章");
  assert.deepEqual(await editor.evaluate(node=>[node.selectionStart,node.selectionEnd]),selectionBefore);
  assert.ok((await button("生成改写草稿").boundingBox()).height>=44);
  const entry = page.getByRole("textbox",{name:"文案指令",exact:true});
  const partial = "@改 给出两种说法";
  await entry.fill(partial);
  const selection = () => editor.evaluate(node=>[node.selectionStart,node.selectionEnd]);
  await button("编导图谱").click();
  await page.getByRole("complementary",{name:"编导图谱"}).waitFor();
  await button("指令与资料").click();
  assert.equal(await entry.inputValue(),partial);
  await button("专注正文").click();
  assert.equal(await entry.isVisible(),false);
  assert.equal(await reason.isVisible(),true);
  await button("展开指令").click();
  assert.deepEqual(await selection(),selectionBefore);
  assert.equal(await entry.inputValue(),partial);
  await button("段落目录").click();
  await page.getByRole("navigation",{name:"全文段落"}).getByRole("button",{name:/船只从海面归来/}).click();
  assert.deepEqual(await selection(),[draft.indexOf("船只从海面归来"),draft.indexOf("船只从海面归来")]);
  await button("指令与资料").click();
  assert.equal(await entry.inputValue(),partial);
  await entry.press("Escape");
  await select("点亮灯塔");
  assert.equal(await reason.inputValue(),"新增序章");
  assert.equal(await editor.inputValue(),draft);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1440,height:960});
  await editor.evaluate(node=>node.setSelectionRange(0,0));
  await page.locator('.text-editor[data-text-focus="true"]').waitFor({state:"detached"});
  assert.equal(await editor.inputValue(),draft);
  await page.getByRole("link",{name:"视觉规划",exact:true}).click();
  await page.getByRole("link",{name:"创作项目",exact:true}).click();
  assert.equal(await editor.inputValue(),draft);
  await page.reload();
  assert.equal(await reason.inputValue(),"新增序章");
  await editor.press("Control+s");
  await page.getByText("已随文案迁移",{exact:true}).waitFor();

  await editor.fill(draft.replace("点亮灯塔","登上甲板").replace("海面归来","港口归来"));
  await reason.fill("调整动作");
  await button("对照编辑稿").click();
  await page.locator(".text-editor-diff").getByText("小镇的人登上甲板。",{exact:true}).waitFor();
  assert.equal(await page.locator(".text-editor-diff-block").count(),2);
  assert.ok(!(await page.locator(".text-editor-diff").innerText()).includes("第二幕"));
  await button("保存为新版本").click();
  await page.getByText("待重新挂接",{exact:true}).waitFor();
  await select("登上甲板");
  await button("挂接到所选文字").click();
  await page.getByText("已定位",{exact:true}).waitFor();
  assert.equal(await page.locator(".text-editor-note blockquote").innerText(),"点亮灯塔");

  const head = (await call("getProject",{id})).versions[0];
  const unsaved = "准备在尾声追加一句。\n"+head.script;
  await editor.fill(unsaved);
  await reason.fill("新增尾声");
  await call("saveVersion",{project_id:id,script:head.script+"\n另一窗口已补写结尾。",change_reason:"并发修改",expected_version_id:head.id});
  await page.getByText("正文已有更新。请对照当前版，核对草稿后再保存。",{exact:true}).waitFor();
  assert.equal(await editor.inputValue(),unsaved);
  assert.ok(await button("保存为新版本").isDisabled());
  await button("对照当前版与草稿").click();
  await page.getByRole("heading",{name:/编辑稿 · 第/}).first().waitFor();
  await button("放弃草稿").click();
  await button("确认丢弃草稿").click();
  assert.ok((await editor.inputValue()).endsWith("另一窗口已补写结尾。"));

  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await page.screenshot({path:resolve(fixture,"text-editor-mobile.png"),fullPage:true});
  await switchView("对照");
  const older = page.getByRole("combobox",{name:"选择历史版本"});
  await older.selectOption(await older.locator("option",{hasText:/^v1 ·/}).getAttribute("value"));
  await button("恢复为新版本").click();
  await button("确认以 v1 创建新版本").click();
  await page.getByText("已恢复为 v5",{exact:true}).waitFor();
  await switchView("改稿");
  assert.equal(await editor.inputValue(),script);
  assert.deepEqual(errors,[]);
  const report = {passed:true,fixture,project:id,verified:["重句改写后保留待关联，刷新后可手动重绑","默认窄栏读稿与目录定位","单段编辑共享正文","相隔改动分块显示","草稿跨模块与刷新恢复","读稿选区批注与定位","版本差异与历史恢复","跨版本重定位","失联保留与重新挂接","并发改稿冲突保留草稿","390px 窄屏布局","全文目录跳转与指令草稿保留","切换辅助面板、专注模式保留选区和修改原因"],errors};
  await writeFile(resolve(fixture,"report.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} catch (error) {
  if (page) await page.screenshot({path:resolve(fixture,"failure.png"),fullPage:true}).catch(()=>{});
  console.error(fixture);
  throw error;
} finally {
  await browser?.close();
  service.kill();
  await writeFile(resolve(fixture,"server.log"),logs);
}
