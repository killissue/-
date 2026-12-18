import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

// Start the real application with a private database. Reuse its SSE to signal CLI changes.
const root = process.cwd();
await mkdir(resolve(root, "work"), { recursive: true });
const fixture = await mkdtemp(resolve(root, "work/human-task-toast-"));
const folder = resolve(fixture, "deliverables");
await mkdir(folder);
await writeFile(resolve(folder, "review.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAF0lEQVR4nGPUcI9gIAUwkaR6VAOtNAAAZloA2S8vG5kAAAAASUVORK5CYII=", "base64"));
const port = process.env.DIRECTOR_TOAST_TEST_PORT ?? "18846";
const base = `http://127.0.0.1:${port}`;
const call = (name, args = {}) => directorCall(name, args, base);
const service = spawn(resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data"), DIRECTOR_DELIVERABLES_DIR: folder },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });
let browser, page;
let passed = false;
try {
  for (let i = 0; i < 50; i++) {
    const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(500) }).then(res => res.json()).catch(() => null);
    if (health?.pid === service.pid) break;
    if (i === 49 || service.exitCode !== null) throw new Error(logs || "测试服务启动失败");
    await delay(200);
  }
  const { id: project_id } = await call("createProject", { name: "测试项目 · 潮汐观测", script: "内部样张", goal: "验证人工待办闭环" });
  const { id: run_id } = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id, title: "潮汐观测 · 执行单" });
  await call("claimRun", { id: run_id, claimed_by: "test" });
  await call("startRun", { id: run_id });
  await call("planRunSteps", { run_id, steps: [
    { key: "old", title: "历史待办（不回放）" }, { key: "select", title: "确认封面构图" },
    { key: "record", title: "选择旁白读法" }, { key: "finish", title: "核对交付时长" },
  ] });
  const step = (key, status, note) => call("updateRunStep", { run_id, key, status, note });
  const tasks = async () => (await call("listHumanTasks")).tasks;
  await step("old", "waiting", "已经存在的待办");
  assert.equal((await tasks()).length, 1);

  const launch = process.env.DIRECTOR_TOAST_BROWSER;
  browser = await chromium.launch(launch ? { executablePath: launch, args: ["--no-sandbox"] } : { channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const initialList = page.waitForResponse(res => res.url().endsWith("/actions") && res.request().postDataJSON()?.action === "listHumanTasks");
  await page.goto(base + "/?module=settings");
  await initialList;
  await page.getByRole("heading", { name: "设置", exact: true }).waitFor();
  const toast = page.getByLabel("人工待办提示", { exact: true });
  assert.equal(await toast.count(), 0);
  await step("select", "waiting", "两套方案都完成，请确认你更偏向哪一套。");
  await toast.getByText("确认封面构图", { exact: true }).waitFor();
  const prior = (await tasks()).find(task => task.step_key === "select").id;
  await step("select", "waiting", "先对照两张封面。");
  assert.equal((await tasks()).find(task => task.step_key === "select").id, prior);
  await toast.getByText("先对照两张封面。").waitFor();

  const checkRight = async () => {
    await toast.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const { x, width } = await toast.boundingBox();
    assert.ok(page.viewportSize().width - x - width <= 25);
    assert.ok(x >= 0);
    const icon = toast.locator(".human-toast-icon");
    const [, card, mark] = await Promise.all([icon.locator("svg > circle").waitFor(), toast.boundingBox(), icon.boundingBox()]);
    assert.ok(mark.x + mark.width < (await toast.locator(".human-toast-open").boundingBox()).x);
    assert.ok(Math.abs((mark.y + mark.height / 2) - (card.y + card.height / 2)) <= 1, "感叹号应相对整个提示框上下居中");
    const shape = await toast.evaluate(card => {
      const { left, top, height } = card.getBoundingClientRect();
      const hits = (x, y) => card.contains(document.elementFromPoint(left + x, top + y));
      return {
        center: hits(2, height / 2),
        // At a quarter-height a true semicircle is inset by about 6.7% of the card height.
        quarters: [height / 4, 3 * height / 4].map(y => [hits(height * .03, y), hits(height * .12, y)]),
        corners: [hits(8, 8), hits(8, height - 8)],
        iconBorder: getComputedStyle(card.querySelector(".human-toast-icon")).borderLeftWidth,
      };
    });
    assert.deepEqual(shape, { center: true, quarters: [[false, true], [false, true]], corners: [false, false], iconBorder: "0px" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  };
  await checkRight();
  await toast.locator(".human-toast-open").hover();
  if (process.env.DIRECTOR_TOAST_PROOF) await page.screenshot({ path: resolve(fixture, "desktop.png") });

  // Multiple arrivals queue. Hover keeps the current one readable past 5 seconds.
  await step("record", "waiting", "请在音色 A 和 B 中选一个。");
  await delay(5250);
  assert.equal(await toast.getByText("确认封面构图", { exact: true }).count(), 1);
  await page.mouse.move(5, 5);
  await toast.locator(".human-toast-open").click();
  await page.waitForURL(new RegExp(`module=overview&run=${run_id}`));
  await page.getByRole("region", { name: "选中节点的详情" }).getByRole("heading", { name: "确认封面构图", exact: true }).waitFor();
  await toast.getByText("选择旁白读法", { exact: true }).waitFor();
  await page.mouse.move(5, 5);
  await toast.waitFor({ state: "hidden", timeout: 8000 });
  assert.ok((await tasks()).some(task => task.step_key === "record"), "自动消失不能清除待办");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await step("finish", "waiting", "请复核最终时长。");
  await toast.getByText("核对交付时长", { exact: true }).waitFor();
  assert.equal(await toast.evaluate(el => getComputedStyle(el).animationName), "none");
  await checkRight();
  if (process.env.DIRECTOR_TOAST_PROOF) await page.screenshot({ path: resolve(fixture, "mobile.png") });
  await toast.getByRole("button", { name: "关闭提示" }).click();
  await toast.waitFor({ state: "hidden" });
  assert.ok((await tasks()).some(task => task.step_key === "finish"));
  await step("select", "completed", "已确认"); await step("record", "completed", "已确认"); await step("finish", "completed", "已确认");
  assert.equal((await tasks()).length, 1);

  const artifact = { label: "新一版封面", ref: "deliverables/review.png" };
  const batch = await call("addRunBatch", { run_id, note: "供人工复核", outputs: [artifact] });
  await toast.getByText("新交付批次待审片", { exact: true }).waitFor();
  await toast.locator(".human-toast-open").click();
  await page.waitForURL(new RegExp(`module=runs&run=${run_id}`));
  const review = page.getByTestId(`review-workspace-${run_id}`);
  await review.waitFor();
  const note = await call("createAnnotation", { project_id, run_id, batch_id: batch.batch_id, output_label: artifact.label, address: "", kind: "change", text: "请加亮上边框" });
  assert.equal((await tasks()).filter(task => task.kind === "annotation").length, 0);
  const addressed = await call("addRunBatch", { run_id, note: "已经加亮", outputs: [{ ...artifact, label: "已加亮封面" }], responds_to: [note.id], response_versions: { [note.id]: 1 } });
  assert.ok(addressed.batch_id);
  await toast.waitFor();
  if (await toast.getByText("新交付批次待审片", { exact: true }).count()) await toast.getByRole("button", { name: "关闭提示" }).click();
  await toast.getByText("批注回应待确认", { exact: true }).waitFor();
  await toast.locator(".human-toast-open").click();
  await review.getByRole("button", { name: "批注面板", exact: true, expanded: true }).waitFor();
  await review.getByTestId("review-thread").getByText("请加亮上边框", { exact: true }).first().waitFor();
  const ann = (await tasks()).find(task => task.annotation_id === note.id);
  assert.equal(ann.kind, "annotation");
  if (await toast.getByText("新交付批次待审片", { exact: true }).count()) await toast.getByRole("button", { name: "关闭提示" }).click();
  await page.mouse.move(5, 5);
  await toast.waitFor({ state: "hidden" });
  const createIntent = () => call("draftIntentContract", { project_id, target: "封面层次", purpose: "固定左上光向", invariants: [{ id: "light", text: "光源始终从左上" }] });
  const execution = page.getByRole("button", { name: "执行控制", exact: true });
  await execution.click();
  const dialog = page.getByRole("dialog", { name: "执行控制", exact: true });
  await dialog.waitFor();
  await createIntent();
  assert.ok((await tasks()).some(task => task.kind === "intent"));
  assert.equal(await toast.count(), 0);
  await dialog.getByRole("button", { name: /返回审片/ }).click();
  await toast.getByText("意图契约待确认", { exact: true }).waitFor();
  await toast.locator(".human-toast-open").click();
  await dialog.getByRole("button", { name: "意图控制", exact: true, pressed: true }).waitFor();
  await dialog.getByRole("button", { name: /封面层次/ }).waitFor();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, fixture, checked: ["SSE", "旧事项不回放", "同一状态不重复", "多条排队", "悬停暂停", "自动消失", "右侧与无横向滚动", "弹窗左边沿为连续半圆，感叹号居中且无小圈", "390px / 减弱动态", "手动关闭不修改数据库", "小目标直达", "批次直达", "批注区直达", "模态窗口期间排队", "意图审批直达"] }));
  passed = true;
} finally {
  if (!passed && page) await page.screenshot({ path: resolve(fixture, "failure.png") }).catch(() => {});
  await browser?.close();
  service.kill();
  if (!passed || process.env.DIRECTOR_TOAST_PROOF) {
    await writeFile(resolve(fixture, "server.log"), logs);
    console.log(fixture);
  } else {
    await new Promise(done => service.once("close", done));
    await rm(fixture, { recursive: true, force: true });
  }
}
