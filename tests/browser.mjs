import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const base = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
const output = resolve("work/director-browser-check");
mkdirSync(output, { recursive: true });
const executablePath=process.env.DIRECTOR_TEST_BROWSER;
const browser = await chromium.launch(executablePath ? { executablePath, headless:true, args:["--no-sandbox"] } : { channel:"msedge", headless:true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
const checked = [];
try {
  await page.goto(base+"/?module=overview", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "创作总览", exact: true }).waitFor();
  await page.locator(".compact-shortcuts").getByRole("link", { name: "设计系统", exact: true }).waitFor();
  await page.screenshot({ path: resolve(output, "desktop.png"), fullPage: true });
  const labels = ["项目", "设置", "工作台"];
  const nav = page.getByRole("navigation", { name: "Forma 模块" });
  for (const label of labels) {
    await nav.getByRole("button", { name: new RegExp(`^${label}`) }).click();
    await page.waitForTimeout(250);
    assert.equal(await page.getByRole("main").count(), 1);
    checked.push(label);
  }
  await nav.getByRole("button",{name:/^项目/}).click();
  const projectNav=page.getByRole("navigation",{name:"项目子选项"});
  for(const label of ["创作项目","视觉规划","能力与资料","经验沉淀"]) {
    await projectNav.getByRole("link",{name:label,exact:true}).click();
    assert.equal(await page.getByRole("main").count(),1);
    checked.push(label);
  }
  for (const removed of ["数据管理", "日志", "评价中心", "对比"]) assert.equal(await nav.getByRole("button", {name:new RegExp(`^${removed}`)}).count(),0);
  await nav.getByRole("button", {name:/^设置/}).click();
  const settingsNav=page.getByRole("navigation",{name:"设置子选项"});
  await settingsNav.getByRole("link",{name:"数据管理",exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get("section"),"data");
  await settingsNav.getByRole("link",{name:"日志",exact:true}).click();
  await page.goBack();
  await settingsNav.getByRole("link",{name:"数据管理",exact:true}).and(page.locator('[aria-current="page"]')).waitFor();
  await page.goForward();
  await settingsNav.getByRole("link",{name:"日志",exact:true}).and(page.locator('[aria-current="page"]')).waitFor();
  checked.push("设置/数据管理","设置/日志");
  for(const [old,parent,section] of [["data","settings","data"],["logs","settings","logs"],["reviews","runs","evaluation"],["compare","runs","compare"]]) {
    await page.goto(`${base}/?module=${old}`,{waitUntil:"domcontentloaded"});
    await page.waitForURL((url)=>url.searchParams.get("module")===parent&&url.searchParams.get("section")===section);
    assert.equal(await nav.locator('[aria-current="page"]').count(),1);
    if(parent==="runs") {
      await page.getByRole("dialog").waitFor();
      await page.getByRole("button",{name:"返回审片 ×",exact:true}).click();
    }
  }
  const runsResponse = await context.request.post(base + "/actions", { data: { action: "listRuns", args: {} } });
  const runs = (await runsResponse.json()).data.runs;
  await nav.getByRole("button", { name: /^工作台/ }).click();
  if (runs.length) {
    await page.locator(`#run-card-${runs[0].id}`).waitFor();
    assert.equal(await page.locator('[id^="run-card-"]').count(), 1);
  } else {
    await page.getByText(/还没有制作任务。可在「视觉规划」/).waitFor();
  }
  // 真实数据允许为空；产物与批注行为由独立数据库的 review-browser 验证。
  const runCards = await page.locator('[id^="run-card-"]').count();
  await page.screenshot({ path: resolve(output, "runs.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "导航", exact: true }).click();
  await nav.getByRole("button",{name:/^设置/}).click();
  await settingsNav.getByRole("link",{name:"数据管理",exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await settingsNav.getByRole("link",{name:"日志",exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await page.getByRole("button",{name:"导航",exact:true}).click();
  await nav.getByRole("button", { name: /^工作台/ }).click();
  await nav.getByRole("link",{name:"Forma · AI 执行进度",exact:true}).click();
  await page.waitForTimeout(250);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `手机总览横向溢出 ${overflow}px`);
  await page.screenshot({ path: resolve(output, "mobile.png"), fullPage: true });
  for (const path of ["/design-systems/open-props/DESIGN.md", "/guides/accessibility/accessibility.md", "/guides/design-assets/public-sign-figure/front.svg", "/api/actions?schema=1"]) {
    const response = await context.request.get(base + path);
    assert.equal(response.status(), 200, path);
    checked.push(path);
  }
  const blocked = await context.request.post(base + "/actions", { headers: { Origin: "https://unrelated.example" }, data: { action: "getIndex", args: {} } });
  assert.equal(blocked.status(), 403);
  assert.deepEqual(errors, []);
  const report = { passed: true, primaryModules: labels.length, modules: 11, legacyLinks:true, browserHistory:true, mobileOverflow: overflow, runCards, checked, errors };
  writeFileSync(resolve(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
