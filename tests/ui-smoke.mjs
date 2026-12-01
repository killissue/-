// 界面冒烟测试：在隔离的数据目录和端口上启动导演台，用真实浏览器打开新面板，
// 确认页面能渲染、没有未捕获的脚本错误、组件调用动作时没有参数校验错误。
// 用法：node tests/ui-smoke.mjs（需要先 npm run build；使用本机 Edge）。开发验证.cmd 会在构建后自动运行。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
  // 动态挑一个真实设计资料库里的资源用于冒烟测试，不写死具体 id/标题——
  // 目录条目会随用户在界面里增删资料变化，写死的 id 过一段时间就可能不存在了。
  const designCatalog = await (await fetch(`${base}/guides/design-assets/catalog.json`)).json();
  const referenceResource = designCatalog.resources.find(item => item.id !== "public-sign-figure" && item.guide);
  if (!referenceResource) throw new Error("本地设计资料目录里找不到除「公共标志小人」外、带制作资料的资源，无法完成界面冒烟测试");
  const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const referenceResourceNamePattern = new RegExp(escapeRegExp(referenceResource.title));
  const { id: projectId } = await call("createProject", { name: "界面冒烟", goal: "品牌短片", script: "" });
  await call("setProjectFilmType", { project_id: projectId, film_type: "brand" });
  const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
  await call("upsertScene", { ...blank, project_id: projectId, title: "意象", slug: "image", dur_frames: 60, intent: "一个画面想法" });
  await call("upsertScene", { ...blank, project_id: projectId, title: "落款", slug: "sign", dur_frames: 30, intent: "从意象长出落款" });
  await call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { entries: [{ system_id: "video-vfx", role: "units-only" }] } });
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

  await step("默认项目入口、文稿风格与新建项目打开设计画布", async () => {
    const navigation = page.getByRole("navigation", { name: "导演台模块" });
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "创作项目", exact: true }).waitFor();
      await page.waitForURL(/module=projects/);
      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await navigation.locator(".app-nav-item").first().waitFor();
      assert.deepEqual(await navigation.locator(".app-nav-label").allTextContents(), ["项目", "工作台", "设置"]);
      const projectTabs = page.getByRole("navigation", { name: "项目子选项" });
      assert.deepEqual(await projectTabs.getByRole("link").allTextContents(), ["创作项目", "视觉规划", "能力与资料", "设计系统", "经验沉淀"]);
      assert.equal(await projectTabs.getByText(/项目工作|共享资料/).count(), 0);
      assert.equal(await projectTabs.getByRole("group").count(), 0);
    }

    const newProject = page.getByRole("button", { name: /新建项目/ });
    const createProject = page.getByRole("button", { name: "创建项目", exact: true });
    await newProject.click();
    await page.getByRole("textbox", { name: "新项目名称" }).fill("文稿风格验证");
    const original = "为什么会下雨？\n原文先按自己的构思写。";
    const script = page.getByRole("textbox", { name: "新项目原文案" });
    await script.fill(original);
    const styles = page.getByRole("group", { name: "文稿风格（可选）" });
    const noStyle = styles.getByRole("radio", { name: "不指定", exact: true });
    const questionLed = styles.getByRole("radio", { name: "问题驱动科普", exact: true });
    assert.equal(await noStyle.isChecked(), true);
    await noStyle.press("ArrowRight");
    assert.equal(await questionLed.isChecked(), true);
    assert.equal(await script.inputValue(), original);
    await createProject.click();
    await page.waitForURL(/project=\d+/);
    const styledId = Number(new URL(page.url()).searchParams.get("project"));
    await page.reload();
    await page.getByText("文稿风格 · 问题驱动科普", { exact: true }).waitFor();

    const styled = await call("getProject", { id: styledId });
    assert.equal(styled.project.script_style, "question-led");
    assert.equal(styled.versions[0].version_no, 1);
    assert.equal(styled.versions[0].script, original);
    const pack = JSON.parse((await call("buildTaskPack", { project_id: styledId })).json);
    assert.equal(pack.project.script_style.label, "问题驱动科普");
    assert.ok(pack.project.script_style.description);

    await page.getByRole("button", { name: /全部项目/ }).click();
    await newProject.click();
    assert.equal(await noStyle.isChecked(), true);
    const createAndDraw = page.getByRole("button", { name: "创建并打开设计画布", exact: true });
    await createAndDraw.click();
    assert.equal(new URL(page.url()).searchParams.has("project"), false);
    await page.getByRole("textbox", { name: "新项目名称" }).fill("无预设文稿验证");
    await createAndDraw.press("Enter");
    await page.waitForURL(/project=\d+/);
    const plainId = Number(new URL(page.url()).searchParams.get("project"));
    const plain = await call("getProject", { id: plainId });
    assert.equal(plain.project.script_style, undefined);
    assert.equal(plain.versions[0].version_no, 1);
    const designDialog = page.getByRole("dialog", { name: "设计画布", exact: true });
    const canvas = designDialog.getByRole("region", { name: "关键帧草图", exact: true });
    const addTools = canvas.getByRole("group", { name: "添加元素" });
    await addTools.getByRole("button",{name:"矩形",exact:true}).waitFor();
    const basics = await addTools.getByRole("button").all();
    assert.equal(basics.length,6);
    for(const item of basics) {
      assert.equal((await item.textContent()).trim(),"");
      assert.equal(await item.locator("svg").count(),1);
      assert.ok(await item.getAttribute("aria-label"));
    }
    const frames = canvas.locator(".sketch-keyframes");
    const frameSummary = frames.locator("summary");
    const playhead = canvas.getByRole("slider", {name:"草图编辑播放头"});
    await canvas.getByRole("group", {name:"关键帧画布"}).waitFor();
    assert.equal(await playhead.isVisible(),false);
    await frameSummary.click();
    await playhead.waitFor();
    await frameSummary.click();
    await playhead.waitFor({state:"hidden"});
    const saveDraft = canvas.getByRole("button", { name: "保存草图", exact: true });
    assert.equal(await canvas.locator(".sketch-footer").getByRole("button", {name:"保存草图",exact:true}).count(),1);
    const saveInCorner = () => saveDraft.evaluate(button=>{
      const box=button.getBoundingClientRect();
      const pane=button.closest("[role=dialog], dialog").getBoundingClientRect();
      return box.bottom<=Math.min(pane.bottom,innerHeight)+1 && box.right>pane.left+pane.width/2 &&
        getComputedStyle(button.parentElement).position==="sticky";
    });
    const previousViewport=page.viewportSize();
    for(const width of [1560,390]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await saveInCorner(),`save stays in the lower-right at ${width}px`);
    }
    await page.setViewportSize(previousViewport);
    await canvas.getByRole("button",{name:"画布设置",exact:true}).click();
    await canvas.getByRole("combobox", { name: "参考位置" }).selectOption("frame");
    await canvas.getByRole("button",{name:"画布设置",exact:true}).click();
    await canvas.getByRole("group", { name: "添加元素" }).getByRole("button", { name: "矩形", exact: true }).click();
    await canvas.getByRole("button", { name: "保存草图", exact: true }).click();
    await canvas.getByText("草图已保存", { exact: true }).waitFor();
    const { state } = await call("getDesignSpace", { project_id: plainId });
    assert.deepEqual(state.sketches[0].sketch.anchor, { kind: "frame", frame: 0 });
    assert.equal(state.sketches[0].sketch.keyframes[0].shapes[0].kind, "rect");
    const more = canvas.locator(".sketch-more > summary");
    await more.click();
    await canvas.getByRole("button", { name: "预览动画", exact: true }).click();
    await canvas.getByRole("img", { name: "草图动画画面" }).locator("canvas").waitFor();
    const progress = canvas.getByRole("slider", { name: "草图播放进度" });
    await progress.focus();
    await progress.press("End");
    assert.equal(await progress.inputValue(), String(state.sketches[0].sketch.frames - 1));
    await more.click();
    await canvas.getByRole("button", { name: "结束预览", exact: true }).click();
    await canvas.getByRole("group", { name: "关键帧画布" }).waitFor();
    await designDialog.getByRole("button", { name: /返回项目/ }).click();
    await designDialog.waitFor({ state: "hidden" });
    const projectCanvas = page.getByRole("button", { name: "设计画布", exact: true });
    await projectCanvas.click();
    await canvas.locator(".sketch-layer-list").getByRole("button", { name: "矩形" }).waitFor();
    await page.keyboard.press("Escape");
    await designDialog.waitFor({ state: "hidden" });

    await page.goto(`${base}/?module=runs`, { waitUntil: "domcontentloaded" });
    await page.locator(".runs-filter summary").click();
    await page.getByRole("combobox", { name: "执行单按项目筛选" }).selectOption(String(plainId));
    await page.getByText("还没有执行单。", { exact: false }).waitFor();
    await page.locator(".workbench-topbar").getByRole("button", { name: "设计画布", exact: true }).click();
    await canvas.locator(".sketch-layer-list").getByRole("button", { name: "矩形" }).waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("项目切换、刷新、浏览器历史和共享资料沿用当前项目", async () => {
    const { projects } = await call("listProjects");
    const other = projects.find(project => project.id !== projectId);
    assert.ok(other);
    await page.goto(`${base}/?module=projects&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /去视觉规划/ }).waitFor();
    const nav = page.getByRole("navigation", { name: "项目子选项" });
    const planner = nav.getByRole("link", { name: "视觉规划", exact: true });
    assert.equal(await planner.getAttribute("href"), `?module=plan&project=${projectId}`);
    await planner.click();
    const projectPicker = page.getByRole("combobox", { name: "规划所属项目" });
    await projectPicker.waitFor();
    assert.equal(await projectPicker.inputValue(), String(projectId));
    await page.getByRole("heading", { name: "场景规划", exact: true }).waitFor();
    const customization = page.locator("#plan-taskpack details").filter({hasText:"自定义执行单"});
    const title = page.getByRole("textbox", { name: "执行单标题" });
    assert.equal(await title.isVisible(),false);
    await customization.locator("summary").click();
    await title.fill("甲项目的临时标题");
    await customization.locator("summary").click();
    assert.equal(await title.isVisible(),false);
    await customization.locator("summary").click();
    assert.equal(await title.inputValue(),"甲项目的临时标题");
    await projectPicker.selectOption(String(other.id));
    await page.waitForURL(url => url.searchParams.get("project") === String(other.id));
    if (!await title.isVisible()) await customization.locator("summary").click();
    assert.equal(await title.inputValue(), "");
    await page.reload();
    await projectPicker.waitFor();
    assert.equal(await projectPicker.inputValue(), String(other.id));
    await page.goBack();
    await page.waitForURL(url => url.searchParams.get("module") === "plan" && url.searchParams.get("project") === String(projectId));
    assert.equal(await projectPicker.inputValue(), String(projectId));
    await page.goForward();
    await page.waitForURL(url => url.searchParams.get("project") === String(other.id));
    await nav.getByRole("link", { name: "能力与资料", exact: true }).click();
    await planner.click();
    assert.equal(await projectPicker.inputValue(), String(other.id));
    await nav.getByRole("link", { name: "创作项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称", exact: true }).waitFor();
    await waitFor(async () => await page.getByRole("textbox", { name: "项目名称", exact: true }).inputValue() === other.name, "返回正确的项目详情");
  });

  await step("导演台图标打开进度，工作台直达预览", async () => {
    const navigation = page.getByRole("navigation", { name: "导演台模块" });
    const progress = navigation.getByRole("link", { name: "导演台 · AI 执行进度", exact: true });
    const workbench = navigation.getByRole("button", { name: /^工作台/ });
    const runUrl = (module) => (url) => url.searchParams.get("module") === module &&
      url.searchParams.get("run") === String(runId) && !url.searchParams.has("section");
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
      if (width === 390) assert.equal(await workbench.isVisible(), false);
      await progress.waitFor();
      assert.equal(await progress.getAttribute("href"), `?module=overview&run=${runId}`);
      if (width === 1560) await progress.press("Enter");
      else await progress.click();
      await page.waitForURL(runUrl("overview"));
      await page.getByRole("heading", { name: "AI 工作流程", exact: true }).waitFor();
      assert.equal(await progress.getAttribute("aria-current"), "page");
      assert.equal(await navigation.locator('.app-nav-item[aria-current="page"]').count(), 0);

      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await workbench.click();
      await page.waitForURL(runUrl("runs"));
      await page.locator(`#run-card-${runId}`).waitFor();
      assert.equal(await navigation.locator('.app-nav-item[aria-current="page"] .app-nav-label').textContent(), "工作台");
      assert.equal(await progress.getAttribute("aria-current"), null);
      assert.equal(await page.getByRole("navigation", { name: "工作台视图" }).count(), 0);
    }
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("总览直达设计系统和场景参考指南", async () => {
    await page.goto(`${base}/?module=overview`, { waitUntil: "domcontentloaded" });
    const tools = page.locator(".compact-shortcuts");
    await tools.getByRole("link", { name: "设计系统", exact: true }).press("Enter");
    await page.waitForURL("**/?module=systems");
    await page.getByRole("heading", { name: "设计系统", exact: true }).waitFor();
    await page.goBack();
    await tools.getByRole("link", { name: "场景参考指南", exact: true }).click();
    await page.waitForURL(url => url.searchParams.get("module") === "plan" && url.hash === "#plan-guides");
    const guides = page.locator("#plan-guides");
    const search = guides.getByRole("textbox", { name: "搜索场景参考指南" });
    await search.waitFor();
    await waitFor(() => guides.locator("summary").evaluate(node => node === document.activeElement), "指南面板获得焦点");
    await search.fill("css/css");
    const guide = guides.locator('a[href="/guides/css/css.md"]');
    await guide.waitFor();
    assert.equal((await context.request.get(`${base}${await guide.getAttribute("href")}`)).status(), 200);
    await page.reload();
    await search.waitFor();
    await page.getByText("项目规格", { exact: true }).click();
    await page.getByRole("textbox", { name: "画幅方案 1 的名称" }).waitFor();
  });

  await step("资源目录紧凑工具栏", async () => {
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(`${base}/?module=capabilities&resource=design`, { waitUntil: "domcontentloaded" });
      const library = page.getByRole("region", { name: "设计资料库" });
      const directory = library.getByRole("button", { name: "资源目录", exact: true });
      const add = library.getByRole("button", { name: "新增本地资料", exact: true });
      await add.waitFor();
      const [directoryBox, addBox] = await Promise.all([directory.boundingBox(), add.boundingBox()]);
      if (!directoryBox || !addBox || Math.abs(directoryBox.y - addBox.y) > 4) throw new Error("新增资料按钮未与目录同排");
      await add.click();
      await library.getByRole("button", { name: "取消", exact: true }).click();
      await add.waitFor();
      const card = library.locator(".motion-resource-card").filter({
        has: page.locator(".motion-resource-title").filter({ hasText: referenceResource.title }),
      });
      await card.locator("summary").click();
      const actions = card.getByRole("group", { name: "资料操作" });
      await actions.getByRole("link", { name: "阅读制作资料" }).waitFor();
      await actions.getByRole("button", { name: "复制创作引用" }).waitFor();
      await actions.getByRole("button", { name: "编辑", exact: true }).waitFor();
      if (await library.evaluate(element => element.scrollWidth > element.clientWidth + 1)) throw new Error("资源目录横向溢出");
    }
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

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
    await page.getByText(/设计系统（可叠加）/).first().waitFor();
    await page.getByRole("combobox", { name: "加入设计系统" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "清空设计系统选择" }).count(), 0);
  });
  await step("视觉规划的连贯与节奏", async () => {
    await page.goto(`${base}/?module=plan`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("规划所属项目").selectOption(String(projectId));
    await page.getByText(/连贯与节奏/).first().waitFor();
    const scenes = page.locator("#plan-scenes");
    const execution = page.locator("#plan-taskpack");
    assert.ok(await scenes.evaluate(node => node.compareDocumentPosition(document.getElementById("plan-taskpack")) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert.equal(await execution.getByRole("textbox", { name: "本次验收项" }).isVisible(),false);
    await execution.getByText("自定义执行单",{exact:true}).click();
    await execution.getByRole("textbox", { name: "本次验收项" }).waitFor();
    await execution.getByRole("button", { name: "生成执行单", exact: true }).waitFor();
    const json = page.getByRole("button", { name: "查看任务包 JSON", exact: true });
    assert.equal(await json.isVisible(), false);
    await page.getByText("高级操作", { exact: true }).click();
    await json.click();
    await page.getByRole("heading", { name: "任务包预览", exact: true }).waitFor();
  });
  await step("工作模式与预训练切换、建单及验收", async () => {
    await page.goto(`${base}/?module=overview`, { waitUntil: "domcontentloaded" });
    const modes = page.getByRole("group", { name: "新建执行单的默认用途" });
    const work = modes.getByRole("button", { name: "工作模式", exact: true });
    const pretrain = modes.getByRole("button", { name: "预训练", exact: true });
    await waitFor(async () => (await work.getAttribute("aria-pressed")) === "true", "默认选中工作模式");
    await pretrain.click();
    await waitFor(async () => (await call("getPreferences")).preferences.default_run_intent === "pretrain", "保存预训练设置");
    const pretrainRun = (await call("createRun", { project_id: projectId, title: "预训练验证" })).id;
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitFor(async () => (await pretrain.getAttribute("aria-pressed")) === "true", "刷新后保留预训练设置");
    await work.click();
    await waitFor(async () => (await call("getPreferences")).preferences.default_run_intent === "work", "保存工作模式设置");
    const workRun = (await call("createRun", { project_id: projectId, title: "工作模式验收验证" })).id;
    assert.equal((await call("getRunMode", { run_id: workRun })).record.mode, "production");
    assert.equal((await call("getRunMode", { run_id: pretrainRun })).record.mode, "debug");

    await call("claimRun", { id: workRun, claimed_by: "冒烟测试" });
    await call("startRun", { id: workRun });
    writeFileSync(resolve(fixture, "deliverables", "work-mode-check.md"), "工作模式验收验证\n", "utf8");
    const { batch_id } = await call("addRunBatch", { run_id: workRun, outputs: [{ label: "验证交付", ref: "deliverables/work-mode-check.md" }] });
    await call("acceptRunBatch", { run_id: workRun, batch_id });
    const { runs: [accepted] } = await call("listRuns", { run_id: workRun });
    assert.equal(accepted.run_intent, "work");
    assert.equal(accepted.workflow.phase, "accepted");
    assert.equal((await call("listReviewCases", { run_id: workRun })).total, 0);
  });

  await step("执行模式与意图面板", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    await page.locator(`#run-card-${runId}`).first().waitFor();
    const control = page.getByRole("button", { name: "执行控制", exact: true });
    const dialog = page.getByRole("dialog", { name: "执行控制" });
    await control.click();
    await dialog.getByText("工作模式", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "意图控制", exact: true }).click();
    await dialog.getByText(/意图与受控修改/).first().waitFor();
    await dialog.getByRole("button", { name: "交付与管理", exact: true }).click();
    await dialog.getByRole("button", { name: "领取", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "验证收据", exact: true }).click();
    const receiptProject = dialog.getByLabel("收据所属项目");
    await receiptProject.locator("option:checked").filter({ hasText: "界面冒烟" }).waitFor({ state: "attached" });
    await dialog.getByLabel("收据场景时刻").fill("image.start");
    await dialog.getByLabel("收据说明").fill("界面收据验证");
    await dialog.getByRole("button", { name: "登记收据", exact: true }).click();
    await dialog.getByText("界面收据验证", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    if (!(await control.evaluate(element => element === document.activeElement))) throw new Error("应返回执行控制入口");
  });

  await step("执行单批注留在审片，执行控制提交回应批次", async () => {
    const { id } = await call("createRun", { project_id: projectId, title: "执行单批注验证" });
    await call("claimRun", { id, claimed_by: "冒烟测试" });
    await call("startRun", { id });
    await call("addRunBatch", { run_id: id, outputs: [{ label: "文字交付", ref: "deliverables/notes.md" }] });
    await page.goto(`${base}/?module=runs&run=${id}`, { waitUntil: "domcontentloaded" });
    const review = page.getByTestId(`review-workspace-${id}`);
    const draftButton = review.getByRole("button", { name: "新增执行单批注", exact: true });
    await review.getByRole("button", { name: "批注面板", exact: true }).waitFor();
    if (!await draftButton.isVisible()) await review.getByRole("button", { name: "批注面板", exact: true }).click();
    await draftButton.click();
    const draft = review.locator(".review-draft");
    await draft.getByLabel("所在批次").selectOption("batch-1");
    await draft.getByLabel("交付文件").selectOption("文字交付");
    await draft.getByLabel("时刻地址（可选）").pressSequentially("image.start");
    assert.equal(await draft.getByLabel("时刻地址（可选）").inputValue(), "image.start");
    await draft.getByRole("textbox", { name: `执行单${id}批注内容` }).fill("请补文字交付的说明");
    await draft.getByRole("button", { name: "保存批注", exact: true }).click();
    await review.getByText("请补文字交付的说明", { exact: true }).first().waitFor();
    const { annotations } = await call("listAnnotations", { run_id: id });
    const [annotation] = annotations;
    assert.equal(annotation.batch_id, "batch-1");
    assert.equal(annotation.address, "image.start");
    assert.equal(annotation.output_label, "文字交付");
    assert.equal(annotation.anchor, null);

    await page.getByRole("button", { name: "执行控制", exact: true }).click();
    const control = page.getByRole("dialog", { name: "执行控制", exact: true });
    await control.getByRole("button", { name: "交付与管理", exact: true }).click();
    await control.getByText("批次交付与高级管理", { exact: true }).click();
    assert.equal(await control.getByText(/新建批注/).count(), 0);
    await control.getByRole("checkbox", { name: `批次回应批注${annotation.id}` }).check();
    await control.getByRole("textbox", { name: `执行单${id}批次产物1名称` }).fill("更新文字交付");
    await control.getByRole("textbox", { name: `执行单${id}批次产物1引用` }).fill("deliverables/revised-notes.md");
    await control.getByRole("button", { name: "追加这一批", exact: true }).click();
    await control.getByText(/已追加批次 batch-2/).waitFor();
    const result = (await call("listAnnotations", { run_id: id })).annotations[0];
    assert.equal(result.status, "addressed");
    assert.equal(result.handled_req_version, annotation.req_version);
    await page.keyboard.press("Escape");
  });
  await step("审片优先成片并按需展示参考对照", async () => {
    await call("claimRun", { id: runId, claimed_by: "ui-smoke" });
    await call("startRun", { id: runId });
    await call("addRunBatch", { run_id: runId, outputs: [
      { label: "演示成片", ref: "deliverables/preview.mp4" },
      { label: "附带抽帧", ref: "deliverables/contact-sheet.png" },
    ] });
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const asset = page.getByLabel(`执行单${runId}预览产物`);
    await asset.locator("option:checked").filter({ hasText: "演示成片" }).waitFor({ state: "attached" });
    const download = page.locator(".workbench-topbar").getByRole("link", { name: "下载当前批次视频", exact: true });
    await download.waitFor();
    if (!(await download.getAttribute("href")).endsWith("/preview.mp4") || await download.getAttribute("download") === null) throw new Error("右上角导出应下载当前成片");
    const panel = page.getByRole("region", { name: "参考对照" });
    if (await panel.count()) throw new Error("参考对照在审片打开时应默认收起");
    await page.getByText("更多工具", { exact: false }).first().click();
    const trigger = page.getByRole("button", { name: "参考对照", exact: true });
    await trigger.click();
    await panel.getByText("参考动作对照", { exact: true }).waitFor();
    await panel.getByText("音乐节拍参考", { exact: true }).waitFor();
    await trigger.click();
    await panel.waitFor({ state: "hidden" });
    await page.goto(`${base}/?module=runs&run=${runId}&motion=1`, { waitUntil: "domcontentloaded" });
    await panel.locator("details[open]").getByText("参考动作对照", { exact: true }).waitFor();
  });

  await step("重渲染规格独立于冻结时间轴与当前批次的下载", async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const profile = page.locator(".review-export-profile");
    assert.equal(await profile.isVisible(),false);
    await page.locator(".review-more-tools > summary").click();
    await profile.getByText("重渲染规格", { exact: true }).click();
    await profile.getByText(/30 fps · 90 帧 · 3 秒/).waitFor();
    assert.ok(await profile.locator(":scope > div").evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const menu=element.closest(".review-more-tools").querySelector(":scope > div").getBoundingClientRect();
      return menu.top >= 0 && menu.bottom <= innerHeight && bounds.width <= menu.width && document.documentElement.scrollHeight === innerHeight;
    }));
    await profile.getByRole("combobox", { name: "重渲染帧率", exact: true }).selectOption("60");
    await profile.getByRole("combobox", { name: "重渲染画幅", exact: true }).selectOption("vertical");
    await profile.getByText(/1080 × 1920 · 60 fps · 180 帧 · 3 秒/).waitFor();
    const scene = (await call("getRunBrief", { run_id: runId, scene_id: "image" })).scene;
    assert.equal(scene.fps, 30);
    assert.equal(scene.plan.dur, 60);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    await profile.getByRole("button", { name: "复制渲染参数" }).click();
    await profile.getByText("已复制渲染参数", { exact: true }).waitFor();
    assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), { run_id: runId, fps: 60, orientation: "vertical" });
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("桌面全屏同屏审片、设计画布紧邻批注、缩放定位与画布恢复", async () => {
    const video = "deliverables/anchor-preview.webm";
    const label = "定位验证视频";
    copyFileSync(resolve(root, "tests/fixtures/review-sample.webm"), resolve(fixture, video));
    await call("addRunBatch", { run_id: runId, outputs: [{ label, ref: video }] });
    const batch = (await call("listRuns", { run_id: runId })).runs[0].batches.at(-1);
    const anchorFrame = 36;
    const notes = [];
    for (const [x, text] of [[0.3, "同帧批注 A"], [0.6, "同帧批注 B"]]) {
      const { id } = await call("createAnnotation", {
        project_id: projectId, run_id: runId, batch_id: batch.id, output_label: label, kind: "change", text,
        anchor: { frame: anchorFrame, x, y: 0.4, output_ref: video },
      });
      notes.push({ id, text });
    }
    await call("applyDesignSpace", { project_id: projectId, expected_revision: 0, operation: { kind: "initialize", from: "scenes" } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const review = page.getByTestId(`review-workspace-${runId}`);
    const timeline = review.locator(".review-timeline-scroll");
    const marker = review.getByRole("button", { name: /定位第 36 帧批注/ });
    const frame = review.getByRole("spinbutton", { name: `执行单${runId}当前帧` });
    const noteButton = note => review.locator(".review-annotation-list button").filter({ hasText: note.text });
    const pin = note => review.getByRole("button", { name: `画面批注 #${note.id}：${note.text}`, exact: true, pressed: true });
    const markerInTimeline = () => marker.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const viewport = element.closest(".review-timeline-scroll");
      const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
      const label = viewport.querySelector(".review-track-label");
      return bounds.left >= left + label.offsetWidth - 1 && bounds.right <= left + viewport.clientWidth + 1;
    });
    await waitFor(() => review.locator("video").evaluate(video => video.readyState >= 2), "定位验证视频已加载");
    for (const [width, height] of [[1560, 1100], [1366, 768], [1280, 720], [1024, 768]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await review.evaluate(element => {
        const fits = selector => {
          const bounds = element.querySelector(selector).getBoundingClientRect();
          return bounds.height > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight + 1;
        };
        return document.documentElement.scrollHeight <= innerHeight + 1 &&
          [".review-stage", ".review-transport", ".review-timeline", ".review-tool-shelf"].every(fits);
      }), `${width}×${height} 审片操作需同屏可见`);
    }
    const compare = review.getByRole("button", { name: "双画面对照", exact: true });
    await compare.click();
    await review.locator(".review-viewers.is-compare .review-stage").nth(1).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 768);
    await compare.click();
    await review.locator(".review-viewers.is-compare").waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1560, height: 1100 });
    for (let count = 0; count < 2; count++) await review.getByRole("button", { name: "放大时间轴" }).click();
    await timeline.evaluate(element => { element.scrollLeft = 0; });
    assert.equal(await markerInTimeline(), false);
    await noteButton(notes[0]).click();
    await pin(notes[0]).waitFor();
    assert.equal(await frame.inputValue(), String(anchorFrame));
    assert.equal(await markerInTimeline(), true);
    assert.equal(await marker.getAttribute("aria-pressed"), "true");

    await marker.press("Enter");
    await pin(notes[1]).waitFor();
    assert.equal(await noteButton(notes[1]).getAttribute("aria-pressed"), "true");
    await marker.click();
    await pin(notes[0]).waitFor();
    await timeline.evaluate(element => { element.scrollLeft = 0; });
    await noteButton(notes[0]).press("Enter");
    assert.equal(await markerInTimeline(), true);

    const ruler = review.getByRole("slider", { name: "审片播放头" });
    await timeline.evaluate(element => { element.scrollLeft = 0; });
    await ruler.evaluate(element => element.focus({ preventScroll: true }));
    await page.keyboard.press("ArrowUp");
    assert.equal(await frame.inputValue(), String(anchorFrame + 1));
    assert.equal(await timeline.evaluate(element => element.scrollLeft), 0);
    await page.keyboard.press("ArrowDown");
    assert.equal(await frame.inputValue(), String(anchorFrame));

    const frameActions = review.getByRole("group", { name: "批注操作" });
    const openDesign = frameActions.getByRole("button", { name: "设计画布", exact: true });
    assert.equal(await frameActions.getByRole("button").count(),2);
    assert.equal((await frameActions.getByRole("button",{name:"标注工具",exact:true}).innerText()).trim(),"");
    assert.ok(await openDesign.isVisible());
    assert.equal(await page.locator(".workbench-topbar").getByRole("button", { name: "设计画布", exact: true }).count(), 0);
    const dialog = page.getByRole("dialog", { name: "设计画布", exact: true });
    const options = dialog.getByRole("button", { name: "方案与规则", exact: true });
    await openDesign.click();
    const canvas = dialog.getByRole("region", { name: "关键帧草图", exact: true });
    await canvas.getByRole("group", { name: "添加元素" }).getByRole("button", { name: "圆形", exact: true }).click();
    await canvas.getByRole("button", { name: "保存草图", exact: true }).click();
    await canvas.getByText("草图已保存", { exact: true }).waitFor();
    const design = await call("getDesignSpace", { project_id: projectId });
    assert.equal(design.state.sketches[0].sketch.keyframes.find(keyframe => keyframe.frame === anchorFrame)?.shapes[0]?.kind, "ellipse");
    await options.click();
    await dialog.getByRole("button", { name: "下一段", exact: true }).click();
    const section = dialog.locator(".cds-stage").getByRole("heading", { name: "落款", exact: true });
    await section.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await frame.inputValue(), String(anchorFrame));
    assert.equal(await noteButton(notes[0]).getAttribute("aria-pressed"), "true");
    assert.equal(await openDesign.evaluate(button => button === document.activeElement), true);
    await openDesign.press("Enter");
    await canvas.locator(".sketch-layer-list").getByRole("button", { name: "圆形" }).waitFor();
    await options.click();
    await section.waitFor();
    await page.goto(`${base}/?module=design&project=${projectId}&designView=sketch`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "设计画布", exact: true, pressed: true }).waitFor();
    await page.getByRole("button", { name: "3D 影棚", exact: true }).waitFor();
    await page.goto(`${base}/?module=design&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "方案与规则", exact: true, pressed: true }).waitFor();
  });
  await step("审片批注引用设计资源、打开资料卡并保留历史引用", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const review = page.getByTestId(`review-workspace-${runId}`);
    const thread = review.getByTestId("review-thread");
    await review.getByRole("button", { name: "标注工具", exact: true }).click();
    await review.getByRole("button", { name: "当前帧批注", exact: true }).click();
    const draft = review.locator(".review-draft");
    await draft.getByRole("textbox", { name: "批注内容" }).fill("对照资料的轮廓做修改");
    await draft.getByText("引用设计资源", { exact: true }).click();
    const search = draft.getByRole("searchbox", { name: "搜索设计资源" });
    await search.fill("public-sign-figure");
    await search.press("Enter");
    const choice = draft.getByRole("checkbox", { name: /公共标志小人/ });
    await choice.press("Space");
    assert.equal(await choice.isChecked(), true);
    await search.fill(referenceResource.id);
    await draft.getByRole("checkbox", { name: referenceResourceNamePattern }).check();
    await draft.getByRole("button", { name: "保存批注" }).click();
    const reference = thread.getByRole("link", { name: "公共标志小人", exact: true });
    const [resourceTab] = await Promise.all([page.waitForEvent("popup"), reference.click()]);
    const card = resourceTab.locator("details.motion-resource-card[open]");
    await card.getByText("公共标志小人", { exact: true }).waitFor();
    await resourceTab.close();
    await thread.getByRole("button", { name: "修改要求", exact: true }).click();
    const edit = thread.locator(".review-edit-requirement");
    await edit.getByText("引用设计资源 · 2", { exact: true }).click();
    await edit.getByRole("button", { name: "移除 公共标志小人", exact: true }).click();
    await edit.getByRole("button", { name: "保存新要求", exact: true }).click();
    await thread.getByText(/要求 v2/).first().waitFor();
    await thread.locator(".review-comments").getByRole("link", { name: "公共标志小人" }).waitFor();
    const { annotations } = await call("listAnnotations", { run_id: runId });
    const note = annotations.find(value => value.text === "对照资料的轮廓做修改");
    assert.equal(note.req_version, 2);
    assert.deepEqual(note.design_resources.map(item => item.id), [referenceResource.id]);
    assert.deepEqual(note.comments[0].design_resources.map(item => item.id), ["public-sign-figure", referenceResource.id]);
  });

  await page.waitForTimeout(500);
  await step("任务思维导图、节点详情和决定保存", async () => {
    const { id: mapRunId } = await call("createRun", { project_id: projectId });
    await call("planRunSteps", { run_id: mapRunId, steps: [
      { key: "prepare", title: "准备素材" },
      { key: "collect", title: "整理口播来源", parent_key: "prepare", tool: "Codex" },
      { key: "animate", title: "制作数据镜头", tool: "Remotion" },
      { key: "review", title: "人工审阅" },
    ] });
    await call("claimRun", { id: mapRunId, claimed_by: "界面冒烟" });
    await call("startRun", { id: mapRunId });
    await call("updateRunStep", { run_id: mapRunId, key: "collect", status: "completed", note: "参考资料已核对" });
    await call("updateRunStep", { run_id: mapRunId, key: "animate", status: "running", note: "正在渲染" });
    await call("updateRunStep", { run_id: mapRunId, key: "review", status: "waiting", note: "等待审阅" });
    await call("activateRunPool", { run_id: mapRunId, key: "animate", pool: "imagination", task: "探索数据镜头" });
    await page.goto(`${base}/?module=overview&run=${mapRunId}`, {waitUntil: "domcontentloaded"});
    const map = page.getByRole("region", { name: "任务思维导图" });
    const detail = page.getByRole("region", { name: "选中节点的详情" });
    await detail.getByRole("heading", { name: "制作数据镜头", exact: true }).waitFor();
    assert.equal(await map.locator('[data-goal="animate"] > button').getAttribute("aria-current"), "step");
    assert.equal(await map.locator(".goal-use-badge").count(), 0);
    for (const [slug, name, kind] of [["map-skill", "图表叙事", "skill"], ["map-render", "本地渲染", "cli"]]) {
      await call("upsertCapability", { slug, name, kind, description: "", version: "v1", repo_url: "", license: "",
        attribution: "", inputs: "", outputs: "", interfaces: [], checks: [], triggers: slug === "map-skill" ? ["数据镜头"] : [], status: "registered-manual", notes: "" });
    }
    await detail.getByText("能力建议与选用", { exact: true }).click();
    await detail.getByText("命中 数据镜头", { exact: false }).waitFor();
    const pick = detail.getByRole("checkbox", { name: "图表叙事", exact: true });
    await pick.click();
    await detail.getByText("选用已更新", { exact: true }).waitFor();
    assert.equal(await pick.isChecked(), true);
    assert.equal((await call("getCapabilityUsage")).rows.find(row => row.slug === "map-skill").goals, 0);
    await detail.getByRole("combobox", { name: "实际使用的能力" }).selectOption("map-skill");
    const usageDraft=detail.getByRole("textbox",{name:"采用说明或产物路径"});
    await usageDraft.fill("图表采用对照轴和分组");
    const capabilityFold=detail.locator(".goal-step-capabilities > summary");
    await capabilityFold.click();
    assert.equal(await usageDraft.isVisible(),false);
    await capabilityFold.click();
    assert.equal(await usageDraft.inputValue(),"图表采用对照轴和分组");
    await detail.getByRole("button", { name: "登记实际使用", exact: true }).click();
    const recorded=detail.locator(".goal-use-details");
    await recorded.locator("summary").waitFor();
    assert.equal(await recorded.getByText("图表采用对照轴和分组",{exact:true}).isVisible(),false);
    await recorded.locator("summary").click();
    await recorded.getByText("图表采用对照轴和分组",{exact:true}).waitFor();
    assert.equal((await call("getCapabilityUsage")).rows.find(row => row.slug === "map-skill").goals, 1);
    await call("updateRunStep", { run_id: mapRunId, key: "animate", status: "running", note: "已实际调用",
      usage: [{ slug: "map-skill", kind: "skill" }, { slug: "map-render", kind: "capability" }] });
    const activeNode = map.locator('[data-goal="animate"] > button');
    await activeNode.locator('[data-kind="skill"]').getByText("图表叙事").waitFor({ timeout: 18_000 });
    await activeNode.locator('[data-kind="capability"]').getByText("本地渲染").waitFor();
    await recorded.getByText("map-skill · v1", { exact: false }).first().waitFor();
    const parent = map.locator('[data-goal="prepare"] > button');
    await parent.click();
    assert.equal(await parent.getAttribute("aria-pressed"), "true");
    await detail.getByRole("heading", {name:"准备素材", exact:true}).waitFor();
    assert.equal(await detail.getByText("记录你的决定").count(), 0);
    const leaf = map.locator('[data-goal="collect"] > button');
    await leaf.press("Enter");
    await detail.locator(".goal-result").getByText("参考资料已核对", { exact: true }).waitFor();
    await detail.locator(".goal-updates > summary").click();
    await detail.getByText("记录你的决定", { exact: true }).click();
    await detail.getByRole("textbox", { name: "已确认的决定" }).fill("保留来源标记");
    await detail.getByRole("textbox", { name: "理由" }).fill("方便审片核对");
    await detail.getByRole("button", { name: "保存决定", exact: true }).click();
    await detail.getByText("保留来源标记", { exact: true }).waitFor();
    await page.getByRole("group", { name: "双池状态" }).getByRole("button", { name: /想象池/ }).press("Enter");
    const pool = detail.locator(".goal-pool");
    await pool.locator("summary").waitFor();
    assert.equal(await pool.evaluate(element => element.open), true);
    assert.equal(await pool.locator("summary").evaluate(element => element === document.activeElement), true);
    await detail.getByRole("button", { name: /返回导图节点/ }).click();
    assert.equal(await map.locator('[data-goal="animate"] > button').evaluate(element => element === document.activeElement), true);
    for (const width of [1560, 390, 320]) {
      await page.setViewportSize({ width, height: 950 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok((await leaf.boundingBox()).height >= 44);
    }
    await page.setViewportSize({width:1560,height:1100});
  });

  await step("Skill 分页、搜索和登记草稿独立", async () => {
    for (const [suffix, name, kind, interfaces] of [
      ["skill", "独立 Skill 验证", "skill", []],
      ["pack", "Skill 包验证", "skill-pack", []],
      ["face", "提供 Skill 接口的工具", "cli", [{ face: "skill", note: "交给 Agent 加载" }]],
      ["cli", "普通命令行工具验证", "cli", [{ face: "cli", note: "命令行调用" }]],
    ]) {
      await call("upsertCapability", { slug: `verify-cap-${suffix}`, name, kind, interfaces, description: "", version: "", repo_url: "", license: "", attribution: "", inputs: "", outputs: "", checks: [], triggers: [], status: "registered-manual", notes: "" });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/?module=capabilities`, { waitUntil: "domcontentloaded" });
    const menus = page.getByRole("group", { name: "能力与资料视图" });
    const skills = menus.getByRole("button", { name: "Skill", exact: true });
    const registry = menus.getByRole("button", { name: "能力登记", exact: true });
    const registryRecords = page.getByRole("region", { name: "能力登记记录", exact: true });
    const skillRecords = page.getByRole("region", { name: "Skill 记录", exact: true });
    const faceName = "提供 Skill 接口的工具";
    await registryRecords.getByText("普通命令行工具验证", { exact: true }).waitFor();
    const faceCard = registryRecords.locator(".space-y-3 > div").filter({ has: page.getByText(faceName, { exact: true }) });
    const edit = faceCard.getByRole("button", { name: "编辑", exact: true });
    const editorHeading = registryRecords.getByRole("heading", { name: "编辑能力记录", exact: true });
    const registryName = registryRecords.getByRole("textbox", { name: "能力名称", exact: true });
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 600 });
      await edit.scrollIntoViewIfNeeded();
      await edit.press("Enter");
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "编辑能力记录");
      assert.ok(await editorHeading.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= innerHeight;
      }));
      assert.equal(await registryName.inputValue(), faceName);
      await registryRecords.getByRole("button", { name: "取消", exact: true }).click();
      await page.waitForFunction(() => document.activeElement?.textContent === "编辑");
      assert.equal(await editorHeading.count(), 0);
      assert.equal(await edit.evaluate((element) => element === document.activeElement), true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await edit.click();
    await registryName.fill("普通能力的未保存草稿");
    await edit.click();
    assert.equal(await registryName.inputValue(), "普通能力的未保存草稿");
    await skills.click();
    assert.equal(await skills.getAttribute("aria-pressed"), "true");
    for (const name of ["独立 Skill 验证", "Skill 包验证", "文案初稿改写 · 情绪提取"]) {
      await skillRecords.getByText(name, { exact: true }).waitFor();
    }
    assert.equal(await skillRecords.getByText(faceName, { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByText("普通命令行工具验证", { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByRole("textbox", { name: "能力名称", exact: true }).count(), 0);
    const search = skillRecords.getByRole("textbox", { name: "按关键词搜索能力" });
    await search.fill("verify-cap-face");
    await skillRecords.getByText("没有匹配的已登记 Skill。", { exact: true }).waitFor();
    await registry.click();
    assert.equal(await registryName.inputValue(), "普通能力的未保存草稿");
    assert.equal(await registryRecords.getByRole("textbox", { name: "按关键词搜索能力" }).inputValue(), "");
    await registryRecords.getByText(faceName, { exact: true }).waitFor();
    await registryName.fill(faceName);
    await registryRecords.getByRole("textbox", { name: "能力版本", exact: true }).fill("v2");
    await registryRecords.getByRole("button", { name: "保存能力记录", exact: true }).click();
    await faceCard.getByText("verify-cap-face · v2", { exact: true }).waitFor();
    assert.equal((await call("listCapabilities", { query: "verify-cap-face" })).capabilities[0].version, "v2");
    await skills.click();
    assert.equal(await search.inputValue(), "verify-cap-face");
    await search.clear();
    await skillRecords.getByRole("button", { name: /登记新能力/ }).click();
    const type = skillRecords.getByRole("combobox", { name: "能力类型" });
    assert.equal(await type.inputValue(), "skill");
    assert.deepEqual(await type.locator("option").evaluateAll(options => options.map(option => option.value)), ["skill", "skill-pack"]);
    assert.equal(await skillRecords.getByRole("checkbox", { name: "技能", exact: true }).isChecked(), true);
    await type.selectOption("skill-pack");
    await skillRecords.getByRole("textbox", { name: "能力名称", exact: true }).fill("从 Skill 标签新增");
    await skillRecords.getByRole("textbox", { name: "能力 slug", exact: true }).fill("verify-skill-created");
    await skillRecords.getByRole("button", { name: "保存能力记录", exact: true }).click();
    await skillRecords.getByText("从 Skill 标签新增", { exact: true }).waitFor();
    assert.equal((await call("listCapabilities", { query: "verify-skill-created" })).capabilities[0].kind, "skill-pack");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  });

  await step("文案预览追加 Skill 并带入选段请求", async () => {
    const original = "铁门挡住了去路。";
    const { id } = await call("createProject", { name: "文案追加 Skill 验证", goal: "测试选段", script: original });
    await page.goto(`${base}/?module=projects&project=${id}`, { waitUntil: "domcontentloaded" });
    const picker = page.locator(".skill-picker");
    const choose = picker.getByRole("combobox", { name: "已登记 Skill" });
    const editor = page.getByRole("region", { name: "文案编辑", exact: true });
    const diagnose = editor.getByRole("button", { name: "诊断选段", exact: true });
    await editor.locator("[data-text-start]").filter({ hasText: original }).evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await picker.locator("summary").click();
    await choose.locator('option[value="verify-cap-skill"]').waitFor({ state: "attached" });
    assert.equal(await choose.locator('option[value="verify-cap-face"]').count(), 0);
    for (const slug of ["verify-cap-skill", "verify-cap-pack"]) {
      await choose.selectOption(slug);
      await picker.getByRole("button", { name: "追加", exact: true }).click();
      assert.equal(await choose.locator(`option[value="${slug}"]`).count(), 0);
    }
    await choose.selectOption("rewrite-video-draft");
    await picker.getByRole("button", { name: "追加", exact: true }).click();
    const calls = [];
    const stub = route => {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, data: { source: "model", findings: [],
        rewrite: calls.at(-1).mode === "rewrite" ? "一道铁门横在去路上。" : null, changes: [],
        skill_references: [{ slug: "verify-cap-pack", name: "Skill 包验证", source: "registry" }],
      } } });
    };
    await page.route("**/api/text-assist", stub);
    try {
      await diagnose.click();
      const result = editor.getByRole("region", { name: "选段处理结果", exact: true });
      await result.getByText(/Skill 包验证（登记说明）/).waitFor();
      assert.equal(calls[0].selected, original);
      assert.deepEqual(calls[0].skill_slugs, ["verify-cap-skill", "verify-cap-pack", "rewrite-video-draft"]);
      assert.equal(calls[0].mode, "diagnose");
      await picker.getByRole("button", { name: "移除 文案初稿改写 · 情绪提取", exact: true }).click();
      await picker.getByRole("button", { name: "移除 独立 Skill 验证", exact: true }).click();
      await editor.getByRole("button", { name: "生成改写草稿", exact: true }).click();
      const apply = result.getByRole("button", { name: "应用到草稿", exact: true });
      await apply.waitFor();
      assert.deepEqual(calls[1].skill_slugs, ["verify-cap-pack"]);
      await picker.getByRole("button", { name: "移除 Skill 包验证", exact: true }).click();
      assert.equal(await apply.isDisabled(), true);
      await choose.selectOption("verify-cap-pack");
      await picker.getByRole("button", { name: "追加", exact: true }).click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await picker.locator("summary").click();
      await picker.getByRole("button", { name: "移除 Skill 包验证", exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally {
      await page.unroute("**/api/text-assist", stub);
    }
  });

  await step("改稿选段关联 Skill 和设计资源并随版本保存", async () => {
    const { id } = await call("createProject", { name: "改稿选段关联验证", goal: "按选段定位资料", script: "风吹过海面。" });
    await page.goto(`${base}/?module=projects&project=${id}`, { waitUntil: "domcontentloaded" });
    const editor = page.getByRole("region", { name: "文案编辑", exact: true });
    await editor.getByText("改稿", { exact: true }).click();
    const area = editor.getByRole("textbox", { name: "文案正文", exact: true });
    const associate = editor.getByRole("button", { name: "关联所选文字", exact: true });
    assert.equal(await associate.isDisabled(), true);
    const draft = "风吹过海面。接下来开始地图转场";
    await area.fill(draft);
    await area.press("End");
    for (let i = 0; i < "地图转场".length; i++) await area.press("Shift+ArrowLeft");
    await associate.click();
    const form = editor.getByRole("form", { name: "关联选段", exact: true });
    await form.locator("blockquote").getByText("地图转场", { exact: true }).waitFor();
    await form.getByText("关联 Skill", { exact: true }).click();
    await form.getByRole("combobox", { name: "已登记 Skill" }).selectOption("verify-cap-skill");
    await form.getByRole("button", { name: "追加", exact: true }).click();
    await form.getByText("关联设计资源", { exact: true }).click();
    const search = form.getByRole("searchbox", { name: "搜索设计资源" });
    await search.fill("public-sign-figure");
    await search.press("Enter");
    await form.getByRole("checkbox", { name: /公共标志小人/ }).check();
    assert.equal((await call("getProject", { id })).versions.length, 1);
    await form.getByRole("button", { name: "保存新版本并关联", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    const notes = editor.locator(".text-editor-note");
    await notes.getByRole("link", { name: "公共标志小人", exact: true }).waitFor();
    await notes.getByText(/关联 Skill · 独立 Skill 验证/).waitFor();
    const { versions } = await call("getProject", { id });
    const { notes: linked } = await call("getProjectTextReview", { project_id: id });
    assert.equal(versions.length, 2);
    assert.equal(versions[0].script, draft);
    assert.equal(linked[0].original.quote, "地图转场");
    assert.deepEqual(linked[0].references.design_resources.map(item => item.id), ["public-sign-figure"]);
    await page.reload();
    await notes.getByRole("button", { name: "定位原文", exact: true }).click();
    assert.equal(await area.evaluate(element => element.value.slice(element.selectionStart, element.selectionEnd)), "地图转场");
    await notes.getByRole("button", { name: "编辑关联", exact: true }).click();
    const editAssociation = notes.getByRole("form", { name: "编辑选段关联", exact: true });
    await editAssociation.getByText("关联设计资源 · 1", { exact: true }).click();
    await editAssociation.getByRole("button", { name: "移除 公共标志小人", exact: true }).click();
    await editAssociation.getByRole("button", { name: "保存关联", exact: true }).click();
    await notes.getByRole("link", { name: "公共标志小人", exact: true }).waitFor({ state: "hidden" });
    const after = (await call("getProjectTextReview", { project_id: id })).notes[0];
    assert.deepEqual(after.references.design_resources, []);
    assert.deepEqual(after.references.skills.map(item => item.slug), ["verify-cap-skill"]);
  });

  await step("视觉规划编辑定位与场景 Skill", async () => {
    const { id } = await call("createProject", { name: "视觉规划 Skill 验证", goal: "保留场景技能引用", script: "" });
    await page.goto(`${base}/?module=plan`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("规划所属项目").selectOption(String(id));
    await page.getByRole("button", { name: /新增场景/ }).click();
    const newHeading = page.getByRole("heading", { name: "新增场景卡" });
    await waitFor(() => newHeading.evaluate(el => document.activeElement === el), "新增场景定位");
    await page.getByRole("textbox", { name: "场景标题", exact: true }).fill("开场测试 Skill");
    await page.getByRole("textbox", { name: "场景表达意图（why）", exact: true }).fill("用固定机位检查形体。");
    const shotParams=page.getByText(/^视听参数/,{exact:false}).and(page.locator("summary"));
    const camera=page.getByRole("textbox",{name:"场景运镜",exact:true});
    assert.equal(await camera.isVisible(),false);
    await shotParams.click();
    await camera.fill("固定机位");
    await shotParams.click();
    assert.equal(await camera.isVisible(),false);
    await shotParams.click();
    assert.equal(await camera.inputValue(),"固定机位");
    await shotParams.click();
    const picker = page.locator(".skill-picker");
    const choose = picker.getByRole("combobox", { name: "已登记 Skill" });
    await picker.locator("summary").click();
    await choose.locator('option[value="verify-cap-skill"]').waitFor({ state: "attached" });
    assert.equal(await choose.locator('option[value="verify-cap-face"]').count(), 0);
    await choose.selectOption("verify-cap-skill");
    await picker.getByRole("button", { name: "追加", exact: true }).click();
    await page.getByRole("button", { name: "保存场景", exact: true }).click();
    await picker.waitFor({ state: "hidden" });
    const pack = async () => JSON.parse((await call("buildTaskPack", { project_id: id })).json);
    const saved = (await pack()).scenes[0].marks;
    assert.deepEqual(saved.map(({ frame, skillId }) => ({ frame, skillId })), [{ frame: 0, skillId: "verify-cap-skill" }]);
    const { id: run } = await call("createRun", { project_id: id });
    const notes = (await call("listAnnotations", { run_id: run })).annotations;
    assert.equal(notes[0].skill_id, "verify-cap-skill");
    assert.equal(notes[0].origin, "preset");
    const edit = page.getByRole("button", { name: "编辑", exact: true }).first();
    const editHeading = page.getByRole("heading", { name: "编辑场景卡", exact: true });
    for (const viewport of [{ width: 1560, height: 1100 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await edit.click();
      await waitFor(() => editHeading.evaluate(el => {
        const { top, bottom } = el.getBoundingClientRect();
        return document.activeElement === el && top >= 0 && bottom <= window.innerHeight;
      }), "编辑场景标题聚焦且进入视口");
      await page.getByRole("button", { name: "取消", exact: true }).click();
      await waitFor(() => edit.evaluate(el => document.activeElement === el), "取消后返回场景编辑按钮");
    }
    await page.setViewportSize({ width: 1560, height: 1100 });
    await edit.click();
    await picker.locator("summary").click();
    await picker.getByRole("button", { name: "移除 独立 Skill 验证", exact: true }).click();
    await page.getByRole("button", { name: "保存场景", exact: true }).click();
    await picker.waitFor({ state: "hidden" });
    assert.equal((await pack()).scenes[0].marks.length, 0);
    const execution = (await call("listRuns", { run_id: run })).runs[0];
    assert.equal(JSON.parse(execution.task_pack_json).scenes[0].marks[0].skillId, "verify-cap-skill");
  });

  await step("读稿正文在桌面和手机都左对齐", async () => {
    const paragraphs = ["　　第一段保留缩进。", "第二段对齐正文边距。"];
    const filled = await call("createProject", { name: "读稿对齐验证", goal: "阅读", script: paragraphs.join("\n\n") });
    const empty = await call("createProject", { name: "读稿空白验证", goal: "阅读", script: "" });
    const reader = page.getByRole("article", { name: "读稿正文", exact: true });
    for (const width of [1500, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${base}/?module=projects&project=${filled.id}`, { waitUntil: "domcontentloaded" });
      await reader.waitFor();
      const offsets = await reader.evaluate(box => {
        const style = getComputedStyle(box);
        const textLeft = box.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        return Array.from(box.querySelectorAll("[data-text-start]"), paragraph => ({
          text: paragraph.textContent, offset: paragraph.getBoundingClientRect().left - textLeft,
        }));
      });
      assert.deepEqual(offsets.map(item => item.text), paragraphs);
      assert.ok(offsets.every(item => Math.abs(item.offset) <= 1), JSON.stringify(offsets));
      await page.goto(`${base}/?module=projects&project=${empty.id}`, { waitUntil: "domcontentloaded" });
      await reader.waitFor();
      assert.ok(await reader.evaluate(box => {
        const rect = box.getBoundingClientRect(), parent = box.parentElement.getBoundingClientRect();
        return Math.abs(rect.left - parent.left) <= 1 && Math.abs(rect.right - parent.right) <= 1;
      }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  });

  await step("文案段落两处颜色独立，逐段采用后即时更新", async () => {
    const old = "青蛙落到第三片荷叶，水面沿着荷叶边缘泛起一圈浅浅的波纹。";
    const rewritten = "青蛙落到第三片荷叶，水面沿着荷叶边缘晕开一圈淡淡的墨色。";
    const kept = "镜头保持原来的高度。";
    const added = "远处飞过一只鸟。";
    const { id } = await call("createProject", { name: "文案段落标记", goal: "", script: [old, kept].join("\n\n") });
    const project_id = id;
    const { version } = await call("getProjectTextReview", { project_id });
    await call("applyDesignSpace", { project_id, expected_revision: 0, operation: { kind: "initialize", from: "script" } });
    await call("saveVersion", { project_id, expected_version_id: version.id, script: [kept, rewritten, added].join("\n\n"), change_reason: "局部改写" });
    await page.goto(`${base}/?module=projects&project=${id}`, { waitUntil: "domcontentloaded" });
    const reader = page.getByRole("article", { name: "读稿正文", exact: true });
    const rewrittenRow = reader.locator('[data-change="rewrite"]').filter({ hasText: rewritten });
    const addedRow = reader.locator('[data-change="new"]').filter({ hasText: added });
    await rewrittenRow.waitFor();
    await addedRow.waitFor();
    assert.equal(await reader.locator(".text-editor-paragraph").filter({ hasText: kept }).getAttribute("data-change"), null);
    const colors = row => row.evaluate(element => [
      getComputedStyle(element, "::before").borderInlineStartColor,
      getComputedStyle(element, "::after").backgroundColor,
    ]);
    const before = await colors(rewrittenRow);
    const originalAddedColor = await colors(addedRow);
    assert.notEqual(before[0], originalAddedColor[0]);
    assert.equal(before[1], originalAddedColor[1]);
    assert.doesNotMatch(await reader.innerText(), /待应用|已应用|\+!|~!/);

    await page.getByRole("button", { name: "设计画布", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "设计画布", exact: true });
    await dialog.getByRole("button", { name: "方案与规则", exact: true }).click();
    await dialog.locator("summary").filter({ hasText: "对照最新项目文案" }).click();
    await dialog.getByRole("button", { name: "采用这一段作为设计正文", exact: true }).click();
    const insertionSummary = dialog.locator("summary").filter({ hasText: "从最新文案采用新段落" });
    await insertionSummary.click();
    const insertion = insertionSummary.locator("..");
    await insertion.getByRole("combobox", { name: /文案 v2 的段落/ }).selectOption(String([kept, rewritten, added].join("\n\n").indexOf(added)));
    await insertion.getByRole("button", { name: "采用这一段为新段落", exact: true }).click();
    await waitFor(async () => (await call("getProjectTextReview", { project_id })).paragraph_marks.map(mark => mark.mark).join(" ") === "~= +=", "两段均已采用");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await waitFor(async () => await rewrittenRow.getAttribute("data-apply") === "applied" && await addedRow.getAttribute("data-apply") === "applied", "颜色刷新");
    const after = await colors(rewrittenRow);
    assert.equal(after[0], before[0]);
    assert.notEqual(after[1], before[1]);
    assert.deepEqual(await colors(addedRow), [originalAddedColor[0], after[1]]);
  });

  if (problems.length) throw new Error(problems.join("\n"));
  console.log(`界面冒烟通过：${checked.join("、")}`);
} catch (error) {
  console.error(`界面冒烟失败（已通过：${checked.join("、") || "无"}）\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  service.kill();
}
