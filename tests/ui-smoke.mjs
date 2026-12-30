// 界面冒烟测试：在隔离的数据目录和端口上启动 Forma，用真实浏览器打开新面板，
// 确认页面能渲染、没有未捕获的脚本错误、控制台错误，以及组件调用动作时没有参数校验错误。
// 用法：node tests/ui-smoke.mjs（需要先 npm run build）。默认使用 Playwright Chromium；
// 可用 DIRECTOR_DEBUG_BROWSER 或 DIRECTOR_TEST_BROWSER 指定浏览器。scripts/dev-step.ps1 会在构建后自动运行。
import { testDir } from "../scripts/lib/test-work.mjs";
import { chromium } from "playwright";
import { designResourceBrief, designResourcePrompt } from "../shared/design-resources.mjs";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";
import { checkInteractionMotion } from "./ui-interaction-motion.mjs";
import {checkSemanticManagement} from "./ui-semantic-management.mjs";
import { checkWorkspaceTransitions } from "./ui-workspace-transitions.mjs";
import { BlobReader, BlobWriter, TextReader, TextWriter, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, copyFileSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const fixture = testDir("ui-smoke");
// 安装测试写入独立目录，避免改动正式资料库。
const libraryDir = resolve(fixture, "library");
cpSync(resolve(root, "library"), libraryDir, { recursive: true });
const port = "18737";
const base = `http://127.0.0.1:${port}`;
let logs = "";
function resolveBun() {
  const localBun = resolve(root, "node_modules/bun/bin/bun.exe");
  if (process.env.DIRECTOR_TEST_BUN) return process.env.DIRECTOR_TEST_BUN;
  if (process.env.DIRECTOR_BUN) return process.env.DIRECTOR_BUN;
  if (existsSync(localBun)) return localBun;
  return "bun";
}
function resolveBrowserLaunch() {
  const executablePath = process.env.DIRECTOR_DEBUG_BROWSER || process.env.DIRECTOR_TEST_BROWSER;
  return {
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    ...(executablePath ? { executablePath } : {}),
  };
}
const service = spawn(resolveBun(), ["runtime/server.ts"], {
  cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, CODEX_HOME: resolve(fixture,"codex-test"), DIRECTOR_LIBRARY_DIR: libraryDir, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data"), FORMA_DATA_DIR: resolve(fixture, "data"), DIRECTOR_DELIVERABLES_DIR: resolve(fixture, "deliverables") },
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
  const token = readFileSync(resolve(fixture, "data", "control-token"), "utf8").trim();
  const response = await fetch(`${base}/actions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, args }) });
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

  browser = await chromium.launch(resolveBrowserLaunch());
  const watchPage = page => {
    page.on("pageerror", error => problems.push(`脚本错误：${error.message}`));
    page.on("console", message => {
      if (message.type() !== "error") return;
      const text = message.text();
      // Browser network failures are asserted by the step that caused them; keep app console.error and page errors.
      if (/Failed to load resource:/.test(text)) return;
      problems.push(`控制台错误：${text}`);
    });
    page.on("response", async response => {
      if (!response.url().endsWith("/actions") || response.ok()) return;
      try {
        const body = await response.json();
        if (String(body.error ?? "").includes("参数校验")) problems.push(`动作参数校验失败：${response.request().postData()?.slice(0, 200)} → ${body.error}`);
      } catch { /* 不是 JSON */ }
    });
  };
  const context = await browser.newContext({ viewport: { width: 1560, height: 1100 } });
  context.on("page", watchPage);
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "今天", exact: true }).waitFor();
  await page.getByRole("navigation", { name: "Forma 模块" }).waitFor();
  if (problems.length) throw new Error(problems.join("\n"));
  checked.push("主工作台干净渲染");
  const openOverviewLedger = async () => {
    const ledger = page.locator(".dashboard-ledger");
    await ledger.waitFor();
    await ledger.evaluate(element => { element.open = true; });
  };
  const step = async (name, run) => { await run(); checked.push(name); };

  await step("调试模式语义管理 · 创建写稿技能、类别与阶段提示", async ()=>{await checkSemanticManagement(page,call);});

  await step("资源包导入范围、整包原样保存及按文件筛选", async () => {
    const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
    await writer.add("layers/手部.webp", new TextReader("hand layer"));
    await writer.add("layers/cloth.webp", new TextReader("cloth layer"));
    await writer.add("demo/menu.json", new TextReader("unrelated demo"));
    const original = Buffer.from(await (await writer.close()).arrayBuffer());
    const payload = { name: "motion.zip", mimeType: "application/zip", buffer: original };
    const saved = [];
    const interceptSave = async route => {
      const request = route.request().postDataJSON();
      if (request.action !== "saveDesignResource") return route.fallback();
      saved.push(request.args.files);
      return route.fulfill({ json: { ok: true, data: { id: request.args.id, entry: request.args.entry, removed_files: [] } } });
    };
    await page.route("**/actions", interceptSave);
    try {
      for (const mode of ["selected", "whole"]) {
        await page.setViewportSize({ width: mode === "selected" ? 390 : 1560, height: 1100 });
        await page.goto(`${base}/?module=capabilities&resource=design`, { waitUntil: "domcontentloaded" });
        await page.getByRole("button", { name: "新增本地资料", exact: true }).click();
        const form = page.getByRole("form", { name: "新增本地设计资料" });
        await form.getByLabel(/^标识/).fill(`archive-${mode}`);
        await form.getByLabel("名称", { exact: true }).fill("手拉幕布");
        await form.getByLabel("简介", { exact: true }).fill("两层动画");
        await form.getByLabel("选择资源包（ZIP）").setInputFiles(payload);
        const whole = form.getByRole("radio", { name: "整包导入" });
        const partial = form.getByRole("radio", { name: "只导入所选内容" });
        const save = form.getByRole("button", { name: "保存", exact: true });
        await save.click();
        assert.ok(await whole.evaluate(input => input.validity.valueMissing), "上传 ZIP 后须明确选择导入范围");
        if (mode === "selected") {
          await partial.check();
          const hand = form.getByRole("checkbox", { name: "layers/手部.webp" });
          await hand.waitFor();
          await save.click();
          await form.getByRole("alert").filter({ hasText: "请先勾选至少一个" }).waitFor();
          assert.equal(saved.length, 0);
          await hand.check();
          await form.getByRole("checkbox", { name: "layers/cloth.webp" }).check();
          await form.getByText("已选 2 个文件", { exact: true }).waitFor();
        } else {
          await whole.check();
          await form.getByRole("button", { name: "移除资源包" }).click();
          await whole.waitFor({ state: "hidden" });
          await form.getByLabel("选择资源包（ZIP）").setInputFiles(payload);
          assert.ok(await whole.evaluate(input => input.validity.valueMissing));
          await whole.check();
        }
        await save.click();
        await form.waitFor({ state: "hidden" });
      }
    } finally {
      await page.unroute("**/actions", interceptSave);
      await page.setViewportSize({ width: 1560, height: 1100 });
    }
    assert.equal(saved.length, 2);
    assert.equal(saved[0].length, 1);
    assert.equal(saved[0][0].name, "motion-selected.zip");
    const selected = Buffer.from(saved[0][0].data_base64, "base64");
    const reader = new ZipReader(new BlobReader(new Blob([selected])), { useWebWorkers: false, checkCrc32: true });
    try {
      const entries = await reader.getEntries();
      assert.deepEqual(entries.filter(item => !item.directory).map(item => item.filename).sort(), ["layers/cloth.webp", "layers/手部.webp"]);
      const hand = entries.find(item => item.filename === "layers/手部.webp");
      assert.equal(await hand.getData(new TextWriter()), "hand layer");
    } finally {
      await reader.close();
    }
    assert.equal(saved[1].length, 1);
    assert.equal(saved[1][0].name, "motion.zip");
    assert.deepEqual(Buffer.from(saved[1][0].data_base64, "base64"), original);
  });

  await step("备份导出和覆盖确认", async () => {
    await page.goto(`${base}/?module=settings&section=data`, { waitUntil: "domcontentloaded" });
    await page.getByText(/成片和外部附件仅保存文件引用/).waitFor();
    await page.getByText(/备份中缺少的项目会被移除/).waitFor();
    await page.getByRole("button", { name: "导出项目数据备份", exact: true }).click();
    const preview = page.locator("pre").filter({ hasText: "creative-harness/export@1" });
    await preview.waitFor();
    const backup = await preview.textContent();
    const { id: temporaryProject } = await call("createProject", { name: "备份之外的测试项目", goal: "", script: "" });
    await page.getByRole("textbox", { name: "粘贴备份 JSON" }).fill(backup, { timeout: 90000 });
    await page.getByRole("button", { name: "从备份覆盖项目数据…", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "覆盖当前所有项目的数据" }).waitFor();
    assert.ok((await call("listProjects")).projects.some(project => project.id === temporaryProject));
    await page.getByRole("button", { name: "确认覆盖项目数据", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "项目数据已按备份重建" }).waitFor();
    const { projects } = await call("listProjects");
    assert.ok(projects.some(project => project.id === projectId));
    assert.ok(!projects.some(project => project.id === temporaryProject));
  });

  await step("默认项目入口、文稿风格与新建项目打开设计画布", async () => {
    const navigation = page.getByRole("navigation", { name: "Forma 模块" });
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "今天", exact: true }).waitFor();
      await page.waitForURL(/module=overview/);
      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await navigation.locator(".app-nav-item").first().waitFor();
      assert.deepEqual(await navigation.locator(".app-nav-label").allTextContents(), ["创作项目","剧情影棚","审片批注","资源资料"]);
      if(width===390)await navigation.locator(".app-menu-toggle").click();
      const hub=page.locator(".overview-nav");
      assert.deepEqual(await hub.locator("button").allTextContents(),["今天","执行单","Agent 队列","指引与资料推送","诊断","设置"]);
      for(const label of ["执行单","Agent 队列","指引与资料推送","诊断","设置","今天"]){
        await hub.getByRole("button",{name:label,exact:true}).click();
        await page.getByRole("heading",{name:label,exact:true}).first().waitFor();
        assert.ok(await hub.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      await page.goto(`${base}/?module=runs`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(/module=runs/);
      await page.goto(`${base}/?stage=engine&view=settings`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "设置", exact: true }).waitFor();
      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await navigation.locator('.app-brand-link').click();
      await page.goto(`${base}/?module=projects`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "项目管理", exact: true }).waitFor();
      const projectTabs = page.getByRole("navigation", { name: "项目子选项" });
      assert.deepEqual(await projectTabs.getByRole("link").allTextContents(), ["项目管理", "文案编写", "视觉规划"]);
      assert.equal(await projectTabs.getByText(/项目工作|共享资料/).count(), 0);
      assert.equal(await projectTabs.getByRole("group").count(), 0);
    }
    await page.setViewportSize({ width: 1560, height: 1100 });

    const newProject = page.getByRole("button", { name: /新建项目/ });
    const createProject = page.getByRole("button", { name: "创建项目", exact: true });
    await newProject.click();
    const quickGoal="盒子落地，扬起一阵灰尘";
    assert.equal(await page.getByLabel("新项目原文案").isVisible(),false);
    await page.getByLabel("新项目创作目标").fill(quickGoal);
    await createProject.click();
    await page.waitForURL(/project=\d+/);
    const quick=await call("getProject",{id:Number(new URL(page.url()).searchParams.get("project"))});
    assert.equal(quick.project.name,quickGoal);
    assert.equal(quick.versions[0].script,"");
    await page.getByRole("link", {name:"项目管理",exact:true}).click();
    await newProject.click();
    await page.getByRole("textbox", { name: "新项目名称" }).fill("文稿风格验证");
    const original = "为什么会下雨？\n原文先按自己的构思写。";
    const script = page.getByRole("textbox", { name: "新项目原文案" });
    const options=page.getByText("构思、文稿和风格（可选）",{exact:true});
    await options.click();
    await script.fill(original);
    const creativeIntent = "让雨声先于第一滴可见的雨出现。";
    assert.equal(await page.getByLabel("AI 写初稿前先自由构思").isChecked(),true);
    await page.getByLabel("新项目创作意图").fill(creativeIntent);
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
    assert.equal(pack.creative_intent.intent,creativeIntent);
    const imagination=page.getByRole("region",{name:"项目想象池"});
    await page.getByRole("combobox", {name:"制作路线"}).waitFor();
    await page.getByRole("button",{name:"想象池",exact:true}).click();
    await imagination.getByLabel("项目创作意图").waitFor();
    assert.equal(await imagination.getByLabel("项目创作意图").inputValue(),creativeIntent);
    await imagination.getByRole("button",{name:"重新构思"}).click();
    await imagination.getByRole("button",{name:"取回上次构思"}).click();
    assert.equal(await imagination.getByLabel("项目创作意图").inputValue(),creativeIntent);
    await imagination.getByRole("button",{name:"采用构思"}).click();
    await imagination.getByText(/已采用，后续新单/).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(pack.project.script_style.label, "问题驱动科普");
    assert.ok(pack.project.script_style.description);

    await page.getByRole("link", {name:"项目管理",exact:true}).click();
    await newProject.click();
    await options.click();
    assert.equal(await noStyle.isChecked(), true);
    const createAndDraw = page.getByRole("button", { name: "创建并打开设计画布", exact: true });
    assert.equal(await createAndDraw.isDisabled(),true);
    assert.equal(new URL(page.url()).searchParams.has("project"), false);
    await page.getByRole("textbox", { name: "新项目名称" }).fill("无预设文稿验证");
    await createAndDraw.press("Enter");
    await page.waitForURL(/project=\d+/);
    const plainId = Number(new URL(page.url()).searchParams.get("project"));
    const plain = await call("getProject", { id: plainId });
    assert.equal(plain.project.script_style, undefined);
    assert.equal(plain.versions[0].version_no, 1);
    const designDialog = page.getByRole("region", { name: "设计画布", exact: true });
    const canvas = designDialog.getByRole("region", { name: "关键帧草图", exact: true });
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
    const addTools = canvas.getByRole("group", { name: "添加元素" });
    await addTools.getByRole("button",{name:"矩形",exact:true}).waitFor();
    const basics = await addTools.getByRole("button").all();
    assert.equal(basics.length,6);
    for(const item of basics) {
      assert.equal((await item.textContent()).trim(),await item.getAttribute("aria-label"));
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
      const pane=button.closest(".sketch-workspace").getBoundingClientRect();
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
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
    await canvas.getByRole("group", { name: "添加元素" }).getByRole("button", { name: "矩形", exact: true }).click();
    const properties = canvas.getByRole("complementary", { name: "元素与标注" });
    await properties.waitFor();
    await canvas.getByRole("button", { name: "专注画布" }).click();
    assert.equal(await properties.isVisible(), false);
    await canvas.getByRole("button", { name: "显示面板" }).click();
    await properties.waitFor();
    await canvas.getByRole("button", { name: "保存草图", exact: true }).click();
    await canvas.getByText("草图已保存", { exact: true }).waitFor();
    const { state } = await call("getDesignSpace", { project_id: plainId });
    assert.deepEqual(state.sketches[0].sketch.anchor, { kind: "frame", frame: 0 });
    assert.equal(state.sketches[0].sketch.keyframes[0].shapes[0].kind, "rect");
    assert.equal(await canvas.getByRole("button",{name:"提交草图预演任务"}).count(),0);
    await canvas.getByRole("button", { name: "预览动画", exact: true }).click();
    await canvas.locator("svg.sketch-picture[role=img]:has(+ .sketch-playback)").waitFor();
    const progress = canvas.getByRole("slider", { name: "草图播放进度" });
    await progress.focus();
    await progress.press("End");
    assert.equal(await progress.inputValue(), String(state.sketches[0].sketch.frames - 1));
    assert.equal(await properties.isVisible(),false);
    await canvas.getByRole("button", { name: "结束预览", exact: true }).click();
    await canvas.getByRole("group", { name: "关键帧画布" }).waitFor();
    await page.getByRole("button", { name: "返回工作台", exact:true }).click();
    await designDialog.waitFor({ state: "hidden" });
    const heading = page.locator(".project-desk-heading");
    const info = heading.getByRole("button", { name: "项目信息", exact: true });
    await info.waitFor();
    assert.doesNotMatch(await heading.textContent(), /去视觉规划|设计画布|查看 AI 执行进度|下一步建议/);
    const popup = page.getByRole("dialog", { name: "项目信息", exact: true });
    await info.click();
    const goal = popup.getByLabel("创作目标", { exact: true });
    await goal.fill("测试临时目标");
    await page.keyboard.press("Escape");
    await popup.waitFor({ state: "hidden" });
    assert.ok(await info.evaluate(el => document.activeElement === el));
    await info.click();
    assert.equal(await goal.inputValue(), "测试临时目标");
    await popup.getByRole("button", { name: "保存项目信息" }).click();
    await popup.getByText("项目信息已保存").waitFor();
    assert.equal((await call("getProject", { id: plainId })).project.goal, "测试临时目标");
    await popup.getByRole("button", { name: "关闭项目信息" }).click();
    assert.equal(await heading.getByText(/^(色板|协作甘特图)$/).count(),0);
    await page.locator('[data-tab="plan"]').first().click();
    await page.getByRole("button", { name: "色板", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "选取色板" });
    await picker.waitFor();
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });

    await page.goto(`${base}/?module=runs`, { waitUntil: "domcontentloaded" });
    await page.getByText("当前项目还没有制作任务。", { exact: false }).waitFor();
    assert.equal(await page.getByRole("combobox", { name: "当前项目", exact: true }).inputValue(), String(plainId));
    assert.equal(await page.getByRole("combobox", { name: "当前审片执行单" }).isDisabled(), true);
    await page.locator(".workbench-topbar").getByRole("button", { name: "设计画布", exact: true }).click();
    await canvas.getByRole("button", { name: "图层", exact:true }).click();
    await canvas.locator(".sketch-layer-list").getByRole("button", { name: "矩形" }).waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("项目切换、刷新、浏览器历史和共享资料沿用当前项目", async () => {
    const { projects } = await call("listProjects");
    const other = projects.find(project => project.id !== projectId);
    assert.ok(other);
    await page.goto(`${base}/?module=projects&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.locator(".project-desk-heading").waitFor();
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
    await page.locator('[data-nav="capabilities"]').click();
    const resources = page.getByRole("navigation", { name: "资源子选项" });
    await resources.waitFor();
    assert.deepEqual(await resources.getByRole("link").allTextContents(), ["能力与资料", "设计系统", "经验沉淀"]);
    assert.equal(await nav.count(), 0);
    await page.locator('[data-nav="projects"]').click();
    await planner.click();
    assert.equal(await projectPicker.inputValue(), String(other.id));
    await nav.getByRole("link", { name: "文案编写", exact: true }).click();
    await page.getByRole("button", { name: "项目信息", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称", exact: true }).waitFor();
    await waitFor(async () => await page.getByRole("textbox", { name: "项目名称", exact: true }).inputValue() === other.name, "返回正确的项目详情");
  });

  await step("执行单按当前项目显示，项目切换、刷新和直达链接保持正确归属", async () => {
    const { id: otherId } = await call("createProject", { name: "执行单项目隔离", goal: "", script: "" });
    const { id: first } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id: otherId, title: "另一个项目第一单" });
    const { id: second } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id: otherId, title: "另一个项目第二单" });
    const workbench = page.getByRole("button", { name: /^审片/ });
    const picker = page.getByRole("combobox", { name: "当前项目", exact: true });
    const runs = page.getByRole("combobox", { name: "当前审片执行单" });
    const ids = async (select) => select.locator("option").evaluateAll(options => options.map(option => option.value));
    const expected = (await call("listRuns", { project_id: projectId })).runs.map(run => String(run.id));
    await page.goto(`${base}/?module=projects&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await workbench.click();
    await page.locator(`#run-card-${runId}`).waitFor();
    assert.equal(await picker.inputValue(), String(projectId));
    assert.deepEqual(await ids(runs), expected);
    await picker.selectOption(String(otherId));
    await page.locator(`#run-card-${second}`).waitFor();
    assert.deepEqual(await ids(runs), [String(second), String(first)]);
    await page.reload();
    await page.locator(`#run-card-${second}`).waitFor();
    assert.equal(await picker.inputValue(), String(otherId));
    await page.goBack();
    await page.locator(`#run-card-${runId}`).waitFor();
    assert.deepEqual(await ids(runs), expected);
    await page.goto(`${base}/?module=runs&run=${first}`, { waitUntil: "domcontentloaded" });
    await page.locator(`#run-card-${first}`).waitFor();
    assert.equal(await picker.inputValue(), String(otherId));
    assert.deepEqual(await ids(runs), [String(second), String(first)]);
    await page.getByRole("link", { name: "Forma · 项目总览", exact: true }).click();
    await openOverviewLedger();
    const progress = page.getByRole("combobox", { name: "当前AI进度执行单" });
    await progress.waitFor();
    assert.deepEqual(await ids(progress), [String(second), String(first)]);
    await call("deleteProject", { id: otherId });
  });

  await step("任务拆解依据及交接只在试制与复测模式显示", async () => {
    const { id: project_id } = await call("createProject", { name: "拆解可视化验证", goal: "", script: "" });
    const { id: run_id } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id });
    await call("planRunSteps", { run_id, steps: [
      { key: "action", title: "落脚与停顿短样" },
      { key: "sound", title: "鞋底落地音效", motion_step_key: "action" },
    ] });
    await call("recordRunDecision", { run_id, key: "action", decision: {
      source: "ai", choice: "先合验重心和停顿", reason: "分开做容易丢掉犹豫感", next: "短样确认后把触地帧交给音效",
    } });
    const switchMode = mode => call("switchRunMode", { run_id, mode, checkpoint_id: null, reason: "界面回归验证" });
    if ((await call("getRunMode", { run_id })).record.mode !== "production") await switchMode("production");
    await page.goto(`${base}/?module=overview&project=${project_id}&run=${run_id}`);
    await openOverviewLedger();
    const tree = page.getByRole("region", { name: "任务思维导图" });
    const details = tree.locator(".goal-decomposition");
    await tree.getByText("落脚与停顿短样", { exact: true }).waitFor();
    assert.equal(await details.count(), 0);
    await switchMode("debug");
    await details.locator("summary").click();
    await details.getByText("理由：分开做容易丢掉犹豫感").waitFor();
    await details.getByText("交接内容：触地帧 · 等动作触地帧").waitFor();
    await details.getByRole("button", { name: "鞋底落地音效", exact: true }).click();
    await page.getByRole("region", { name: "选中节点的详情" }).getByRole("heading", { name: "鞋底落地音效" }).waitFor();
    await switchMode("production");
    await details.waitFor({ state: "detached" });
    assert.equal(await tree.locator(".goal-decision-marker").count(), 0);
    await tree.getByText("鞋底落地音效", { exact: true }).waitFor();
  });

  await step("执行单 × 可取消或确认，仅删除选中执行单并保留项目和交付文件", async () => {
    const { id: targetProject } = await call("createProject", { name: "删除执行单验收", goal: "", script: "" });
    const { id: keepUntilLast } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id: targetProject, title: "保留到最后的执行单" });
    const { id: target } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id: targetProject, title: "要删除的执行单" });
    const videoRef = "deliverables/delete-run-proof.webm";
    copyFileSync(resolve(root, "tests/fixtures/review-sample.webm"), resolve(fixture, videoRef));
    await call("claimRun", { id: target, claimed_by: "验收" });
    await call("startRun", { id: target });
    await call("addRunBatch", { run_id: target, outputs: [{ label: "保留的交付", ref: videoRef }], full_timeline: true });
    await call("createAnnotation", { project_id: targetProject, run_id: target, kind: "change", text: "随执行单删除的批注" });

    await page.setViewportSize({ width: 390, height: 760 });
    await page.goto(`${base}/?module=runs&project=${targetProject}&run=${target}`, { waitUntil: "domcontentloaded" });
    const trigger = page.getByRole("button", { name: `删除执行单 #${target}`, exact: true });
    const dialog = page.getByRole("dialog", { name: "删除执行单", exact: true });
    const cancel = dialog.getByRole("button", { name: "取消", exact: true });
    const confirm = dialog.getByRole("button", { name: "确认删除执行单", exact: true });
    await trigger.press("Enter");
    await dialog.getByText(`#${target} · 要删除的执行单`, { exact: true }).waitFor();
    assert.equal(await cancel.evaluate(button => button === document.activeElement), true);
    await cancel.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate(button => button === document.activeElement), true);
    await trigger.click();
    await cancel.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await call("listRuns", { run_id: target })).runs.length, 1);

    await page.getByRole("button", { name: "执行控制", exact: true }).click();
    const controls = page.getByRole("dialog", { name: "执行控制", exact: true });
    await controls.getByRole("button", { name: "交付与管理", exact: true }).click();
    await controls.getByRole("button", { name: "删除执行单", exact: true }).click();
    await dialog.getByText(`#${target} · 要删除的执行单`, { exact: true }).waitFor();
    await cancel.click();
    await controls.getByRole("button", { name: "返回审片 ×", exact: true }).click();

    await trigger.click();
    await confirm.click();
    await page.waitForURL(url => url.searchParams.get("run") === String(keepUntilLast));
    await page.locator(`#run-card-${keepUntilLast}`).waitFor();
    assert.deepEqual((await call("listRuns", { project_id: targetProject })).runs.map(run => run.id), [keepUntilLast]);
    assert.equal((await call("listAnnotations", { project_id: targetProject })).annotations.length, 0);
    assert.equal((await fetch(`${base}/${videoRef}`)).ok, true);

    await page.setViewportSize({ width: 1560, height: 1100 });
    await page.getByRole("button", { name: `删除执行单 #${keepUntilLast}`, exact: true }).click();
    await confirm.click();
    await page.getByText("当前项目还没有制作任务。", { exact: false }).waitFor();
    await page.waitForURL(url => !url.searchParams.has("run") && url.searchParams.get("project") === String(targetProject));
    assert.equal((await call("listRuns", { run_id: runId })).runs.length, 1);
    assert.ok((await call("listProjects")).projects.some(project => project.id === targetProject));
    await call("deleteProject", { id: targetProject });
  });

  await step("Forma 图标打开进度，工作台直达预览", async () => {
    const navigation = page.getByRole("navigation", { name: "Forma 模块" });
    const progress = navigation.getByRole("link", { name: "Forma · 项目总览", exact: true });
    const workbench = navigation.getByRole("button", { name: /^审片/ });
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
      await page.getByRole("heading", { name: "今天", exact: true }).waitFor();
      assert.equal(await progress.getAttribute("aria-current"), "page");
      assert.equal(await navigation.locator('.app-nav-item[aria-current="page"]').count(),0);

      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await workbench.click();
      await page.waitForURL(runUrl("runs"));
      await page.locator(`#run-card-${runId}`).waitFor();
      assert.equal(await navigation.locator('.app-nav-item[aria-current="page"] .app-nav-label').textContent(), "审片批注");
      assert.equal(await progress.getAttribute("aria-current"), null);
      assert.equal(await page.getByRole("navigation", { name: "工作台视图" }).count(), 0);
    }
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("总览直达设计系统和指南，横排索引卡可以放大和恢复", async () => {
    await page.goto(`${base}/?module=overview`, { waitUntil: "domcontentloaded" });
    await openOverviewLedger();
    const tools = page.locator(".compact-shortcuts");
    await tools.getByRole("link", { name: "设计系统", exact: true }).press("Enter");
    await page.waitForURL("**/?module=systems");
    await page.getByRole("heading", { name: "设计系统", exact: true }).waitFor();
    await page.goBack();
    await page.getByRole("heading", { name: "今天", exact: true }).waitFor();
    await openOverviewLedger();
    await tools.getByRole("link", { name: "场景参考指南", exact: true }).click();
    await page.waitForURL(url => url.searchParams.get("module") === "plan" && url.hash === "#plan-guides");
    const guides = page.locator("#plan-guides");
    const search = guides.getByRole("textbox", { name: "搜索场景参考指南" });
    await search.waitFor();
    await waitFor(() => guides.locator(":scope > summary").evaluate(node => node === document.activeElement), "指南面板获得焦点");
    const directory = guides.getByRole("list", { name: "指南目录" });
    await directory.waitFor();
    assert.ok(await directory.getByRole("listitem").count() >= 5);
    assert.ok(await directory.locator("[data-guide-index]").evaluateAll(cards =>
      cards.every(card => /^(scene|characters)\//.test(card.getAttribute("data-guide-index")))));
    const [first, second] = await Promise.all([guides.getByRole("listitem").nth(0).boundingBox(), guides.getByRole("listitem").nth(1).boundingBox()]);
    assert.ok(first.y === second.y && first.x + first.width < second.x);
    await search.fill("no-such-guide-4271");
    await guides.getByRole("status").filter({ hasText: "没有符合关键词的指南" }).waitFor();
    await search.fill("css/css");
    await guides.getByRole("status").filter({ hasText: "没有符合关键词的指南" }).waitFor();
    await search.fill("动作节奏");
    const row = guides.locator('[data-guide-index="scene/action-timing"]');
    const index = row.locator("summary");
    await row.getByText(/小手先抓住幕布/).waitFor();
    assert.equal(await row.locator("code").count(), 0);
    const compact = await row.boundingBox();
    await index.press("Enter");
    const guide = row.getByRole("link", { name: /查看指南原文/ });
    await guide.waitFor();
    assert.equal((await context.request.get(`${base}${await guide.getAttribute("href")}`)).status(), 200);
    const large = await row.boundingBox();
    assert.ok(large.width > compact.width && large.height > compact.height);
    assert.match(await row.locator(".guide-index-prose").innerText(), /布面轻轻回弹/);
    await index.click();
    await guide.waitFor({ state: "hidden" });
    assert.equal((await row.boundingBox()).width, compact.width);
    await search.fill("公共标志小人");
    const image = guides.locator('[data-guide-index="characters/public-sign-figure"] img');
    await image.waitFor();
    await waitFor(() => image.evaluate(node => node.naturalWidth > 0), "指南引用本地示例图");
    await search.fill("动作节奏");
    const favorite = row.getByRole("button", { name: /^收藏 / });
    const wasFavorite = (await favorite.getAttribute("aria-pressed")) === "true";
    await favorite.click();
    await row.getByRole("button", { name: /^收藏 /, pressed: !wasFavorite }).waitFor();
    await page.reload();
    await search.waitFor();
    await search.fill("动作节奏");
    await row.getByRole("button", { name: /^收藏 /, pressed: !wasFavorite }).click();
    await row.getByRole("button", { name: /^收藏 /, pressed: wasFavorite }).waitFor();
    await guides.locator(":scope > summary").click();
    assert.equal(await search.isVisible(), false);
  });

  await step("项目规格显示保存值，指南从场景编辑器按需挂载", async () => {
    const { id } = await call("createProject", { name: "画幅与指南验证", goal: "", script: "" });
    const readScenes = () => call("listScenes", { project_id: id });
    try {
      await call("setProjectFormats", { project_id: id, formats: ["wide", "square", "panel-alt"] });
      await call("upsertScene", { ...blank, project_id: id, slug: "guide", title: "网页动画", intent: "css animation", dur_frames: 60 });
      await page.goto(`${base}/?module=plan&project=${id}`, { waitUntil: "domcontentloaded" });
      const specs = page.locator("details#plan-specs");
      const summary = specs.locator(":scope > summary");
      const fps = specs.getByRole("spinbutton", { name: "场景计时帧率" });
      const saveFps = specs.getByRole("button", { name: "保存帧率", exact: true });
      const wide = specs.getByRole("checkbox", { name: "横屏", exact: true });
      const vertical = specs.getByRole("checkbox", { name: "竖屏", exact: true });
      const custom = specs.locator("summary").filter({ hasText: /^自定义画幅/ });
      await summary.filter({ hasText: "panel-alt" }).waitFor();
      assert.match(await summary.innerText(), /30\s*fps/i);
      assert.match(await summary.innerText(), /横屏.*square.*panel-alt/);
      assert.equal(await fps.isVisible(), false);
      await summary.click();
      assert.ok(await wide.isChecked());
      assert.equal(await vertical.isChecked(), false);
      await fps.fill("24");
      const [confirmation] = await Promise.all([
        page.waitForEvent("dialog").then(async dialog => { await dialog.dismiss(); return dialog.type(); }),
        saveFps.click(),
      ]);
      assert.equal(confirmation, "confirm");
      assert.equal((await readScenes()).fps, 30);
      await page.reload();
      await summary.filter({ hasText: "square" }).click();
      assert.equal(await fps.inputValue(), "30");
      await fps.fill("24");
      await Promise.all([page.waitForEvent("dialog").then(dialog => dialog.accept()), saveFps.click()]);
      await summary.filter({ hasText: /24\s*fps/i }).waitFor();
      await vertical.check();
      await custom.click();
      const customName = index => specs.getByRole("textbox", { name: `自定义画幅 ${index}`, exact: true });
      assert.equal(await customName(1).inputValue(), "square");
      assert.equal(await customName(2).inputValue(), "panel-alt");
      await customName(2).fill("panel-edited");
      await specs.getByRole("button", { name: "添加自定义画幅" }).click();
      await customName(3).fill("poster");
      await specs.getByRole("button", { name: "保存画幅", exact: true }).click();
      await summary.filter({ hasText: "poster" }).waitFor();
      await page.reload();
      await summary.filter({ hasText: "poster" }).waitFor();
      assert.equal(await fps.isVisible(), false);
      for (const item of [/24\s*fps/i, /横屏/, /竖屏/, /square/, /panel-edited/]) assert.match(await summary.innerText(), item);
      const saved = await readScenes();
      assert.deepEqual([...saved.formats].sort(), ["panel-edited", "poster", "square", "vertical", "wide"]);
      assert.equal(saved.fps, 24);
      assert.equal(saved.scenes[0].dur_frames, 60);
      assert.equal(saved.scenes[0].dur_seconds, 2.5);
      await summary.click();
      await specs.getByRole("button", { name: "选取色板", exact: true }).click();
      const palettes = page.getByRole("dialog", { name: "选取色板" });
      const presets = palettes.getByRole("group", { name: "预置色板", exact: true });
      assert.equal(await presets.getByRole("radio").count(), 4);
      await presets.getByRole("radio", { name: "深海青光" }).check();
      assert.equal((await call("listColorSchemes", { project_id: id })).schemes.length, 0);
      await palettes.getByRole("button", { name: "使用色板", exact: true }).click();
      await palettes.waitFor({ state: "hidden" });
      await specs.getByText("已指定 · 深海青光", { exact: true }).waitFor();

      const card = page.locator(".plan-scene-card").filter({ hasText: "网页动画" });
      await card.locator(":scope > summary").click();
      await card.getByRole("button", { name: "编辑场景", exact: true }).click();
      const addGuide = page.locator("summary").filter({ hasText: /^添加指南$/ });
      const guideSearch = page.getByRole("textbox", { name: "搜索要添加到场景的指南" });
      const recommend = page.getByRole("button", { name: "按场景关键词查找" });
      await addGuide.waitFor();
      assert.equal(await guideSearch.isVisible(), false);
      assert.equal(await recommend.isVisible(), false);
      await addGuide.press("Enter");
      const guideScope = page.getByRole("combobox", { name: "指南推荐范围" });
      assert.equal(await guideScope.inputValue(), "project");
      await guideSearch.fill("css/css");
      await page.getByText("没有未挂载的匹配指南。", { exact: true }).waitFor();
      await guideScope.selectOption("web");
      await recommend.click();
      const recommendations = page.getByRole("list", { name: "按场景关键词查找的指南" });
      await recommendations.locator('summary[title*="css" i], summary[title*="animation" i]').first().waitFor();
      await guideSearch.fill("css/css");
      const manual = page.getByRole("list", { name: "搜索或收藏的指南" }).locator('[data-guide-index="css/css"]');
      const guideName = await manual.locator(".guide-index-name").innerText();
      assert.equal(guideName, "现代 CSS 架构");
      assert.equal(await manual.locator("code").count(), 0);
      await manual.getByRole("button", { name: `挂载指南 ${guideName}`, exact: true }).click();
      await addGuide.click();
      await page.getByRole("button", { name: `移除指南 ${guideName}`, exact: true }).waitFor();
      assert.equal(await guideSearch.isVisible(), false);
      await page.getByRole("button", { name: "保存场景", exact: true }).click();
      await waitFor(async () => (await readScenes()).scenes[0].guides.some(guide => guide.id === "css/css"), "挂载的指南随场景保存");
    } finally {
      await call("deleteProject", { id });
    }
  });

  await step("指南拖到场景卡即保存，支持触屏和键盘，制作任务冻结当时的指南", async () => {
    const { id } = await call("createProject", { name: "目录挂载指南验证", goal: "", script: "" });
    const url = `${base}/?module=plan&project=${id}#plan-guides`;
    const directory = page.locator("#plan-guides");
    const search = directory.getByRole("textbox", { name: "搜索场景参考指南" });
    const guideId = "scene/action-timing";
    const row = directory.locator(`[data-guide-index="${guideId}"]`);
    const readScenes = async () => (await call("listScenes", { project_id: id })).scenes;
    const frozen = async runId => JSON.parse((await call("listRuns", { run_id: runId })).runs[0].task_pack_json);
    try {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await directory.getByText(/先创建并保存一个场景/).waitFor();
      assert.equal(await directory.getByRole("button", { name: /^挂载指南 / }).count(), 0);
      const scene = { ...blank, project_id: id, intent: "目录挂载练习", dur_frames: 60 };
      const opening = await call("upsertScene", { ...scene, slug: "opening", title: "片头" });
      const ending = await call("upsertScene", { ...scene, slug: "ending", title: "片尾" });
      const before = await call("createRun", { project_id: id });
      await page.reload();
      await search.fill(guideId);
      const title = await row.locator(".guide-index-name").innerText();
      const attach = row.getByRole("button", { name: `挂载指南 ${title}`, exact: true });
      const card = page.locator(`[data-guide-scene="${ending.id}"]`);
      const cardSummary = card.locator(":scope > summary");
      await cardSummary.click();
      await card.getByText("暂无参考", { exact: true }).waitFor();
      await card.getByRole("button", { name: "编辑场景", exact: true }).click();
      const titleField = page.getByRole("textbox", { name: "场景标题", exact: true });
      await titleField.fill("片尾修订");
      async function dragGuide(destination, expectedCard) {
        await attach.scrollIntoViewIfNeeded();
        const start = await attach.boundingBox();
        const x = start.x + start.width / 2, y = start.y + start.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 12, y, { steps: 3 });
        await destination.scrollIntoViewIfNeeded();
        const rect = await destination.boundingBox();
        await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, { steps: 8 });
        if (expectedCard) assert.equal(await expectedCard.getAttribute("data-guide-drop"), "hover");
        await page.mouse.up();
      }
      await dragGuide(search);
      assert.deepEqual((await readScenes()).map(s => s.guides), [[], []]);
      await dragGuide(cardSummary, card);
      await cardSummary.getByText(/1 篇指南/).waitFor();
      assert.equal(await titleField.inputValue(), "片尾修订");
      const scenes = await readScenes();
      assert.deepEqual(scenes.map(s => [s.title, s.guides.map(g => g.id)]), [["片头", []], ["片尾", [guideId]]]);
      await page.getByRole("list", { name: "已挂载指南" }).last().locator(`[data-guide-index="${guideId}"]`).waitFor();
      await page.getByRole("button", { name: "保存场景", exact: true }).click();
      await waitFor(async () => (await readScenes()).some(s => s.id === ending.id && s.title === "片尾修订"), "另行保存场景编辑");

      await page.reload();
      await search.fill(guideId);
      await cardSummary.getByText(/1 篇指南/).waitFor();
      await attach.press("Enter");
      const firstCard = page.locator(`[data-guide-scene="${opening.id}"]`);
      assert.equal(await firstCard.getAttribute("data-guide-drop"), "ready");
      assert.equal(await card.getAttribute("data-guide-drop"), "attached");
      await firstCard.locator(":scope > summary").press("Escape");
      assert.equal(await firstCard.getAttribute("data-guide-drop"), null);
      const pack = JSON.parse((await call("buildTaskPack", { project_id: id })).json);
      const guide = { id: guideId, title, path: `guides/${guideId}.md` };
      assert.deepEqual(pack.scenes.map(s => [s.id, s.guides]), [["opening", []], ["ending", [guide]]]);
      const after = await call("createRun", { project_id: id });
      assert.deepEqual((await frozen(before.id)).scenes.map(s => s.guides), [[], []]);
      assert.deepEqual((await frozen(after.id)).scenes.map(s => s.guides), [[], [guide]]);
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      try {
        const mobile = await phone.newPage();
        watchPage(mobile);
        await mobile.goto(url);
        await mobile.getByRole("textbox", { name: "搜索场景参考指南" }).fill(guideId);
        const handle = mobile.locator("#plan-guides").getByRole("button", { name: `挂载指南 ${title}`, exact: true });
        const target = mobile.locator(`[data-guide-scene="${opening.id}"]`);
        const summary = target.locator(":scope > summary");
        await handle.scrollIntoViewIfNeeded();
        const start = await handle.boundingBox();
        const x = start.x + start.width / 2, y = start.y + start.height / 2;
        const touch = await phone.newCDPSession(mobile);
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 12 }] });
        const drop = await summary.boundingBox();
        if (drop.y + drop.height / 2 > 768) {
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: 827 }] });
          await mobile.waitForFunction(sceneId => {
            const rect = document.querySelector(`[data-guide-scene="${sceneId}"] > summary`).getBoundingClientRect();
            return rect.y + rect.height / 2 < 755;
          }, opening.id);
        }
        const box = await summary.boundingBox();
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
        await target.and(mobile.locator("[data-guide-drop=hover]")).waitFor();
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await summary.getByText(/1 篇指南/).waitFor();
        if (!(await target.evaluate(card => card.open))) await summary.tap();
        const removeOnPhone = target.getByRole("button", { name: `取消挂载 ${title}`, exact: true });
        await removeOnPhone.waitFor();
        const touchTarget = await removeOnPhone.boundingBox();
        assert.ok(touchTarget.width >= 44 && touchTarget.height >= 44);
      } finally {
        await phone.close();
      }
      const otherGuide = (await call("listGuides", { query: "" })).guides.find(item => item.id === "scene/shot-continuity");
      assert.ok(otherGuide);
      await page.reload();
      await search.fill(otherGuide.id);
      await directory.getByRole("button", { name: `挂载指南 ${otherGuide.title}`, exact: true }).press("Enter");
      await firstCard.locator(":scope > summary").press("Enter");
      await firstCard.locator(":scope > summary").getByText(/2 篇指南/).waitFor();
      assert.deepEqual((await readScenes()).map(item => item.guides.length), [2, 1]);

      await firstCard.locator(":scope > summary").click();
      const attachedCards = firstCard.locator("[data-guide-index]");
      assert.equal(await attachedCards.count(), 2);
      const layout = await attachedCards.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().top));
      assert.equal(layout[0], layout[1]);
      await firstCard.getByRole("button", { name: "编辑场景", exact: true }).click();
      await titleField.fill("片头草稿");
      const remove = firstCard.getByRole("button", { name: `取消挂载 ${title}`, exact: true });
      assert.equal(await remove.innerText(), "×");
      await remove.press("Enter");
      await firstCard.getByRole("status").filter({ hasText: "已取消挂载指南" }).waitFor();
      assert.equal(await remove.count(), 0);
      assert.equal(await titleField.inputValue(), "片头草稿");
      const afterRemoval = await readScenes();
      assert.deepEqual(afterRemoval.map(s => [s.title, s.guides.map(g => g.id)]),
        [["片头", [otherGuide.id]], ["片尾修订", [guideId]]]);
      assert.equal(await page.getByRole("list", { name: "已挂载指南" }).locator(`[data-guide-index="${guideId}"]`).count(), 0);
      await page.getByRole("button", { name: "保存场景", exact: true }).click();
      await waitFor(async () => (await readScenes())[0].title === "片头草稿", "保存场景草稿");
      await page.reload();
      await firstCard.locator(":scope > summary").getByText(/1 篇指南/).waitFor();
      await firstCard.locator(":scope > summary").click();
      assert.equal(await remove.count(), 0);
      await firstCard.getByText(otherGuide.title, { exact: true }).waitFor();
      assert.deepEqual(JSON.parse((await call("buildTaskPack", { project_id: id })).json).scenes.map(s => s.guides.map(g => g.id)),
        [[otherGuide.id], [guideId]]);
    } finally {
      await call("deleteProject", { id });
    }
  });

  await step("工程缓存可引用、转正和批量移除确认", async () => {
    let resources = Array.from({ length: 14 }, (_, i) => ({
      id: "ui-cache-" + i, title: "缓存样例" + i, kind: "design", summary: "动效", source: "工程中保存", keywords: [],
    }));
    const catalogPath = "**/guides/design-assets/catalog.json";
    const interceptCatalog = route => route.fulfill({ json: { resources } });
    const operations = [];
    const interceptManagement = async route => {
      const request = route.request().postDataJSON();
      if (request.action !== "manageDesignResources") return route.fallback();
      const { operation, items } = request.args;
      operations.push(operation);
      const ids = new Set(items.map(item => item.id));
      resources = operation.kind === "delete" ? resources.filter(item => !ids.has(item.id))
        : resources.map(item => ids.has(item.id) ? { ...item, storage: "long_term" } : item);
      return route.fulfill({ json: { ok: true, data: { count: ids.size, removed_files: [] } } });
    };
    await page.route(catalogPath, interceptCatalog);
    await page.route("**/actions", interceptManagement);
    try {
      await page.goto(base + "/?module=capabilities&resource=design&storage=cache");
      const library = page.getByRole("region", { name: "设计资料库" });
      const press = name => library.getByRole("button", { name, exact: true }).click();
      const first = library.locator("details.motion-resource-card").first();
      await first.locator("summary").click();
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
        value: { writeText: async () => { throw new Error("denied"); } } }));
      await first.getByRole("button", { name: "复制 AI 提示词" }).click();
      const prompt = designResourceBrief(resources[0]);
      assert.equal(await first.getByLabel("设计资源 AI 提示词").inputValue(), prompt);
      await library.locator('input[type="search"]').evaluate((el, value) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", value);
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      }, prompt);
      await library.getByText("按引用跨分类查找，找到 1 / 1 条。").waitFor();
      assert.equal(await library.locator("details.motion-resource-card").count(), 1);
      await press("转为长期资料");
      await library.getByText("已将 1 条工程缓存转为长期资料。").waitFor();
      await press("长期资料（1）");
      await library.getByText("缓存样例0", { exact: true }).waitFor();
      await press("工程文件资料（13）");
      await press("批量管理");
      const panel = library.getByRole("group", { name: "批量管理资料" });
      for (const [width, height] of [[836, 686], [390, 844]]) {
        await page.setViewportSize({ width, height });
        const [box, count, firstButton] = await Promise.all([
          panel.boundingBox(), panel.getByRole("status").boundingBox(),
          panel.getByRole("button", { name: "全选本页" }).boundingBox(),
        ]);
        assert.ok(box && count && firstButton && count.y >= box.y + 8 &&
          count.x >= box.x + 8 && count.x + count.width <= box.x + box.width - 8 &&
          firstButton.y >= count.y + count.height + 6, width + "px 批量计数应在面板内，且与操作按钮分行");
        if (width === 836) {
          const [tabs, debug, results] = await Promise.all([
            page.getByRole("group", { name: "能力与资料视图" }).boundingBox(),
            page.getByRole("button", { name: "调试工具 · 贡献诊断" }).boundingBox(),
            library.locator(".motion-resource-results").boundingBox(),
          ]);
          assert.ok(tabs && debug && debug.x >= tabs.x + tabs.width && Math.abs(debug.y - tabs.y) < 8,
            "调试工具应在视图切换按钮右侧");
          const firstCard = library.locator("details.motion-resource-card").first();
          await firstCard.scrollIntoViewIfNeeded();
          assert.ok(results && await firstCard.isVisible(), "批量管理模式应能看到资料卡");
        }
      }
      await page.setViewportSize({ width: 1560, height: 1100 });
      await press("全选本页");
      await press("下一页");
      await library.getByRole("checkbox", { name: "选择 缓存样例13" }).check();
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
        value: { writeText: async text => { window.copiedResources = text; } } }));
      await press("复制所选提示词");
      assert.equal(await page.evaluate(() => window.copiedResources), designResourcePrompt(resources.slice(1)));
      await page.evaluate(() => { delete navigator.clipboard; delete window.copiedResources; });
      await press("批量删除");
      assert.equal(await library.getByRole("group", { name: "确认批量删除" }).getByRole("listitem").count(), 13);
      await press("取消");
      assert.equal(operations.length, 1);
      await press("批量删除");
      await press("只从目录移除，保留文件");
      await library.getByText("已移除 13 条资料，本地文件已保留。").waitFor();
      assert.deepEqual(operations, [{kind:"promote"}, {kind:"delete",delete_files:false}]);
      assert.equal(resources.length, 1);
    } finally {
      await page.unroute(catalogPath, interceptCatalog);
      await page.unroute("**/actions", interceptManagement);
    }
  });

  await step("资源目录紧凑工具栏", async () => {
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(`${base}/?module=capabilities&resource=design`, { waitUntil: "domcontentloaded" });
      const library = page.getByRole("region", { name: "设计资料库" });
      const categories = library.getByRole("group", { name: "资料分类", exact: true });
      const favorite = categories.getByRole("button", { name: "收藏", exact: true });
      const add = library.getByRole("button", { name: "新增本地资料", exact: true });
      await favorite.click();
      await library.getByRole("region", { name: "收藏", exact: true }).waitFor();
      assert.equal(await favorite.getAttribute("aria-pressed"), "true");
      await favorite.click();
      assert.equal(await favorite.getAttribute("aria-pressed"), "false");
      await library.getByRole("button", { name: /^长期资料（/ }).click();
      await add.waitFor();
      await library.locator(".motion-resource-result").first().waitFor();
      assert.equal(await page.locator('[aria-label="能力登记记录"],[aria-label="Skill 记录"]').count(), 0);
      const size = library.getByRole("slider", { name: "网格大小" });
      await size.press("End");
      assert.equal(await size.inputValue(), "28");
      await library.getByRole("button", { name: "列表", exact: true }).click();
      await library.getByRole("button", { name: "网格", exact: true }).click();
      assert.equal(await size.inputValue(), "28");
      assert.ok(await library.locator(".motion-resource-result").evaluateAll(rows =>
        rows.every(row => row.querySelector(".resource-purpose[data-purpose] .resource-purpose-label")?.textContent?.trim())));
      assert.deepEqual((await categories.getByRole("button").allTextContents()).map(text=>text.replace(/（\d+）$/,"")),
        ["长期资料","工程文件资料","逆向 Skill","声音采样库","三维模型库","收藏"]);
      assert.equal(await library.getByRole("button", { name: "资源目录", exact: true }).count(), 0);
      await add.click();
      await library.getByRole("button", { name: "取消", exact: true }).click();
      await add.waitFor();
      const card = library.locator("details.motion-resource-card").filter({
        has: page.locator(".motion-resource-title").filter({ hasText: referenceResource.title }),
      });
      await card.locator("summary").click();
      const actions = card.getByRole("group", { name: "资料操作" });
      await actions.getByRole("link", { name: "阅读制作资料" }).waitFor();
      await actions.getByRole("button", { name: "复制 AI 提示词" }).waitFor();
      await actions.getByRole("button", { name: "编辑", exact: true }).waitFor();
      if (await library.evaluate(element => element.scrollWidth > element.clientWidth + 1)) throw new Error("资源目录横向溢出");
    }
    await page.setViewportSize({ width: 1560, height: 1100 });
  });

  await step("保留场景卡网格，在同行或换行的相邻卡之间拖入转场并修改类型", async () => {
    const { id } = await call("createProject", { name: "场景转场练习", goal: "测试视觉规划入口", script: "一段文稿。" });
    try {
      const scene = { project_id: id, dur_frames: 60, intent: "验证场景转场", style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
      const { id: intro } = await call("upsertScene", { ...scene, title: "片头", slug: "intro" });
      const { id: middle } = await call("upsertScene", { ...scene, title: "正片", slug: "middle" });
      const { id: end } = await call("upsertScene", { ...scene, title: "收尾", slug: "end" });
      await page.goto(`${base}/?module=projects&project=${id}`, { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "文案编辑", exact: true });
      await editor.waitFor();
      assert.equal(await editor.getByText("添加转场", { exact: true }).count(), 0);
      await page.getByRole("link", { name: "视觉规划", exact: true }).click();
      const control = page.getByRole("button", { name: "转场", exact: true });
      const slots = page.locator("[data-scene-transition-slot]");
      const first = slots.first(), second = slots.nth(1);
      const placements = async () => (await call("listSceneTransitions", { project_id: id })).placements;
      const firstPill = first.getByRole("button", { name: /片头 → 正片.*交叉溶解/ });
      const editedPill = first.getByRole("button", { name: /片头 → 正片.*渐隐入黑/ });
      const secondPill = second.getByRole("button", { name: /正片 → 收尾.*交叉溶解/ });
      const settings = page.getByRole("dialog", { name: "转场类型" });
      await control.waitFor();
      await page.waitForFunction(() => document.querySelector("#plan-transitions:enabled"));
      assert.equal(await slots.count(), 2);
      assert.equal(await page.getByRole("button", { name: /^交叉溶解/ }).isVisible(), false);
      assert.deepEqual(await slots.evaluateAll(elements => elements.map(el => [Number(el.dataset.from), Number(el.dataset.to)])), [[intro, middle], [middle, end]]);

      async function cardLayout(view) {
        return view.locator(".scene-card-grid").evaluate(async grid => {
          await document.fonts.ready;
          const cards = [...grid.querySelectorAll(".plan-scene-card")];
          await Promise.allSettled(cards.flatMap(card => card.getAnimations().map(animation => animation.finished)));
          const origin = grid.getBoundingClientRect();
          return cards.map(card => {
            const { x, y, width, height } = card.getBoundingClientRect();
            return { x: x - origin.x, y: y - origin.y, width, height };
          });
        });
      }
      await page.mouse.move(0, 0);
      const desktopCards = await cardLayout(page);
      assert.equal(desktopCards.length, 3);
      assert.ok(desktopCards.every(card => card.height >= 226 && card.y === desktopCards[0].y), "桌面三张竖卡应同行且高度至少 226px");
      assert.ok(desktopCards.every(card => card.height > card.width), "桌面折叠的场景卡应高于其宽度");
      assert.ok(desktopCards.slice(1).every((card, i) => card.x > desktopCards[i].x + desktopCards[i].width), "同一行的场景卡之间应留有间隙");

      async function dragTo(destination, expectHighlight = false) {
        await control.scrollIntoViewIfNeeded();
        const start = await control.boundingBox();
        const x = start.x + start.width / 2, y = start.y + start.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 12, y, { steps: 3 });
        await destination.scrollIntoViewIfNeeded();
        const target = await destination.boundingBox();
        await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
        if (expectHighlight) {
          const cards = page.locator(".plan-scene-card");
          const left = await cards.nth(0).boundingBox(), right = await cards.nth(1).boundingBox();
          const dropX = target.x + target.width / 2;
          assert.ok(dropX > left.x + left.width && dropX < right.x, "同一行的转场落点应在两张竖卡之间");
          assert.equal(await destination.getAttribute("data-target"), "true");
        }
        await page.mouse.up();
      }
      await dragTo(page.locator(".plan-scene-card").first().locator("summary").first());
      assert.equal((await placements()).length, 0);
      await dragTo(first, true);
      await firstPill.waitFor();
      await page.mouse.move(0, 0);
      assert.deepEqual(await cardLayout(page), desktopCards, "桌面放置转场后竖卡的位置及大小应保持一致");
      assert.deepEqual((await placements()).map(item => [item.from_scene_id, item.to_scene_id]), [[intro, middle]]);
      const { id: run } = await call("createRun", { project_id: id });
      await page.goto(`${base}/?module=overview&run=${run}`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "今天", exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "场景转场", exact: true }).count(), 0);
      await page.goto(`${base}/?module=plan&project=${id}#plan-transitions`, { waitUntil: "domcontentloaded" });
      await firstPill.waitFor();
      await page.reload({ waitUntil: "domcontentloaded" });
      await firstPill.press("Enter");
      await settings.getByRole("button", { name: /^交叉溶解/, pressed: true }).waitFor();
      await settings.getByRole("button", { name: /^渐隐入黑/ }).press("Enter");
      await settings.waitFor({ state: "hidden" });
      await editedPill.waitFor();
      await dragTo(first);
      assert.equal((await placements())[0].resource.name, "渐隐入黑");

      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      try {
        const mobile = await phone.newPage();
        watchPage(mobile);
        await mobile.goto(`${base}/?module=plan&project=${id}#plan-transitions`, { waitUntil: "domcontentloaded" });
        const source = mobile.getByRole("button", { name: "转场", exact: true });
        const drop = mobile.locator("[data-scene-transition-slot]").nth(1);
        await mobile.waitForFunction(() => document.querySelector("#plan-transitions:enabled"));
        await source.scrollIntoViewIfNeeded();
        const mobileCards = await cardLayout(mobile);
        const [firstCard, secondCard, thirdCard] = mobileCards;
        assert.equal(mobileCards.length, 3);
        assert.ok(mobileCards.every(card => card.height >= 203), "手机竖卡应至少高 203px");
        assert.ok(mobileCards.every(card => card.height > card.width), "手机折叠的场景卡应高于其宽度");
        assert.equal(secondCard.y, firstCard.y);
        assert.ok(secondCard.x > firstCard.x + firstCard.width);
        assert.equal(thirdCard.x, firstCard.x);
        assert.ok(thirdCard.y > secondCard.y + secondCard.height, "手机第三张场景卡应另起一行");
        const start = await source.boundingBox();
        const touch = await phone.newCDPSession(mobile);
        const x = start.x + start.width / 2, y = start.y + start.height / 2;
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 12 }] });
        const target = await drop.boundingBox();
        if (target.y + target.height > 800) {
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: target.x + target.width / 2, y: 825 }] });
          await mobile.waitForFunction(() => document.querySelectorAll("[data-scene-transition-slot]")[1].getBoundingClientRect().bottom < 800);
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: 420 }] });
        }
        const center = await drop.evaluate(element => {
          const box = element.getBoundingClientRect();
          const y = box.y + box.height / 2;
          return { x: box.x + box.width / 2, y, gridY: y - document.querySelector(".scene-card-grid").getBoundingClientRect().y };
        });
        assert.ok(center.gridY > secondCard.y + secondCard.height && center.gridY < thirdCard.y, "换行处的转场落点应在两行卡片之间");
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: center.x, y: center.y }] });
        await mobile.locator(`[data-scene-transition-slot][data-from="${middle}"][data-target=true]`).waitFor();
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await drop.getByRole("button", { name: /正片 → 收尾.*交叉溶解/ }).waitFor();
        assert.deepEqual(await cardLayout(mobile), mobileCards, "手机跨行放置转场后竖卡的位置及大小应保持一致");
      } finally {
        await phone.close();
      }
      await page.reload({ waitUntil: "domcontentloaded" });
      await editedPill.waitFor();
      await secondPill.waitFor();
      await editedPill.click();
      await settings.getByRole("button", { name: /^渐隐入黑/, pressed: true }).waitFor();
      await settings.getByRole("button", { name: /关闭/ }).click();
      await secondPill.click();
      await settings.getByRole("button", { name: /移除.*转场/ }).click();
      await secondPill.waitFor({ state: "detached" });
      await control.press("Enter");
      await second.getByRole("button", { name: /正片 → 收尾.*放置转场/ }).press("Enter");
      await secondPill.waitFor();
      assert.deepEqual((await placements()).map(item => item.resource.name), ["渐隐入黑", "交叉溶解"]);
    } finally {
      await call("deleteProject", { id });
    }
  });

  await step("全局处理顺序把阻断批注排在执行单之前", async () => {
    const { id } = await call("createProject", { name: "全局优先级验证", goal: "测试待办顺序", script: "一段稿。" });
    const { id: run } = await call("createRun", { scene_skip_reason:"只测试工作台任务管理，不制作画面", project_id: id });
    await call("claimRun", { id: run, claimed_by: "顺序验证" });
    await call("createAnnotation", { project_id: id, run_id: run, kind: "change", text: "结单前确认稿件" });
    try {
      await page.goto(`${base}/?module=overview&run=${run}`, { waitUntil: "domcontentloaded" });
      await openOverviewLedger();
      const order = page.locator(".processing-priority");
      await order.locator("summary").click();
      assert.deepEqual(await order.locator(".processing-stages strong").allTextContents(), ["整稿", "段落", "选段", "场景", "执行单", "批注"]);
      await order.locator(".processing-queue li").first().getByText("批注 · 阻断", { exact: true }).waitFor();
      const plan = await call("getRunExecutionPlan", { run_id: run });
      assert.ok(plan.notes[0].includes("整稿 → 段落 → 选段 → 场景 → 执行单 → 批注"));
    } finally {
      await call("deleteProject", { id });
    }
  });

  await step("设计系统管理", async () => {
    await page.goto(`${base}/?module=systems`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "设计系统", exact: true }).first().waitFor();
    const systems = page.getByRole("navigation", { name: "设计系统列表" });
    await systems.getByRole("button", { name: /特效与画面合成/ }).click();
    await page.getByRole("button", { name: /视频特效构建/ }).first().waitFor();
    await systems.getByRole("button", { name: /核心设计系统/ }).click();
    await page.getByLabel("单元类型").selectOption("style");
    await page.getByRole("button", { name: /剪纸分层/ }).first().click();
    await page.getByText(/影片风格 · 纸艺/).first().waitFor();
    await page.getByText(/本质（不能改）/).first().waitFor();
  });
  await step("设计系统原页登记技术路线并刷新核对", async () => {
    await page.goto(`${base}/?module=systems`, { waitUntil: "domcontentloaded" });
    const tree = page.locator(".ft-registry");
    const detail = page.getByRole("complementary", { name: "单元详情" });
    const start = async (kind, name) => {
      await tree.getByRole("button", { name: "＋ " + kind, exact: true }).click();
      await detail.getByLabel("登记名称").fill(name);
    };
    const save = async (kind, name) => {
      await detail.getByRole("button", { name: "保存登记" }).click();
      await detail.getByText(kind + " · " + name, { exact:true }).waitFor();
    };
    const main = "测试三维主栈", branch = "测试材质分支", end = "测试后期主栈", route = "测试跨栈路线";
    await start("主技术栈", main);
    await save("主技术栈", main);
    await start("分支技术栈", branch);
    await detail.getByRole("checkbox", {name:main, exact:true}).check();
    await save("分支技术栈", branch);
    await start("主技术栈", end);
    await save("主技术栈", end);
    await tree.getByLabel("搜索技术登记").fill("旧搜索条件");
    await start("技术路线", route);
    assert.ok(await detail.getByRole("button", {name:"保存登记"}).isDisabled());
    const add = detail.getByLabel("添加主技术栈", {exact:true});
    await add.selectOption({label:main});
    await detail.getByLabel("添加分支到" + main).selectOption({label:branch});
    await add.selectOption({label:end});
    await save("技术路线", route);
    const link = tree.getByRole("button", {name:route,exact:true});
    await link.waitFor();
    await page.reload({waitUntil:"domcontentloaded"});
    await link.click();
    await detail.getByText("技术路线 · " + route, {exact:true}).waitFor();
    assert.deepEqual(await detail.locator(".ft-stage strong").allTextContents(), [main, end]);
    await detail.locator(".ft-stage").first().getByRole("button", {name:branch,exact:true}).waitFor();
    assert.equal(await page.locator("dialog[open]").count(),0);
  });
  await step("项目类型与设计系统栈", async () => {
    await page.goto(`${base}/?module=projects&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "项目信息", exact: true }).click();
    await page.getByLabel("项目类型").first().waitFor();
    await page.getByText(/推荐结构：/).first().waitFor();
    const trials = page.getByText("风格试样 · 同一段内容，比较三种处理", {exact:true}).first();
    await trials.click();
    await page.getByText(/保留指定风格和绑定，用同一段内容作基准/).first().waitFor();
    await trials.click();
    await page.keyboard.press("Escape");
    await page.locator('[data-nav="capabilities"]').click();
    await page.locator('[data-tab="systems"]').click();
    await page.getByRole("button", { name: "项目设计系统", exact: true }).click();
    await page.getByText(/设计系统（可叠加）/).first().waitFor();
    await page.getByRole("combobox", { name: "加入设计系统" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "清空设计系统选择" }).count(), 0);
  });
  await step("分阶段规则预览和偏好可撤回", async () => {
    await page.getByText("分阶段风格 · 预览与选用",{exact:true}).click();
    await page.getByLabel("本阶段想达到的效果").fill("跨场保留主标签");
    await page.getByRole("button",{name:"预览推荐",exact:true}).click();
    await page.getByText(/设计理由 · 背景可以换成/).waitFor();
    await page.getByRole("button",{name:"加入待选",exact:true}).first().click();
    const vote=page.getByRole("combobox",{name:/规则 #.*的推荐偏好/});
    await vote.selectOption("more");
    await page.getByRole("button",{name:"保存分阶段选择",exact:true}).click();
    await page.getByText("分阶段风格已保存").waitFor();
    await page.reload();
    await page.getByRole("button", { name: "项目设计系统", exact: true }).click();
    await page.getByText("分阶段风格 · 预览与选用",{exact:true}).click();
    assert.equal(await vote.inputValue(),"more");
    await page.getByRole("button",{name:"移出",exact:true}).last().click();
    await page.getByRole("button",{name:"保存分阶段选择",exact:true}).click();
    await page.getByText("分阶段风格已保存").waitFor();
    await vote.waitFor({state:"detached"});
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
    const createTask = execution.getByRole("button", { name: "创建制作任务", exact: true });
    await createTask.waitFor();
    const regionToggle = execution.getByRole("checkbox", { name:"逐帧检查固定区域" });
    await regionToggle.check();
    assert.equal(await createTask.isDisabled(),true);
    const fields = execution.locator("fieldset input[type=number]");
    for (const [i,value] of ["25","36","40","43","20","14"].entries()) await fields.nth(i).fill(value);
    assert.equal(await createTask.isEnabled(),true);
    await fields.nth(4).fill("99");
    assert.equal(await createTask.isDisabled(),true);
    await regionToggle.uncheck();
    await execution.getByText("等待 AI 领取，不会立即渲染。", { exact: true }).waitFor();
    const runsBeforePreview = (await call("listRuns", { project_id: projectId })).runs.map(run => run.id);
    const json = page.getByRole("button", { name: "查看制作任务快照", exact: true });
    assert.equal(await json.isVisible(), false);
    await page.getByText("高级操作", { exact: true }).click();
    await json.click();
    await page.getByRole("heading", { name: "制作任务快照预览", exact: true }).waitFor();
    assert.deepEqual((await call("listRuns", { project_id: projectId })).runs.map(run => run.id), runsBeforePreview);
  });
  await step("正式制作与试制与复测切换、建单及验收", async () => {
    await page.goto(`${base}/?module=overview`, { waitUntil: "domcontentloaded" });
    await openOverviewLedger();
    const modes = page.getByRole("group", { name: "新建执行单的默认用途" });
    const work = modes.getByRole("button", { name: "正式制作", exact: true });
    const pretrain = modes.getByRole("button", { name: "试制与复测", exact: true });
    await waitFor(async () => (await work.getAttribute("aria-pressed")) === "true", "默认选中正式制作");
    await pretrain.click();
    await waitFor(async () => (await call("getPreferences")).preferences.default_run_intent === "pretrain", "保存试制与复测设置");
    const pretrainRun = (await call("createRun", { project_id: projectId, title: "试制与复测验证" })).id;
    await page.reload({ waitUntil: "domcontentloaded" });
    await openOverviewLedger();
    await waitFor(async () => (await pretrain.getAttribute("aria-pressed")) === "true", "刷新后保留试制与复测设置");
    await work.click();
    await waitFor(async () => (await call("getPreferences")).preferences.default_run_intent === "work", "保存正式制作设置");
    const workRun = (await call("createRun", { project_id: projectId, title: "正式制作验收验证" })).id;
    assert.equal((await call("getRunMode", { run_id: workRun })).record.mode, "production");
    assert.equal((await call("getRunMode", { run_id: pretrainRun })).record.mode, "debug");

    await call("claimRun", { id: workRun, claimed_by: "冒烟测试" });
    await call("startRun", { id: workRun });
    writeFileSync(resolve(fixture, "deliverables", "work-mode-check.md"), "正式制作验收验证\n", "utf8");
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
    await dialog.getByText("正式制作", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "意图控制", exact: true }).click();
    await dialog.getByText(/意图与受控修改/).first().waitFor();
    await dialog.getByRole("button", { name: "交付与管理", exact: true }).click();
    await dialog.getByRole("button", { name: "领取", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "画面时刻验证记录", exact: true }).click();
    const receiptProject = dialog.getByLabel("验证记录所属项目");
    await receiptProject.locator("option:checked").filter({ hasText: "界面冒烟" }).waitFor({ state: "attached" });
    await dialog.getByLabel("验证记录场景时刻").fill("image.start");
    await dialog.getByLabel("验证记录说明").fill("界面收据验证");
    await dialog.getByRole("button", { name: "保存验证记录", exact: true }).click();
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
    const layouts = page.getByRole("combobox", {name:"审片布局"});
    await layouts.selectOption("watch");
    await draft.waitFor({state:"hidden"});
    await layouts.selectOption("notes");
    assert.equal(await draft.getByRole("textbox", { name: `执行单${id}批注内容` }).inputValue(), "请补文字交付的说明");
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
    await page.locator(".workbench-topbar").getByRole("button", { name: "导出视频", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "导出视频" });
    const download = dialog.getByRole("link", { name: "下载原片", exact: true });
    await download.waitFor();
    if (!(await download.getAttribute("href")).endsWith("/preview.mp4") || await download.getAttribute("download") === null) throw new Error("右上角导出应下载当前成片");
    await dialog.getByRole("button", { name: "关闭" }).click();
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

  await step("复制重渲染参数独立于冻结时间轴与当前批次的下载", async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const profile = page.locator(".review-export-profile");
    assert.equal(await profile.isVisible(),false);
    await page.locator(".review-more-tools > summary").click();
    await profile.locator(":scope > summary").filter({ hasText: "复制重渲染参数" }).click();
    await profile.getByText(/30 fps · 90 帧 · 3 秒/).waitFor();
    assert.ok(await profile.locator(":scope > div").evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const menu=element.closest(".review-more-tools").querySelector(":scope > div").getBoundingClientRect();
      return menu.top >= 0 && menu.bottom <= innerHeight && bounds.width <= menu.width && document.documentElement.scrollHeight === innerHeight;
    }));
    await profile.getByRole("combobox", { name: "成片输出帧率", exact: true }).selectOption("60");
    await profile.getByRole("combobox", { name: "重渲染画幅", exact: true }).selectOption("vertical");
    await profile.getByText(/1080 × 1920 · 60 fps · 180 帧 · 3 秒/).waitFor();
    await profile.getByRole("combobox", { name: "重渲染品质" }).selectOption("2160p");
    await profile.getByText(/2160 × 3840 · 60 fps · 180 帧 · 3 秒/).waitFor();
    const scene = (await call("getRunBrief", { run_id: runId, scene_id: "image" })).scene;
    assert.equal(scene.fps, 30);
    assert.equal(scene.plan.dur, 60);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    await profile.getByRole("button", { name: "复制重渲染参数" }).click();
    await profile.getByText("已复制重渲染参数", { exact: true }).waitFor();
    assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), { run_id: runId, fps: 60, orientation: "vertical", quality: "2160p" });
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
    const dialog = page.getByRole("region", { name: "设计画布", exact: true });
    const options = dialog.getByRole("button", { name: "方案与规则", exact: true });
    await openDesign.click();
    const canvas = dialog.getByRole("region", { name: "关键帧草图", exact: true });
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
    await canvas.getByRole("group", { name: "添加元素" }).getByRole("button", { name: "圆形", exact: true }).click();
    await canvas.getByRole("button", { name: "保存草图", exact: true }).click();
    await canvas.getByText("草图已保存", { exact: true }).waitFor();
    const design = await call("getDesignSpace", { project_id: projectId });
    assert.equal(design.state.sketches[0].sketch.keyframes.find(keyframe => keyframe.frame === anchorFrame)?.shapes[0]?.kind, "ellipse");
    await dialog.locator(".sketch-workspace-views summary").click();
    await options.click();
    await dialog.getByRole("button", { name: "下一段", exact: true }).click();
    const section = dialog.locator(".cds-stage").getByRole("heading", { name: "落款", exact: true });
    await section.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    // Escape hides the native dialog before its queued close event resets the React tool.
    await page.locator(".studio-tool-content .cds-root").waitFor({ state: "detached" });
    assert.equal(await frame.inputValue(), String(anchorFrame));
    assert.equal(await noteButton(notes[0]).getAttribute("aria-pressed"), "true");
    assert.equal(await openDesign.evaluate(button => button === document.activeElement), true);
    await openDesign.press("Enter");
    await canvas.getByRole("button", { name: "图层", exact:true }).click();
    await canvas.locator(".sketch-layer-list").getByRole("button", { name: "圆形" }).waitFor();
    await dialog.locator(".sketch-workspace-views summary").click();
    await options.click();
    await section.waitFor();
    await page.goto(`${base}/?module=design&project=${projectId}&designView=sketch`, { waitUntil: "domcontentloaded" });
    const designViews = page.getByRole("group", { name: "设计空间视图" });
    await designViews.getByRole("button", { name: "设计画布", exact: true, pressed: true }).waitFor();
    await designViews.getByRole("button", { name: "剧情影棚", exact: true }).waitFor();
    await page.goto(`${base}/?module=design&project=${projectId}&designView=story`, { waitUntil: "domcontentloaded" });
    const storyEditor = page.getByRole("region", { name: "剧情影棚编辑器", exact: true });
    await storyEditor.waitFor();
    await storyEditor.getByLabel("渲染状态").waitFor();
    await storyEditor.getByText("渲染方向 原始", { exact: true }).waitFor();
    await storyEditor.getByText("声音 0 层", { exact: true }).waitFor();
    await storyEditor.locator(".render-direction-panel summary").click();
    await storyEditor.getByRole("button", { name: "启用渲染方向", exact: true }).click();
    await storyEditor.getByText("渲染方向 已启用", { exact: true }).waitFor();
    await storyEditor.getByLabel("实时画质").selectOption("auto");
    await storyEditor.getByText("最终导出固定走精细档", { exact: true }).waitFor();
    await storyEditor.getByRole("button", { name: "＋ 从资料库添加音源", exact: true }).click();
    await storyEditor.getByRole("searchbox", { name: "搜索音源" }).waitFor();
    await storyEditor.locator(".story-output-tools summary").click();
    await storyEditor.getByText("仅支持原生光栅", { exact: false }).waitFor();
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
    await draft.getByRole("button",{name:"设计资料",exact:true}).click();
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
    await card.locator("summary").getByText("公共标志小人", { exact: true }).waitFor();
    await resourceTab.close();
    await thread.getByRole("button", { name: "修改要求", exact: true }).click();
    const edit = thread.locator(".review-edit-requirement");
    await edit.getByRole("button",{name:"设计资料，已引用 2 项",exact:true}).click();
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

  await step("工作台信箱跨项目更新并打开原批注", async () => {
    const textProject = await call("createProject", { name: "信箱测试文稿", goal: "", script: "核对标题和开场。" });
    const { version } = await call("getProjectTextReview", { project_id: textProject.id });
    const { annotations } = await call("listAnnotations", { run_id: runId });
    const note = annotations.find(item => item.text === "对照资料的轮廓做修改");
    await page.goto(base + "/?module=runs&project=" + textProject.id, { waitUntil: "domcontentloaded" });
    await page.getByText("当前项目还没有制作任务。", { exact: false }).waitFor();
    await page.getByRole("link", { name: "批注信箱", exact: true }).press("Enter");
    await page.getByRole("heading", { name: "批注信箱", exact: true }).waitFor();
    const videoItem = page.getByRole("listitem").filter({ hasText: note.text });
    await videoItem.waitFor();
    await call("createTextReviewNote", { project_id: textProject.id, range: { version_id: version.id, start: 0, end: 2 }, text: "信箱中的文案要求" });
    await page.getByRole("heading", { name: "信箱测试文稿", exact: true }).waitFor();
    await page.getByText("信箱中的文案要求", { exact: true }).waitFor();
    const sources = page.getByRole("group", { name:"批注来源" });
    await sources.getByRole("button", { name:"文案" }).click();
    assert.equal(await videoItem.count(), 0);
    await sources.getByRole("button", { name:"全部" }).click();
    await videoItem.getByRole("button", { name:"详情" }).click();
    await page.getByRole("complementary", {name:"批注详情"}).waitFor();
    await videoItem.getByRole("link", { name: /打开审片批注/ }).press("Enter");
    const requirement = page.getByTestId("review-thread").locator(".review-thread-requirement");
    assert.equal(await requirement.innerText(), note.text);
    assert.equal(new URL(page.url()).searchParams.get("annotation"), String(note.id));
    assert.equal(await page.getByRole("combobox", { name: "当前项目", exact: true }).inputValue(), String(projectId));
  });

  await step("已完工批次和历史最终视频可以标注", async () => {
    const videoRef = "deliverables/finished-review.webm";
    // The preview fixture is a 15-frame VFR recording. Completion checks the
    // actual frozen 60 + 30 frames at 30 fps, including the legacy final path.
    await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=navy:s=320x180:r=30",
      "-frames:v","90","-c:v","libvpx-vp9","-threads","2",resolve(fixture,videoRef)]);
    for (const batched of [true, false]) {
      const { id } = await call("createRun", { project_id: projectId });
      await call("claimRun", { id, claimed_by: "冒烟测试" });
      await call("startRun", { id });
      if (batched) await call("addRunBatch", { run_id: id, outputs: [{ label: "实际批次", ref: videoRef }], full_timeline: true });
      const running = (await call("listRuns", { run_id: id })).runs[0];
      await call("completeRun", {
        id, summary: "已交付用于完工后批注的测试视频", outputs: [{ label: "最终视频", ref: videoRef }],
        check_results: running.checks.map(check => ({ check, result: "pass", note: "隔离测试" })),
      });
      await page.goto(`${base}/?module=runs&run=${id}`, { waitUntil: "domcontentloaded" });
      const review = page.getByTestId(`review-workspace-${id}`);
      const tools = review.getByRole("button", { name: "标注工具", exact: true });
      const expectedBatch = batched ? "batch-1" : "final";
      assert.equal(await review.getByRole("combobox", { name: `执行单${id}预览产物` }).inputValue(), `${expectedBatch}:${videoRef}`);
      await tools.click();
      await review.getByRole("button", { name: "点画面批注", exact: true }).click();
      const surface = review.getByRole("button", { name: "在画面标记位置，方向键移动，回车确认" });
      await surface.press("Enter");
      const text = "完工后保存画面位置";
      await review.getByRole("textbox", { name: `执行单${id}画面批注内容` }).fill(text);
      await review.getByRole("button", { name: "保存批注", exact: true }).click();
      await review.getByTestId("review-thread").getByText(text, { exact: true }).waitFor();
      const { annotations } = await call("listAnnotations", { run_id: id });
      const note = annotations.find(item => item.text === text);
      assert.equal(note?.batch_id, expectedBatch);
      assert.equal(note?.anchor?.frame, 0);
      assert.equal(note?.anchor?.output_ref, videoRef);
      const focus = await call("getRunFocus", { run_id: id, annotation_id: note.id });
      assert.equal(focus.source.status, "ready");
      assert.equal(focus.target.kind, "geometry");
      await review.getByRole("button", { name: "修改要求", exact: true }).click();
      await review.getByRole("textbox", { name: "新批注要求" }).fill("完工后补充画面调整要求");
      await review.getByRole("button", { name: "保存新要求", exact: true }).click();
      await review.getByText("完工后补充画面调整要求", { exact: true }).first().waitFor();
      await page.reload({ waitUntil: "domcontentloaded" });
      await review.locator(".review-annotation-list button").filter({ hasText: "完工后补充画面调整要求" }).click();
      assert.equal(await review.getByRole("spinbutton", { name: `执行单${id}当前帧` }).inputValue(), "0");
      const finished = (await call("listRuns", { run_id: id })).runs[0];
      assert.equal(finished.status, "done");
      assert.deepEqual(finished.outputs, [{ label: "最终视频", ref: videoRef }]);
    }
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
    await openOverviewLedger();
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

  await step("能力分类筛选 Skill，保留独立搜索和登记草稿", async () => {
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
    await menus.waitFor();
    assert.deepEqual(await menus.getByRole("button").allTextContents(), ["能力登记", "设计资料库"]);
    const category = page.getByRole("combobox", { name: "能力分类" });
    const registryRecords = page.getByRole("region", { name: "能力登记记录", exact: true }).locator(":scope > div:visible");
    const skillRecords = registryRecords;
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
    await category.selectOption("other");
    await registryRecords.getByText(faceName, { exact: true }).waitFor();
    assert.equal(await registryRecords.getByText("独立 Skill 验证", { exact: true }).count(), 0);
    await category.selectOption("skill");
    assert.equal(await category.inputValue(), "skill");
    await skillRecords.getByRole("region", { name: "设计系统 Skill" }).getByText(/可由 AI 升格为内置 Skill/).waitFor();
    for (const name of ["独立 Skill 验证", "Skill 包验证", "文案初稿改写 · 情绪提取"]) {
      await skillRecords.getByText(name, { exact: true }).waitFor();
    }
    assert.equal(await skillRecords.getByText(faceName, { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByText("普通命令行工具验证", { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByRole("textbox", { name: "能力名称", exact: true }).count(), 0);
    const search = skillRecords.getByRole("textbox", { name: "按关键词搜索能力" });
    await search.fill("verify-cap-face");
    await skillRecords.getByText("没有匹配的已登记 Skill。", { exact: true }).waitFor();
    await category.selectOption("all");
    assert.equal(await registryName.inputValue(), "普通能力的未保存草稿");
    assert.equal(await registryRecords.getByRole("textbox", { name: "按关键词搜索能力" }).inputValue(), "");
    await registryRecords.getByText(faceName, { exact: true }).waitFor();
    await registryName.fill(faceName);
    await registryRecords.getByRole("textbox", { name: "能力版本", exact: true }).fill("v2");
    await registryRecords.getByRole("button", { name: "保存能力记录", exact: true }).click();
    await faceCard.getByText("verify-cap-face · v2", { exact: true }).waitFor();
    assert.equal((await call("listCapabilities", { query: "verify-cap-face" })).capabilities[0].version, "v2");
    await category.selectOption("skill");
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
    const manuscript = `先交代环境。\n\n${original}`;
    const { id } = await call("createProject", { name: "文案追加 Skill 验证", goal: "测试选段", script: manuscript });
    const detail = await call("getProject", { id });
    await call("createTextReviewNote", { project_id: id, range: { version_id: detail.versions[0].id,
      start: manuscript.indexOf(original), end: manuscript.length }, references: { skill_slugs: ["verify-cap-skill"] } });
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
      assert.equal(calls[0].manuscript, manuscript);
      assert.equal(calls[0].mode, "diagnose");
      await picker.getByRole("button", { name: "移除 文案初稿改写 · 情绪提取", exact: true }).click();
      await picker.getByRole("button", { name: "移除 独立 Skill 验证", exact: true }).click();
      await editor.getByRole("button", { name: "生成改写草稿", exact: true }).click();
      const apply = result.getByRole("button", { name: "应用到草稿", exact: true });
      await apply.waitFor();
      assert.deepEqual(calls[1].skill_slugs, ["verify-cap-pack"]);
      assert.deepEqual(calls[1].selection_skill_slugs, ["verify-cap-skill"]);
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
    await editor.locator("fieldset").getByText("改稿", { exact: true }).click();
    const area = editor.getByRole("textbox", { name: "文案正文", exact: true });
    const associate = editor.getByRole("button", { name: "挂参考", exact: true });
    assert.equal(await associate.isVisible(), false);
    const draft = "风吹过海面。接下来开始地图转场";
    await area.fill(draft);
    await area.press("End");
    for (let i = 0; i < "地图转场".length; i++) await area.press("Shift+ArrowLeft");
    await associate.click();
    const form = editor.getByRole("form", { name: "给选段挂参考", exact: true });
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
    const addLayer = page.getByRole("button", {name:"＋ 加图层",exact:true});
    await addLayer.click();
    await page.getByLabel("图层1内容说明").fill("前景文字");
    await addLayer.click();
    await page.getByLabel("图层2内容说明").fill("背景文字");
    const layerTabs = page.getByRole("group", {name:"选择图层"});
    await layerTabs.getByRole("button").first().click();
    assert.equal(await page.getByLabel("图层1内容说明").inputValue(),"前景文字");
    await page.getByRole("button",{name:"删除图层",exact:true}).click();
    assert.equal(await page.getByLabel("图层1内容说明").inputValue(),"背景文字");
    await page.getByRole("button",{name:"删除图层",exact:true}).click();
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
    const scene = page.locator(".plan-scene-card").filter({ has: page.locator("summary").filter({ hasText: "开场测试 Skill" }) });
    await scene.locator(":scope > summary").click();
    const edit = scene.getByRole("button", { name: "编辑场景", exact: true });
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
    assert.doesNotMatch(await reader.innerText(), /待设计空间采用|已在设计空间采用|\+!|~!/);

    await page.goto(`${base}/?module=runs&project=${id}`);
    await page.getByRole("button", { name: "设计画布", exact: true }).click();
    const dialog = page.getByRole("region", { name: "设计画布", exact: true });
    await dialog.locator(".sketch-workspace-views summary").click();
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
    await page.goto(`${base}/?module=projects&project=${id}`);
    await waitFor(async () => await rewrittenRow.getAttribute("data-apply") === "applied" && await addedRow.getAttribute("data-apply") === "applied", "颜色刷新");
    assert.equal(await rewrittenRow.getAttribute("aria-description"), "改写，已在设计空间采用");
    assert.equal(await addedRow.getAttribute("title"), "新增，已在设计空间采用");
    const after = await colors(rewrittenRow);
    assert.equal(after[0], before[0]);
    assert.notEqual(after[1], before[1]);
    assert.deepEqual(await colors(addedRow), [originalAddedColor[0], after[1]]);
  });

  await step("场景卡、手机导航、人工提示与减少动态效果", () => checkInteractionMotion(browser, base, call, projectId));

  await step("声画时间轴连续、触屏拖放和工具窗口冷启动", () => checkWorkspaceTransitions(browser, base, call, fixture));

  await step("参考片兼容播放、画面标注与导出、精简操作、后台轨迹分析",async()=>{
    await page.setViewportSize({width:1560,height:1100});
    const {id}=await call("createProject",{name:"位移测试",goal:"检查运动",script:"",project_mode:"reverse"});
    const path=resolve(fixture,"motion.mp4");
    await runFfmpeg(["-v","error","-f","lavfi","-i","color=navy:s=320x180:r=24:d=1",
      "-f","lavfi","-i","color=yellow:s=24x24:r=24:d=1","-filter_complex",
      "overlay=x='32+192*t':y=60:shortest=1","-c:v","libx264","-pix_fmt","yuv420p",path]);
    await page.goto(`${base}/?module=projects&project=${id}`,{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:"原片文稿",exact:true}).click();
    const editor=page.getByLabel("文案编辑",{exact:true});
    await editor.locator("fieldset").getByText("改稿",{exact:true}).click();
    await editor.getByLabel("文案正文").fill("开头出现一个移动的黄色方块。");
    await editor.getByLabel("修改原因").fill("记录参考片");
    assert.equal(await editor.locator(".script-direction-graph,.skill-picker,.sp,.text-editor-assist").count(),0);
    assert.equal(await page.locator(".project-desk [data-project-section=设计系统]").count(),0);
    assert.equal(await page.getByRole("navigation",{name:"项目子选项"}).count(),1);
    await editor.getByRole("button",{name:"保存为新版本"}).click();
    await editor.getByText(/v1 ·/).first().waitFor();
    await page.getByRole("button",{name:"在工作台逆向"}).click();
    await page.locator(".runs-module .review-workspace").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("module"),"runs");
    // Simulate a browser unable to decode the original container, but keep the real file for FFmpeg.
    const original=url=>url.pathname==="/api/reverse-video/file"&&!url.searchParams.has("preview");
    await page.route(original,route=>route.fulfill({body:"unsupported",contentType:"video/mp4"}));
    try {
      await page.getByLabel("选择参考视频文件").setInputFiles(path);
      const video=page.getByLabel("参考视频预览");
      await waitFor(()=>video.evaluate(v=>v.currentSrc.includes("preview=")&&v.videoWidth===320&&v.readyState>=2),"兼容视频可显示");
      await page.getByRole("button",{name:"播放预览"}).click();
      await waitFor(()=>video.evaluate(v=>v.currentTime>.05),"工作台播放");
      await page.getByRole("button",{name:"暂停预览"}).click();
      await page.getByLabel("原片当前帧").fill("14");
      await page.getByRole("button",{name:"前进一帧",exact:true}).click();
      await waitFor(()=>video.evaluate(v=>!v.seeking&&Math.abs(v.currentTime-.5)<.05),"兼容播放定位");
      const button=name=>page.getByRole("button",{name,exact:true});
      for (const label of ["查看逆向结果","导入参考片","轨迹复演","片段与任务","切换兼容播放","复制证据时刻","片段管理","导出分析草稿","重建并对照"]) {
        assert.equal(await button(label).count(),0);
      }
      await button("＋ 标注画面").click();
      assert(await button("导出 Skill").isDisabled());
      assert.equal(await page.locator(".workbench-actions > button").count(),1);
      assert.equal(await page.getByText("微调选区（%）").count(),0);
      assert.equal(await page.locator(".review-mailbox-link,.runs-filter,.review-inspector .skill-picker").count(),0);
      const canvas=page.getByLabel("在画面框选");
      await canvas.scrollIntoViewIfNeeded();
      const box=await canvas.boundingBox();
      assert(box);
      await page.mouse.move(box.x+box.width*.6,box.y+box.height*.7);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.2,box.y+box.height*.3,{steps:5});
      await page.mouse.up();
      await page.getByLabel("元素名称").fill("黄色方块");
      await page.getByLabel("希望 AI 重点分析什么？").fill("提取方块的运动曲线");
      await button("保存标注").click();
      await page.getByText("标注已保存",{exact:true}).waitFor();
      const read=async()=> (await call("listScenes",{project_id:id})).scenes;
      const [scene]=await read();
      assert.equal(scene.marks.length,1);
      const mark=scene.marks[0];
      assert.equal(mark.note,"黄色方块");
      assert.equal(mark.prompt,"提取方块的运动曲线");
      assert(Math.abs(mark.source_mark.second-.5)<.05);
      assert(mark.source_mark.roi.every((n,i)=>Math.abs(n-[.2,.3,.4,.4][i])<.01));
      const exported=await (await fetch(base+"/api/reverse-video/export?project="+id)).json();
      assert.deepEqual(exported.data.scenes[0].focus[0].source_mark,mark.source_mark);
      assert.equal(exported.data.scenes[0].focus[0].prompt,mark.prompt);
      const token=readFileSync(resolve(fixture,"data","control-token"),"utf8").trim();
      const saveStyle=async(kind,title,end)=>fetch(base+"/api/reverse-video/style?project="+id,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({
          clipId:scene.carry.reverse_source.id,kind,name:title,description:"跨题材",rules:[
            {group:"风格测试",title,when:"对比",apply:"试用",avoid:"重复",check:"对照",times:[[0,end]]}]
        })
      });
      assert.equal((await saveStyle("visual","越界",5)).status,400);
      assert((await saveStyle("visual","明暗层次",.5)).ok);
      assert((await saveStyle("script","语速停顿",.7)).ok);
      await button("导出 Skill").click();
      const skillDialog=page.getByRole("dialog",{name:"导出 Skill"});
      await skillDialog.getByText("导出选项").waitFor();
      const picture=skillDialog.getByRole("img",{name:"明暗层次参考画面"});
      await picture.waitFor();
      const jpeg=Buffer.from((await picture.getAttribute("src")).split(",")[1],"base64");
      assert.equal(await picture.evaluate(async img=>{await img.decode();return img.naturalWidth}),320);
      assert(await button("下载 Skill ZIP").isEnabled());
      await skillDialog.getByText("导出选项").click();
      await skillDialog.getByLabel("Skill 名称").fill("../invalid");
      assert(await button("下载 Skill ZIP").isDisabled());
      await skillDialog.getByLabel("Skill 名称").fill("yellow-block-movement");
      const waitZip=page.waitForEvent("download");
      await button("下载 Skill ZIP").click();
      const archive=await waitZip;
      assert.equal(archive.suggestedFilename(),"yellow-block-movement.zip");
      const {readFile}=await import("node:fs/promises");
      const reader=new ZipReader(new BlobReader(new Blob([await readFile(await archive.path())])));
      const entries=await reader.getEntries();
      assert.deepEqual(entries.map(e=>e.filename).sort(),["SKILL.md","references/evidence.json","references/methods.md","references/preview.jpg","references/skill-map.html"].map(v=>"yellow-block-movement/"+v));
      const evidence=JSON.parse(await entries.find(e=>e.filename.endsWith("evidence.json")).getData(new TextWriter()));
      const diagram=await entries.find(e=>e.filename.endsWith("skill-map.html")).getData(new TextWriter());
      assert(diagram.includes("$yellow-block-movement"));
      assert(!diagram.includes("开头出现一个移动的黄色方块"));
      assert.equal(evidence.script,undefined);
      assert.equal(evidence.kind,"visual");
      assert.equal(evidence.preview.path,"references/preview.jpg");
      assert.deepEqual(Buffer.from(await entries.find(e=>e.filename.endsWith("preview.jpg")).getData(new Uint8ArrayWriter())),jpeg);
      assert.match(await entries.find(e=>e.filename.endsWith("SKILL.md")).getData(new TextWriter()),/references\/preview\.jpg/);
      assert.equal(evidence.rules[0].title,"明暗层次");
      assert(!diagram.includes("语速停顿"));
      await button("安装到设计资料库").click();
      await skillDialog.getByText(/已安装到设计资料库/).waitFor();
      const link = skillDialog.getByRole("link",{name:"查看设计资料"});
      assert.match(await link.getAttribute("href"), /asset=yellow-block-movement$/);
      assert(!existsSync(resolve(fixture,"codex-test","skills","yellow-block-movement")));
      const installedCatalog = async () => (await (await fetch(base+"/guides/design-assets/catalog.json")).json()).resources;
      const installed = (await installedCatalog()).find(row => row.id==="yellow-block-movement");
      assert.equal(installed.reverse_skill.kind,"visual");
      assert.equal(installed.storage,"long_term");
      assert.deepEqual(Buffer.from(await (await fetch(base+installed.poster)).arrayBuffer()),jpeg);
      const savedZip = new ZipReader(new BlobReader(await (await fetch(base+installed.archive)).blob()));
      const files = await savedZip.getEntries();
      for (const entry of entries) {
        assert.deepEqual(await files.find(f => f.filename===entry.filename).getData(new Uint8ArrayWriter()), await entry.getData(new Uint8ArrayWriter()));
      }
      await savedZip.close();
      await reader.close();
      const rename = async name => {
        const input = skillDialog.getByLabel("Skill 名称");
        if (!await input.isVisible()) await skillDialog.getByText("导出选项").click();
        await input.fill(name);
      };
      await rename("yellow-block-movement-2");
      await button("安装到设计资料库").click();
      await skillDialog.getByText(/相同内容已在设计资料库/).waitFor();
      assert(!(await installedCatalog()).some(row => row.id==="yellow-block-movement-2"));
      await skillDialog.getByRole("button",{name:"剧本风格"}).click();
      await rename("yellow-block-movement");
      await button("安装到设计资料库").click();
      await skillDialog.getByText(/同名资料或文件夹已存在/).waitFor();
      assert.equal((await installedCatalog()).find(row=>row.id===installed.id).reverse_skill.kind,"visual");
      await skillDialog.getByRole("button",{name:"关闭",exact:true}).click();
      await page.reload({waitUntil:"domcontentloaded"});
      const row=page.locator(".focus-row").filter({hasText:"黄色方块"});
      await row.locator("button").first().click();
      await page.locator(".review-mark-outline").waitFor();
      await page.setViewportSize({width:390,height:844});
      await row.getByRole("button",{name:"编辑"}).click();
      await page.getByLabel("希望 AI 重点分析什么？").fill("检查方向");
      assert(await page.locator(".reverse-work").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await button("保存标注").click();
      await row.getByText("检查方向").waitFor();
      assert.equal((await read())[0].marks[0].name,mark.name);
      await row.getByRole("button",{name:"编辑"}).click();
      page.once("dialog",dialog=>dialog.accept());
      await button("删除标注").click();
      await page.getByText("已删除标注",{exact:true}).waitFor();
      assert.equal((await read())[0].marks.length,0);
      await page.setViewportSize({width:1560,height:1100});
      // The motion study stays callable without a user-facing control.
      const result=await (await fetch(base+"/api/reverse-video/motion?project="+id,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${readFileSync(resolve(fixture,"data","control-token"),"utf8").trim()}`},
        body:JSON.stringify({source:scene.carry.reverse_source,region:[0,0,100,100]})
      })).json();
      assert(result.ok,result.error);
      assert(result.data.kit.files["SKILL.md"]);
      assert(result.data.preview.includes('id="next"'));
      // A real playback, a seek and an explicit choice at the same time must all center the right row.
      const points = [0,.2,.4,.4,.6,.8,.9];
      await call("upsertScene", {project_id:id,id:scene.id,marks:points.map((second,i)=>({
        ...mark, name:"wheel-"+i, note:"轮盘标注"+i, frame:Math.round(second*30),
        source_mark:{...mark.source_mark,second},
      }))});
      await page.goto(base+"/?module=runs&project="+id);
      const wheel = page.locator(".reverse-work .review-inspector");
      const centered = async i => {
        const active = wheel.locator('.focus-row[data-current=true]');
        await active.getByText("轮盘标注"+i,{exact:true}).waitFor();
        await waitFor(async()=>{
          const box=await active.boundingBox(), panel=await wheel.boundingBox();
          return box && panel && Math.abs(box.y+box.height/2-panel.y-panel.height/2)<2;
        },"第 "+i+" 条标注居中");
      };
      await centered(0);
      await button("播放预览").click();
      await centered(6);
      await button("播放预览").waitFor();
      await page.getByLabel("原片当前帧").fill("12");
      await centered(2);
      await wheel.getByText("轮盘标注3",{exact:true}).click();
      await centered(3);
      await page.setViewportSize({width:836,height:686});
      await centered(3);
      const viewer=await page.locator(".reverse-work .review-viewer-column").boundingBox();
      const panel=await wheel.boundingBox();
      assert(panel.x>=viewer.x+viewer.width-1 && Math.abs(panel.height-viewer.height)<2);
      await page.setViewportSize({width:1560,height:1100});
      await call("upsertScene",{project_id:id,id:scene.id,marks:[]});
    } finally {await page.unroute(original)}
    // A portrait source with an existing time mark must keep its scene, identity and media timestamp.
    const portrait=resolve(fixture,"portrait.mp4");
    await runFfmpeg(["-v","error","-f","lavfi","-i","color=navy:s=180x320:r=24:d=1","-c:v","libx264","-pix_fmt","yuv420p",portrait]);
    assert.equal(await page.getByLabel("选择参考视频文件").count(),0);
    const form=new FormData();
    form.append("file",new Blob([readFileSync(portrait)],{type:"video/mp4"}),"portrait.mp4");
    const added=await (await fetch(base+"/api/reverse-video?project="+id,{method:"POST",headers:{Authorization:`Bearer ${readFileSync(resolve(fixture,"data","control-token"),"utf8").trim()}`},body:form})).json();
    assert(added.ok,added.error);
    await page.goto(base+"/?module=runs&project="+id+"&clip="+added.data.id);
    await waitFor(()=>page.getByLabel("参考视频预览").evaluate(v=>v.videoWidth===180 && v.readyState>=2),"竖屏预览");
    const clipId=await page.getByLabel("当前参考片").inputValue();
    const source_mark={id:clipId,second:.3,basis:"media"};
    const {id:portraitScene}=await call("upsertScene",{project_id:id,intent:"保留旧时刻",dur_frames:30,
      carry:{reverse_source:{id:clipId,start:0,end:1}},marks:[{name:"existing",frame:9,note:"原有元素",source_mark}]});
    await page.goto(base+"/?module=runs&project="+id+"&clip="+clipId+"&scene="+portraitScene+"&second=0.3");
    await page.getByText("原片时间标记 · 1").click();
    await page.getByRole("button",{name:"补框",exact:true}).click();
    const surface=page.getByLabel("在画面框选");
    const size=await surface.boundingBox();
    assert(Math.abs(size.width/size.height-180/320)<.01);
    await surface.click({position:{x:size.width*.4,y:size.height*.4}});
    await surface.click({position:{x:size.width*.6,y:size.height*.6}});
    await page.getByLabel("希望 AI 重点分析什么？").fill("留意构图");
    await page.getByRole("button",{name:"保存标注",exact:true}).click();
    await page.getByText("标注已保存",{exact:true}).waitFor();
    const scenes=(await call("listScenes",{project_id:id})).scenes;
    assert.equal(scenes.length,2);
    const saved=scenes.find(s=>s.id===portraitScene).marks;
    assert.equal(saved.length,1);
    assert.equal(saved[0].name,"existing");
    assert.equal(saved[0].note,"原有元素");
    assert.equal(saved[0].source_mark.second,.3);
    assert(Math.abs(saved[0].source_mark.roi[0]-.4)<.01);

    await page.locator('[data-nav="projects"]').click();
    await page.locator(".project-kind-card").filter({hasText:"位移测试"}).getByRole("button",{name:"项目信息"}).click();
    const results=page.getByRole("region",{name:"逆向资料包思维导图"});
    const diagram=page.frameLocator('iframe[title="Skill 思维导图"]');
    await diagram.getByText("调用示例").click();
    await diagram.getByText("$director-visual-"+id,{exact:false}).last().waitFor();
    await results.getByRole("button",{name:"剧本风格"}).click();
    await diagram.getByText("语速停顿",{exact:true}).click();
    await results.getByRole("button",{name:"导出 Skill"}).click();
    const dialog=page.getByRole("dialog",{name:"导出 Skill"});
    await dialog.getByRole("button",{name:"安装到设计资料库"}).click();
    await dialog.getByText(/已安装到设计资料库/).waitFor();
    const href = await dialog.getByRole("link", {name:"查看设计资料"}).getAttribute("href");
    assert.ok(href.endsWith("asset=director-script-"+id));
    const libraryPage=await page.context().newPage();
    try {
      await libraryPage.goto(base+href);
      const reverseTab=libraryPage.getByRole("button",{name:/^逆向 Skill（/});
      await reverseTab.waitFor();
      await libraryPage.locator("details.motion-resource-card[open] .motion-resource-content > img").evaluate(img=>img.decode());
      assert.equal(await reverseTab.getAttribute("aria-pressed"),"true");
      await libraryPage.getByRole("button",{name:/^长期资料（/}).click();
      await reverseTab.click();
      await libraryPage.getByLabel("关键词",{exact:true}).fill("yellow-block-movement");
      await libraryPage.locator(".motion-resource-results .resource-thumb").evaluate(img=>img.decode());
      assert.equal(await libraryPage.locator("details.motion-resource-card").count(),1);
      await libraryPage.getByLabel("关键词",{exact:true}).fill("director-script-"+id);
      await libraryPage.getByText(/语速停顿 · 剧本风格 Skill/).waitFor();
      await libraryPage.setViewportSize({width:390,height:844});
      assert(await libraryPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    } finally { await libraryPage.close(); }
    await dialog.getByRole("button",{name:"关闭"}).click();
    await results.getByRole("button",{name:"逆向资料导图"}).click();
    await results.getByRole("button",{name:/标注证据/}).click();
    await results.getByText(/留意构图/).waitFor();
    await results.getByRole("link",{name:/0.30 秒/}).click();
    await page.getByLabel("参考视频预览").waitFor();
    await page.setViewportSize({width:1366,height:768});
    const pickTool=name=>page.getByRole("button",{name,exact:true}).click();
    for (const [tool,kind] of [["点选","point"],["箭头","stroke"],["整帧","frame"]]) {
      await pickTool("＋ 标注画面");
      await pickTool(tool);
      const draw=page.locator(".review-hit-surface");
      if(kind==="point") await draw.click();
      if(kind==="stroke"){
        const bounds=await draw.boundingBox();
        await draw.click({position:{x:20,y:20}});
        await draw.click({position:{x:bounds.width*.7,y:bounds.height*.7}});
      }
      if(kind!=="frame") await page.getByLabel("元素名称").fill(tool);
      await page.getByLabel("希望 AI 重点分析什么？").fill("分析"+kind);
      await pickTool("保存标注");
      await page.getByText("标注已保存",{exact:true}).waitFor();
    }
    await page.reload({waitUntil:"domcontentloaded"});
    await page.locator(".review-mark-arrow").waitFor();
    const focusMarks=(await call("listScenes",{project_id:id})).scenes.find(s=>s.id===portraitScene).marks;
    assert.deepEqual(focusMarks.slice(1).map(m=>m.source_mark.drawing.kind),["point","stroke","frame"]);
    await page.locator(".review-time-marker").first().click();
    await page.locator(".focus-row[data-current=true]").first().waitFor();
    const {id:run_id}=await call("createRun",{project_id:id});
    const context=await call("getRunFocus",{run_id,scene_id:scenes.find(s=>s.id===portraitScene).slug});
    assert.deepEqual(context.reference_clip.marks.map(m=>m.source_mark),focusMarks.map(m=>m.source_mark));
    await page.reload({waitUntil:"domcontentloaded"});
    const picker=page.getByLabel("当前审片执行单");
    await picker.selectOption(String(run_id));
    await page.getByText("审片与批注（尚未交付媒体）",{exact:true}).click();
    await page.getByTestId("review-workspace-"+run_id).waitFor();
    await picker.selectOption("");
    await page.getByLabel("参考视频预览").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("run"),null);
    await page.goto(base+"/?module=projects&project="+id);
    const map=page.getByRole("region",{name:"逆向资料包思维导图"});
    await map.getByRole("button",{name:"逆向资料导图"}).click();
    await map.getByRole("button",{name:/标注证据/}).click();
    await map.getByText("分析要求　分析stroke").waitFor();
    await map.getByRole("button",{name:/验证记录/}).click();
    await map.getByText(/尚无验证记录/).waitFor();
    await map.getByRole("button",{name:"导出 Skill"}).click();
    await page.getByText("导出选项",{exact:true}).click();
    assert.equal(await page.getByLabel("Skill 名称").inputValue(),"director-visual-"+id);
    await page.getByRole("dialog",{name:"导出 Skill"}).getByRole("button",{name:"关闭"}).click();
    await page.goto(base+"/?module=projects");
    await page.getByRole("button",{name:"＋ 新建项目"}).click();
    await page.getByRole("radio",{name:"视频逆向工程"}).check();
    await page.getByLabel("新项目名称").fill("无执行单的参考工程");
    await page.getByRole("button",{name:"创建并进入逆向工程"}).click();
    await page.getByRole("button",{name:"选择参考视频",exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("module"),"runs");
    assert.equal(await page.locator(".runs-project-picker option:checked").textContent(),"无执行单的参考工程");
    const production=(await call("createProject",{name:"普通制作界面",goal:"检查编辑器",script:"原文"})).id;
    await page.goto(base+"/?module=projects&project="+production);
    await page.locator(".script-direction-graph").waitFor();
    assert.equal(await page.locator(".reverse-map").count(),0);
    await page.locator(".text-editor-assist .skill-picker").first().waitFor();
    await page.getByRole("link",{name:"视觉规划",exact:true}).click();
    await page.getByRole("button",{name:"＋ 新增场景",exact:true}).click();
    await page.locator(".scene-properties").waitFor();
    await page.locator(".scene-copy .skill-picker").waitFor();
    await page.setViewportSize({width:1560,height:1100});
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
