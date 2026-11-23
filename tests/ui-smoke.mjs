// 界面冒烟测试：在隔离的数据目录和端口上启动导演台，用真实浏览器打开新面板，
// 确认页面能渲染、没有未捕获的脚本错误、组件调用动作时没有参数校验错误。
// 用法：node tests/ui-smoke.mjs（需要先 npm run build；使用本机 Edge）。开发验证.cmd 会在构建后自动运行。
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const fixture = mkdtempSync(resolve(root, "work/ui-smoke-"));
const port = "18737";
const base = `http://127.0.0.1:${port}`;
let logs = "";
const service = spawn(resolve(root, "node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data"), DIRECTOR_DELIVERABLES_DIR: resolve(fixture, "deliverables") },
});
mkdirSync(resolve(fixture, "deliverables"), { recursive: true });
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });

async function waitFor(check, label, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const result = await check(); if (result) return result; } catch { /* 服务还没起来 */ }
    await new Promise(done => setTimeout(done, 150));
  }
  throw new Error(`等待超时：${label}\n${logs}`);
}
async function call(action, args = {}) {
  const response = await fetch(`${base}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, args }) });
  const value = await response.json();
  if (!response.ok || !value.ok) throw new Error(`${action}：${JSON.stringify(value)}`);
  return value.data;
}

const checked = [];
const problems = [];
let browser;
try {
  await waitFor(async () => (await fetch(`${base}/api/health`)).ok, "测试服务启动");
  const { id: projectId } = await call("createProject", { name: "界面冒烟", goal: "品牌短片", script: "" });
  await call("setProjectFilmType", { project_id: projectId, film_type: "brand" });
  const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
  await call("upsertScene", { ...blank, project_id: projectId, title: "意象", slug: "image", dur_frames: 60, intent: "一个画面想法" });
  await call("upsertScene", { ...blank, project_id: projectId, title: "落款", slug: "sign", dur_frames: 30, intent: "从意象长出落款" });
  await call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { entries: [{ system_id: "recent-design", role: "units-only" }] } });
  const { id: runId } = await call("createRun", { project_id: projectId });

  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1560, height: 1100 } });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(`脚本错误：${error.message}`));
  page.on("response", async response => {
    if (!response.url().endsWith("/actions") || response.ok()) return;
    try {
      const body = await response.json();
      if (String(body.error ?? "").includes("参数校验")) problems.push(`动作参数校验失败：${response.request().postData()?.slice(0, 200)} → ${body.error}`);
    } catch { /* 不是 JSON */ }
  });
  const step = async (name, run) => { await run(); checked.push(name); };

  await step("设计系统管理", async () => {
    await page.goto(`${base}/?module=systems`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "设计系统", exact: true }).first().waitFor();
    await page.getByRole("button", { name: /Recent\.design 设计技能/ }).first().waitFor();
    await page.getByLabel("单元类型").selectOption("style");
    await page.getByRole("button", { name: /剪纸分层/ }).first().click();
    await page.getByText(/影片风格 · 传统工艺/).first().waitFor();
    await page.getByText(/本质（不能改）/).first().waitFor();
  });
  await step("项目类型与设计系统栈", async () => {
    await page.goto(`${base}/?module=projects&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("项目类型").first().waitFor();
    await page.getByText(/推荐结构：/).first().waitFor();
    await page.getByText(/设计系统栈（多套叠加）/).first().waitFor();
  });
  await step("视觉规划的连贯与节奏", async () => {
    await page.goto(`${base}/?module=plan`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("规划所属项目").selectOption(String(projectId));
    await page.getByText(/连贯与节奏/).first().waitFor();
  });
  await step("执行模式与意图面板", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    await page.locator(`#run-card-${runId}`).first().waitFor();
    await page.locator(`#run-card-${runId}`).getByText(/执行模式/).first().waitFor();
    await page.locator(`#run-card-${runId}`).getByText(/意图与受控修改/).first().waitFor();
  });
  await page.waitForTimeout(500);
  if (problems.length) throw new Error(problems.join("\n"));
  console.log(`界面冒烟通过：${checked.join("、")}`);
} catch (error) {
  console.error(`界面冒烟失败（已通过：${checked.join("、") || "无"}）\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  service.kill();
}
