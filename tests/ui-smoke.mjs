// 界面冒烟测试：在隔离的数据目录和端口上启动导演台，用真实浏览器打开新面板，
// 确认页面能渲染、没有未捕获的脚本错误、组件调用动作时没有参数校验错误。
// 用法：node tests/ui-smoke.mjs（需要先 npm run build；使用本机 Edge）。开发验证.cmd 会在构建后自动运行。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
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

  await step("默认项目入口、导航顺序与文稿风格", async () => {
    const navigation = page.getByRole("navigation", { name: "导演台模块" });
    for (const width of [1560, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "创作项目", exact: true }).waitFor();
      await page.waitForURL(/module=projects/);
      if (width === 390) await navigation.getByRole("button", { name: "导航", exact: true }).click();
      await navigation.locator(".app-nav-item").first().waitFor();
      assert.deepEqual(await navigation.locator(".app-nav-label").allTextContents(), ["项目", "工作台", "设置"]);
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
    await page.getByRole("textbox", { name: "新项目名称" }).fill("无预设文稿验证");
    await createProject.click();
    await page.waitForURL(/project=\d+/);
    const plainId = Number(new URL(page.url()).searchParams.get("project"));
    const plain = await call("getProject", { id: plainId });
    assert.equal(plain.project.script_style, undefined);
    assert.equal(plain.versions[0].version_no, 1);
    await page.setViewportSize({ width: 1560, height: 1100 });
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
        has: page.locator(".motion-resource-title").filter({ hasText: "折门收势" }),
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
  });
  await step("执行模式与意图面板", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    await page.locator(`#run-card-${runId}`).first().waitFor();
    const control = page.getByRole("button", { name: "执行控制", exact: true });
    const dialog = page.getByRole("dialog", { name: "执行控制" });
    await control.click();
    await dialog.getByText(/执行模式：/).first().waitFor();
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
    const download = page.locator(".workbench-topbar").getByRole("link", { name: "导出视频", exact: true });
    await download.waitFor();
    if (!(await download.getAttribute("href")).endsWith("/preview.mp4") || await download.getAttribute("download") === null) throw new Error("右上角导出应下载当前成片");
    const panel = page.getByRole("region", { name: "参考对照" });
    if (await panel.count()) throw new Error("参考对照在审片打开时应默认收起");
    await page.getByText("工具与资料", { exact: false }).first().click();
    const trigger = page.getByRole("button", { name: "参考对照", exact: true });
    await trigger.click();
    await panel.getByText("参考动作对照", { exact: true }).waitFor();
    await panel.getByText("音乐节拍参考", { exact: true }).waitFor();
    await trigger.click();
    await panel.waitFor({ state: "hidden" });
    await page.goto(`${base}/?module=runs&run=${runId}&motion=1`, { waitUntil: "domcontentloaded" });
    await panel.locator("details[open]").getByText("参考动作对照", { exact: true }).waitFor();
  });

  await step("出片规格独立于冻结时间轴", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const profile = page.locator(".review-export-profile");
    await profile.getByText("出片规格", { exact: true }).click();
    await profile.getByText(/30 fps · 90 帧 · 3 秒/).waitFor();
    await profile.getByRole("combobox", { name: "出片帧率", exact: true }).selectOption("60");
    await profile.getByRole("combobox", { name: "出片画幅", exact: true }).selectOption("vertical");
    await profile.getByText(/1080 × 1920 · 60 fps · 180 帧 · 3 秒/).waitFor();
    const scene = (await call("getRunBrief", { run_id: runId, scene_id: "image" })).scene;
    assert.equal(scene.fps, 30);
    assert.equal(scene.plan.dur, 60);
    assert.equal(await profile.getByRole("button", { name: "复制给 Agent" }).isEnabled(), true);
  });

  await step("批注跟随缩放时间轴、同帧轮换和设计空间恢复", async () => {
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

    await review.locator(".review-more-tools summary").click();
    const openDesign = review.getByRole("button", { name: /^设计空间/ });
    const dialog = page.getByRole("dialog", { name: "设计空间", exact: true });
    const options = dialog.getByRole("button", { name: "方案与规则", exact: true });
    await openDesign.click();
    await options.click();
    await dialog.getByRole("button", { name: "下一段", exact: true }).click();
    const section = dialog.locator(".cds-stage").getByRole("heading", { name: "落款", exact: true });
    await section.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await frame.inputValue(), String(anchorFrame));
    assert.equal(await noteButton(notes[0]).getAttribute("aria-pressed"), "true");
    await openDesign.press("Enter");
    await section.waitFor();
    assert.equal(await options.getAttribute("aria-pressed"), "true");
    await page.goto(`${base}/?module=design&project=${projectId}&designView=sketch`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "草图画布", exact: true, pressed: true }).waitFor();
    await page.goto(`${base}/?module=design&project=${projectId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "方案与规则", exact: true, pressed: true }).waitFor();
  });
  await step("审片批注引用设计资源、打开资料卡并保留历史引用", async () => {
    await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
    const review = page.getByTestId(`review-workspace-${runId}`);
    const thread = review.getByTestId("review-thread");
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
    await search.fill("mark-design-motion");
    await draft.getByRole("checkbox", { name: /标志设计 · 关键帧与声音/ }).check();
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
    assert.deepEqual(note.design_resources.map(item => item.id), ["mark-design-motion"]);
    assert.deepEqual(note.comments[0].design_resources.map(item => item.id), ["public-sign-figure", "mark-design-motion"]);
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
        attribution: "", inputs: "", outputs: "", interfaces: [], checks: [], triggers: [], status: "registered-manual", notes: "" });
    }
    await call("updateRunStep", { run_id: mapRunId, key: "animate", status: "running", note: "已实际调用",
      usage: [{ slug: "map-skill", kind: "skill" }, { slug: "map-render", kind: "capability" }] });
    const activeNode = map.locator('[data-goal="animate"] > button');
    await activeNode.locator('[data-kind="skill"]').getByText("图表叙事").waitFor({ timeout: 18_000 });
    await activeNode.locator('[data-kind="capability"]').getByText("本地渲染").waitFor();
    await detail.getByText("map-skill · v1", { exact: false }).waitFor();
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
    const menus = page.getByRole("group", { name: "能力中心视图" });
    const skills = menus.getByRole("button", { name: "Skill", exact: true });
    const registry = menus.getByRole("button", { name: "能力登记", exact: true });
    const registryRecords = page.getByRole("region", { name: "能力登记记录", exact: true });
    const skillRecords = page.getByRole("region", { name: "Skill 记录", exact: true });
    const faceName = "提供 Skill 接口的工具";
    await registryRecords.getByText("普通命令行工具验证", { exact: true }).waitFor();
    const faceCard = registryRecords.locator(".space-y-3 > div").filter({ has: page.getByText(faceName, { exact: true }) });
    await faceCard.getByRole("button", { name: "编辑", exact: true }).click();
    const registryName = registryRecords.getByRole("textbox", { name: "能力名称", exact: true });
    await registryName.fill("普通能力的未保存草稿");
    await skills.click();
    assert.equal(await skills.getAttribute("aria-pressed"), "true");
    for (const name of ["独立 Skill 验证", "Skill 包验证"]) {
      await skillRecords.getByText(name, { exact: true }).waitFor();
    }
    assert.equal(await skillRecords.getByText(faceName, { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByText("普通命令行工具验证", { exact: true }).count(), 0);
    assert.equal(await skillRecords.getByRole("textbox", { name: "能力名称", exact: true }).count(), 0);
    const search = skillRecords.getByRole("textbox", { name: "按关键词搜索能力" });
    await search.fill("verify-cap-face");
    await skillRecords.getByText("没有匹配的 Skill 记录。", { exact: true }).waitFor();
    await registry.click();
    assert.equal(await registryName.inputValue(), "普通能力的未保存草稿");
    assert.equal(await registryRecords.getByRole("textbox", { name: "按关键词搜索能力" }).inputValue(), "");
    await registryRecords.getByText(faceName, { exact: true }).waitFor();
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
      assert.deepEqual(calls[0].skill_slugs, ["verify-cap-skill", "verify-cap-pack"]);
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

  await step("视觉规划的 Skill 随场景进任务包", async () => {
    const { id } = await call("createProject", { name: "视觉规划 Skill 验证", goal: "保留场景技能引用", script: "" });
    await page.goto(`${base}/?module=plan`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("规划所属项目").selectOption(String(id));
    await page.getByRole("button", { name: /新增场景/ }).click();
    await page.getByRole("textbox", { name: "场景标题", exact: true }).fill("开场测试 Skill");
    await page.getByRole("textbox", { name: "场景表达意图（why）", exact: true }).fill("用固定机位检查形体。");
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
    await page.getByRole("button", { name: "编辑", exact: true }).first().click();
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

  if (problems.length) throw new Error(problems.join("\n"));
  console.log(`界面冒烟通过：${checked.join("、")}`);
} catch (error) {
  console.error(`界面冒烟失败（已通过：${checked.join("、") || "无"}）\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  service.kill();
}
