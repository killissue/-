import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const [backup, build] = process.argv.slice(2);
assert.ok(backup && build, "Pass the SQLite backup and staged production build");
const fixture = await mkdtemp(resolve("work/continuous-design-browser-"));
const data = resolve(fixture, "data");
await mkdir(data);
await cp(backup, resolve(data, "app.db"));
const base = "http://127.0.0.1:18741";
const env = { ...process.env, DIRECTOR_PORT: "18741", DIRECTOR_URL: base,
  DIRECTOR_DATA_DIR: data, DIRECTOR_CLIENT_DIST_DIR: resolve(build) };
const service = spawn(resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"],
  { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
const call = (action, args) => directorCall(action, args, base);
let logs = "";
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });
let browser;
let page;

try {
  let ready = false;
  for (let attempts = 0; attempts < 50; attempts++) {
    const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) }).then(res => res.json()).catch(() => null);
    if (health?.pid === service.pid) { ready = true; break; }
    if (service.exitCode !== null) break;
    await delay(200);
  }
  assert.ok(ready, logs);
  const seed = await promisify(execFile)(process.execPath, ["scripts/design-existing-sample.mjs"], { env, windowsHide: true });
  const sample = JSON.parse(seed.stdout);
  assert.deepEqual(sample.segments.map(part => part.candidates), [1, 1, 2]);
  assert.equal(sample.approvals, 0);

  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/?module=runs&run=12", { waitUntil: "domcontentloaded" });
  const review = page.getByTestId("review-workspace-12");
  const frame = review.getByRole("spinbutton", { name: "执行单12当前帧" });
  const seek = String(Math.min(225, Number(await frame.getAttribute("max"))));
  assert.ok(Number(seek) > 12);
  await frame.fill(seek);
  assert.equal(await frame.inputValue(), seek);
  const media = review.locator("video").first();
  await media.waitFor();
  const previousSrc = await media.evaluate(video => video.currentSrc);
  assert.ok(previousSrc);
  await review.locator(".review-more-tools > summary").click();
  const openDesign = review.getByRole("button", { name: /^设计空间/ });
  await openDesign.click();
  const design = page.getByRole("dialog");
  await design.getByRole("group", { name: "设计空间视图", exact: true }).waitFor();
  assert.equal(await design.getByRole("heading", { name: "设计空间", exact: true }).count(), 1);
  await design.getByRole("button", { name: "方案与规则", exact: true }).click();
  const ribbonGroup = design.locator(".cds-groups > details").filter({ hasText: "丝带摆动" });
  await ribbonGroup.locator("summary").click();
  await ribbonGroup.getByRole("button", { name: /丝带摆动/ }).click();
  await design.getByRole("button", { name: "并排对照", exact: true }).click();
  const compare = design.getByRole("region", { name: "候选对照" });
  await compare.locator("video").last().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="候选对照"] video')].filter(video => video.readyState >= 2).length === 2);
  const durations = await compare.locator("video").evaluateAll(videos => videos.map(video => video.duration));
  assert.ok(durations.every(seconds => Math.abs(seconds - 3) < .1), String(durations));
  await design.getByRole("button", { name: "同步播放", exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="候选对照"] video')].every(video => video.currentTime > .1));
  await design.getByRole("button", { name: "暂停并定位", exact: true }).click();
  await page.screenshot({ path: resolve(fixture, "ribbon-ab.png") });

  const edit = design.getByText("原文、例外与段落关系", { exact: true });
  const draft = design.getByLabel("段落原文", { exact: true });
  await edit.click();
  const unsaved = (await draft.inputValue()) + "；浏览器未保存草稿";
  await draft.fill(unsaved);
  await design.getByRole("button", { name: /返回审片/ }).click();
  assert.equal(await frame.inputValue(), seek);
  assert.equal(await media.evaluate(video => video.currentSrc), previousSrc);
  await openDesign.click();
  await design.getByRole("button", { name: "方案与规则", exact: true }).click();
  await design.getByRole("heading", { name: /丝带摆动/ }).waitFor();
  await edit.click();
  assert.equal(await draft.inputValue(), unsaved);
  await design.getByRole("button", { name: "放弃草稿", exact: true }).click();
  await design.getByRole("button", { name: "选用此版", exact: true }).first().click();
  const approve = design.getByRole("button", { name: "确认选定版本", exact: true });
  const contract = design.getByRole("button", { name: "导出有效设计契约", exact: true });
  assert.equal(await contract.isEnabled(), false);
  await approve.click();
  await design.getByText("已确认 · v1", { exact: true }).waitFor();
  assert.equal(await contract.isEnabled(), true);
  const approved = await call("getDesignContracts", { project_id: 8 });
  assert.equal(JSON.parse(approved.json).contracts.length, 1);

  const script = Array.from({ length: 105 }, (_, index) => `第 ${index + 1} 段用于验证长文分组。`).join("\n\n");
  const project = await call("createProject", { name: "长文分组浏览器验证", goal: "测量手机宽度", script });
  await call("applyDesignSpace", { project_id: project.id, expected_revision: 0, operation: { kind: "initialize", from: "script" } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/?module=design&project=${project.id}&designView=options`, { waitUntil: "domcontentloaded" });
  await page.getByText("105 段 · 修订 1", { exact: true }).waitFor();
  const groups = page.locator(".cds-groups > details");
  assert.equal(await groups.count(), 9);
  assert.equal(await groups.and(page.locator("[open]")).count(), 1);
  await page.getByRole("checkbox", { name: "只看待处理" }).check();
  assert.equal(await groups.count(), 9);
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(mobileOverflow <= 1, `手机横向溢出 ${mobileOverflow}px`);
  await page.screenshot({ path: resolve(fixture, "mobile.png"), fullPage: true });
  assert.deepEqual(errors, []);
  const report = { passed: true, fixture, sample, durations, nativeReviewFrame: Number(seek), draftRestored: true,
    approvalAndExport: true, longScriptSegments: 105, groupCount: 9, mobileOverflow, errors };
  await writeFile(resolve(fixture, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} catch (error) {
  if (page) await page.screenshot({ path: resolve(fixture, "failure.png"), fullPage: true }).catch(() => {});
  console.error(fixture);
  throw error;
} finally {
  await browser?.close();
  service.kill();
  await writeFile(resolve(fixture, "server.log"), logs);
}
