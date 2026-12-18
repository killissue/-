import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const root = process.cwd();
await mkdir(resolve(root, "work"), { recursive: true });
const fixture = await mkdtemp(resolve(root, "work/library-favorites-"));
const port = process.env.DIRECTOR_FAVORITES_TEST_PORT ?? "18851";
const base = `http://127.0.0.1:${port}`;
const call = (name, args = {}) => directorCall(name, args, base);
const service = spawn(resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data") },
  stdio: ["ignore", "pipe", "pipe"],
});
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
  await fetch(base + "/api/backup", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(async res => assert.ok(res.ok, await res.text()));
  const helpers = ["a", "b", "c"];
  for (const [i, suffix] of helpers.entries()) {
    await call("upsertCapability", {
      slug: "favorite-fixture-" + suffix, name: "验证技能 " + suffix.toUpperCase(), description: "", version: "1",
      repo_url: "", license: "", attribution: "", kind: i === 2 ? "skill-pack" : "skill", status: "registered-manual",
      interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], notes: "",
    });
  }
  const entries = JSON.parse(await readFile(resolve(root, "library/guides/design-assets/catalog.json"), "utf8")).resources;
  const [commonResource, midResource, preferredResource] = entries.slice(0, 3);
  assert.ok(preferredResource);
  const original = "风吹过海面。";
  const { id: project_id } = await call("createProject", { name: "验证 · 资料和 Skill 收藏", goal: "测试收藏与频次排序", script: original });
  const { id: run_id } = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id, title: "验证 · 小目标候选" });
  await call("planRunSteps", { run_id, steps: [{ key: "a", title: "记录首轮制作" }, { key: "b", title: "测试候选顺序" }] });
  await call("claimRun", { id: run_id, claimed_by: "test" });
  await call("startRun", { id: run_id });
  await call("updateRunStep", { run_id, key: "a", status: "completed", note: "已完成首轮", usage: [{ slug: "favorite-fixture-a", kind: "skill" }] });
  await call("updateRunStep", { run_id, key: "b", status: "running", note: "已开始", usage: [{ slug: "favorite-fixture-a", kind: "skill" }, { slug: "favorite-fixture-b", kind: "skill" }] });
  for (const [i, ref] of [commonResource, commonResource, midResource].entries()) {
    await call("createAnnotation", { project_id, run_id, kind: "keep", text: "引用计数验证 " + i, design_resource_ids: [ref.id] });
  }
  const skillsBefore = await call("getCapabilityUsage");
  const resourcesBefore = await call("getDesignResourceUsage");
  const launch = process.env.DIRECTOR_FAVORITES_BROWSER;
  browser = await chromium.launch(launch ? { executablePath: launch, args: ["--no-sandbox"] } : { channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  const retiredReads = [];
  page.on("request", request => { if (request.url().includes("/guides/openmotion/")) retiredReads.push(request.url()); });
  page.on("pageerror", error => errors.push(error.message));
  const proof = async name => { if (process.env.DIRECTOR_FAVORITES_PROOF) await page.screenshot({ path: resolve(fixture, name + ".png") }); };
  const star = title => page.getByRole("button", { name: "收藏 " + title, exact: true });
  const view = () => page.getByRole("group", { name: "资料分类" });
  const gotoResources = () => page.goto(base + "/?module=capabilities&resource=design");
  await gotoResources();
  await page.setViewportSize({ width: 390, height: 844 });
  const directory = view().getByRole("button", { name: /^长期资料/ });
  const add = page.getByRole("button", { name: "新增本地资料", exact: true });
  await add.waitFor();
  assert.equal(await directory.getAttribute("aria-pressed"),"true");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.setViewportSize({ width: 1440, height: 960 });
  await star(preferredResource.title).click();
  await star(preferredResource.title).and(page.locator('[aria-pressed="true"]')).waitFor();
  const sort = page.getByLabel("排序");
  await sort.selectOption("usage");
  const titles = page.locator(".motion-resource-results .motion-resource-title");
  assert.deepEqual((await titles.allTextContents()).slice(0, 3), [preferredResource.title, commonResource.title, midResource.title]);
  await page.getByRole("button", { name: "已收藏资料", exact: true }).click();
  assert.deepEqual(await titles.allTextContents(), [preferredResource.title]);
  await proof("resources");
  await view().getByRole("button", { name: "收藏", exact: true }).click();
  await page.getByRole("region", { name: "收藏", exact: true }).waitFor();
  assert.equal(await star(preferredResource.title).count(), 0);

  await page.getByRole("group", { name: "能力与资料视图" }).getByRole("button", { name: "能力登记", exact: true }).click();
  await page.getByRole("combobox", {name:"能力分类"}).selectOption("skill");
  const skills = page.getByRole("region", { name: "能力登记记录" });
  const designSkills = skills.getByRole("region", { name: "设计系统 Skill", exact: true });
  const vfx = designSkills.getByRole("listitem").filter({ hasText: "视频特效构建" });
  const skillSearch = skills.getByRole("textbox", { name: "按关键词搜索能力" });
  await skillSearch.fill("冲击波");
  await vfx.getByText("未验证", { exact: true }).waitFor();
  assert.match(await vfx.innerText(), /来源：视频特效技能/);
  await skillSearch.fill("没有这个技能abc123");
  await designSkills.getByText("没有匹配的设计系统 Skill。", { exact: true }).waitFor();
  await skillSearch.fill("");
  const capStar = name => skills.getByRole("button", { name: "收藏 验证技能 " + name, exact: true });
  await capStar("C").click();
  await capStar("C").and(skills.locator('[aria-pressed="true"]')).waitFor();
  const filter = skills.getByRole("button", { name: "收藏", exact: true });
  await filter.click();
  assert.equal(await filter.getAttribute("aria-pressed"), "true");
  assert.equal(await capStar("A").count(), 0);
  assert.equal(await designSkills.count(), 0);
  await proof("skills");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const selectBox = await skills.getByRole("combobox", { name: "能力分类" }).boundingBox();
  const filterBox = await filter.boundingBox();
  const addBox = await skills.getByRole("button", { name: "＋ 登记新能力", exact: true }).boundingBox();
  assert.ok(Math.abs(selectBox.y - filterBox.y) < 4 && selectBox.x + selectBox.width <= filterBox.x);
  assert.ok(Math.abs(addBox.y - filterBox.y) < 4 && filterBox.x + filterBox.width < addBox.x);
  await filter.click();
  assert.equal(await filter.getAttribute("aria-pressed"), "false");
  await capStar("A").waitFor();

  await page.goto(base + `/?module=projects&project=${project_id}`);
  const editor = page.getByRole("region", { name: "文案编辑", exact: true });
  await editor.locator("fieldset").getByText("改稿", { exact: true }).click();
  const area = editor.getByRole("textbox", { name: "文案正文", exact: true });
  await area.fill(original + "镜头推进。");
  await area.press("End");
  for (let i = 0; i < 5; ++i) await area.press("Shift+ArrowLeft");
  await editor.getByRole("button", { name: "挂参考", exact: true }).click();
  const form = editor.getByRole("form", { name: "给选段挂参考", exact: true });
  await form.getByText("关联 Skill", { exact: true }).click();
  const capPicker = form.getByRole("combobox", { name: "已登记 Skill" });
  const capOptions = () => capPicker.locator('option[value^="favorite-fixture-"]').evaluateAll(items => items.map(item => item.value));
  await capPicker.locator('option[value="favorite-fixture-c"]').waitFor({ state: "attached" });
  assert.deepEqual(await capOptions(), ["favorite-fixture-c", "favorite-fixture-a", "favorite-fixture-b"]);
  assert.equal(await capPicker.inputValue(), "");
  assert.equal(await capPicker.locator("option").filter({ hasText: "视频特效构建" }).count(), 0);
  await form.getByText("关联设计资源", { exact: true }).click();
  const resourcePicker = form.locator(".annotation-resource-options input");
  await resourcePicker.first().waitFor();
  const resourceOptions = () => resourcePicker.evaluateAll(items => items.map(item => [item.value, item.checked]));
  assert.deepEqual((await resourceOptions()).slice(0, 3), [[preferredResource.id, false], [commonResource.id, false], [midResource.id, false]]);
  await proof("pickers-mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const cli = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, ["scripts/director.mjs", ...args], { env: { ...process.env, DIRECTOR_URL: base } })).stdout);
  const lookup = await cli("resources");
  assert.equal(lookup.results[0].id, preferredResource.id);
  assert.equal(lookup.results[0].favorite, true);
  // 其他资料的说明也可能提到这个标识。
  const matches = (await cli("resources", "--query", commonResource.id)).results;
  assert.equal(matches[0].id, commonResource.id);
  assert.equal(matches.some(item => item.id === preferredResource.id), false);

  const manager = await context.newPage();
  await manager.goto(base + `/?module=overview&run=${run_id}`);
  const step = manager.getByRole("region", { name: "选中节点的详情" });
  await step.getByRole("heading", { name: "测试候选顺序", exact: true }).waitFor();
  await step.getByText("能力建议与选用", { exact: true }).click();
  const candidate = step.getByRole("checkbox", { name: /验证技能 C/ });
  await candidate.waitFor();
  assert.equal(await candidate.isChecked(), false);
  assert.match(await step.locator("fieldset li").first().innerText(), /验证技能 C/);
  await manager.goto(base + "/?module=capabilities&resource=design");
  await manager.getByRole("button", { name: "已收藏资料", exact: true }).click();
  await manager.getByRole("button", { name: "收藏 " + preferredResource.title, exact: true, pressed: true }).click();
  await resourcePicker.first().and(page.locator(`input[value="${commonResource.id}"]`)).waitFor();
  await manager.getByRole("group", { name: "能力与资料视图" }).getByRole("button", { name: "能力登记", exact: true }).click();
  await manager.getByRole("combobox", {name:"能力分类"}).selectOption("skill");
  await manager.getByRole("region", { name: "能力登记记录" }).getByRole("button", { name: "收藏 验证技能 C", exact: true, pressed: true }).click();
  for (let i = 0; i < 24 && (await capOptions())[0] !== "favorite-fixture-a"; i++) await delay(150);
  assert.deepEqual(await capOptions(), ["favorite-fixture-a", "favorite-fixture-b", "favorite-fixture-c"]);
  assert.deepEqual(await call("getLibraryFavorites"), {
    resource_ids: [], capability_ids: [], picker_stats: { guide: {}, palette: {} },
  });
  assert.deepEqual(await call("getDesignResourceUsage"), resourcesBefore);
  assert.deepEqual(await call("getCapabilityUsage"), skillsBefore);
  assert.deepEqual(retiredReads, []);
  assert.deepEqual(errors, []);
  passed = true;
  console.log(JSON.stringify({ passed, fixture, checked: ["可按触发词找到设计系统 Skill，显示来源和验证状态，不加入登记选择器", "收藏及筛选设计资料", "原媒体收藏独立", "收藏及筛选 Skill 包", "文案关联的资料 / Skill 排序", "CLI 资料检索排序与筛选", "小目标候选收藏置顶但不选用", "跨标签页取消实时更新", "不自动选用或增加计数", "390px 无横向溢出"] }));
} finally {
  if (!passed && page) await page.screenshot({ path: resolve(fixture, "failure.png") }).catch(() => {});
  await browser?.close();
  const stopped = new Promise(done => service.once("close", done));
  if (service.exitCode === null) { service.kill(); if (service.signalCode === null) await stopped; }
  if (!passed || process.env.DIRECTOR_FAVORITES_PROOF) {
    await writeFile(resolve(fixture, "server.log"), logs);
    console.log(fixture);
  } else await rm(fixture, { recursive: true, force: true });
}
