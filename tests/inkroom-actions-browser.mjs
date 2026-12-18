// 启动真实工作台，用隔离数据库验证朱墨浅色操作色和其他主题回退。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

await mkdir("work", { recursive: true });
const fixture = await mkdtemp(resolve("work/inkroom-actions-"));
const port = process.env.DIRECTOR_INKROOM_TEST_PORT ?? "18853";
const base = `http://127.0.0.1:${port}`;
const call = (name, args = {}) => directorCall(name, args, base);
const service = spawn(resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data") },
  stdio: ["ignore", "pipe", "pipe"],
});
const stopped = new Promise(done => service.once("close", done));
let logs = "";
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });
let browser, page, passed = false;

try {
  for (let i = 0; i < 50; i++) {
    const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(500) }).then(res => res.json()).catch(() => null);
    if (health?.pid === service.pid) break;
    if (i === 49 || service.exitCode !== null) throw new Error(logs || "测试服务启动失败");
    await delay(200);
  }
  const project = await call("createProject", { name: "朱墨按钮验收", goal: "比较铜金色操作按钮", script: "春水初生。" });
  await call("updatePreferences", { patch: { palette: "inkroom", theme: "light" } });
  const launch = process.env.DIRECTOR_INKROOM_BROWSER;
  browser = await chromium.launch(launch ? { executablePath: launch, args: ["--no-sandbox"] } : { channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 950 }, colorScheme: "dark" });
  page.setDefaultTimeout(9000);
  const button = name => page.getByRole("button", { name });
  const setTheme = async (palette, theme) => {
    await call("updatePreferences", { patch: { palette, theme } });
    await page.waitForFunction(([palette, theme]) => document.documentElement.dataset.palette === palette &&
      document.querySelector('meta[name="color-scheme"]')?.content === (theme === "system" ? "light dark" : theme), [palette, theme]);
  };
  const style = item => item.evaluate(el => {
    const css = getComputedStyle(el);
    return { background: css.backgroundColor, color: css.color, filter: css.filter, sheen: getComputedStyle(el, "::after").content };
  });
  const proof = async (item, name) => {
    if (process.env.DIRECTOR_INKROOM_PROOF) await item.screenshot({ path: resolve(fixture, name + ".png") });
  };

  await page.goto(base + "/?module=projects");
  await page.waitForFunction(() => document.documentElement.dataset.palette === "inkroom" &&
    document.querySelector('meta[name="color-scheme"]')?.content === "light");
  const sample = button(/新建项目/);
  await sample.waitFor();
  const reference = await style(sample);
  assert.equal(reference.background, "rgb(243, 173, 118)");
  assert.equal(reference.filter, "none");
  assert.equal(reference.sheen, 'none');
  await proof(sample, "new-project");
  await button("删除").first().waitFor();
  const danger = await style(button("删除").first());
  const expectedDanger = await page.evaluate(() => {
    const swatch = document.createElement("span");
    swatch.style.cssText = "color:var(--button-danger-ink);background:var(--button-danger-fill)";
    document.body.append(swatch);
    const { color, backgroundColor } = getComputedStyle(swatch);
    swatch.remove();
    return { color, backgroundColor };
  });
  assert.equal(danger.background, expectedDanger.backgroundColor);
  assert.equal(danger.color, expectedDanger.color);
  await sample.click();
  assert.deepEqual(await style(button("创建项目")), reference);
  await proof(button("创建项目"), "create");

  await page.goto(base + `/?module=projects&project=${project.id}`);
  for (const [panel, name, image] of [["项目信息", "保存项目信息", "save-info"], ["设计系统", "启用设计系统栈", "enable-stack"]]) {
    await page.getByRole("button", { name: panel, exact: true }).click();
    const item = button(name).first();
    await item.waitFor();
    assert.deepEqual(await style(item), reference, name);
    await proof(item, image);
    await page.keyboard.press("Escape");
  }
  await page.getByRole("link", { name: "视觉规划", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("module") === "plan");
  const createTask = page.getByRole("button",{name:"创建制作任务",exact:true});
  await createTask.waitFor();
  assert.equal(await createTask.isDisabled(),true);
  await page.getByLabel("跳过场景规划的理由").fill("仅校对解说词的发音，不制作画面");
  assert.equal(await createTask.isEnabled(),true);
  for (const [name, image] of [[/新增场景/, "add-scene"], ["创建制作任务", "create-run"]]) {
    const item = button(name);
    await item.waitFor();
    assert.deepEqual(await style(item), reference, String(name));
    await proof(item, image);
  }
  await button(/新增场景/).click();
  const save = button("保存场景");
  await save.waitFor();
  assert.deepEqual(await style(save), reference);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await style(save), reference);
  await setTheme("inkroom", "dark");
  assert.equal((await style(save)).background, "rgb(255, 210, 141)");
  assert.equal((await style(save)).filter, "none");
  await setTheme("inkroom", "system");
  assert.equal((await style(save)).background, "rgb(255, 210, 141)");
  await page.emulateMedia({ colorScheme: "light" });
  assert.deepEqual(await style(save), reference);
  await setTheme("porcelain", "light");
  assert.equal((await style(save)).background, "rgb(160, 198, 178)");
  assert.equal((await style(save)).filter, "none");

  passed = true;
  console.log(JSON.stringify({ passed, fixture, checks: ["创作项目与文案浮窗按钮", "创建项目", "视觉规划新增/保存/生成", "手机", "删除保留警示色", "朱墨深色与系统跟随", "瓷系不变"] }));
} finally {
  if (!passed && page) await page.screenshot({ path: resolve(fixture, "failure.png") }).catch(() => {});
  await browser?.close();
  if (service.exitCode === null) service.kill();
  await stopped;
  if (passed && !process.env.DIRECTOR_INKROOM_PROOF) await rm(fixture, { recursive: true, force: true });
  else if (!passed) console.error(logs);
}
