import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { resolve } from "node:path";

export async function checkWorkspaceTransitions(browser, base, call, fixture) {
  const { id: project } = await call("createProject", { name: "工作台过渡验收", goal: "", script: "验证画面和声音。" });
  const frames = { project_id: project, dur_frames: 120, intent: "过渡验收", style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
  for (let index = 0; index < 10; index++) {
    await call("upsertScene", { ...frames, slug: `transition-${index}`, title: `过渡场景 ${index + 1}` });
  }
  const { id: run } = await call("createRun", { project_id: project });
  await call("claimRun", { id: run, claimed_by: "工作台过渡验收" });
  await call("startRun", { id: run });
  const ref = "deliverables/workspace-transitions.webm";
  copyFileSync(resolve("tests/fixtures/review-sample.webm"), resolve(fixture, ref));
  await call("addRunBatch", { run_id: run, outputs: [{ ref, label: "声画切换" }] });

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: "no-preference" });
  try {
    const page = await desktop.newPage();
    await page.goto(`${base}/?module=runs&run=${run}`);
    const review = page.getByTestId(`review-workspace-${run}`);
    const audio = review.getByRole("button", { name: "音频", exact: true });
    const picture = review.getByRole("button", { name: "画面", exact: true });
    const library = review.getByRole("button", { name: "批次与素材", exact: true });
    const inspector = review.getByRole("button", { name: "批注面板", exact: true });
    const timeline = review.locator(".review-timeline-scroll");
    const ruler = review.getByRole("slider", { name: "审片播放头" });
    const frame = review.getByRole("spinbutton", { name: `执行单${run}当前帧` });
    await frame.fill("36");
    for (let i = 0; i < 3; i++) await review.getByRole("button", { name: "放大时间轴" }).click();
    const measure = () => timeline.evaluate(port => {
      const ruler = port.querySelector(".review-ruler");
      const label = ruler.previousElementSibling.offsetWidth;
      const bounds = ruler.getBoundingClientRect();
      const left = port.getBoundingClientRect().left + port.clientLeft + label;
      const head = ruler.querySelector(".review-scrubber").getBoundingClientRect().left;
      return { head: Number(ruler.getAttribute("aria-valuenow")), edge: (left - bounds.left) / bounds.width,
        relative: (head - left) / (port.clientWidth - label) };
    });
    // First cover the offscreen-playhead case, including the change in track width.
    await timeline.evaluate(port => { port.scrollLeft = port.scrollWidth * .36; });
    const offscreen = await measure();
    assert.ok(offscreen.relative < 0);
    await audio.click();
    const after = await measure();
    assert.equal(after.head, offscreen.head);
    assert.ok(Math.abs(after.edge - offscreen.edge) < .004, "画面外的播放头不能把尺子拉回去");

    if (await library.getAttribute("aria-expanded") === "false") await library.click();
    if (await inspector.getAttribute("aria-expanded") === "false") await inspector.click();
    await picture.click();
    const pictureLibrary = await library.getAttribute("aria-expanded");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await audio.press("Enter");
    assert.equal(await library.getAttribute("aria-expanded"), "true");
    assert.equal(await inspector.getAttribute("aria-expanded"), "true");
    assert.equal(await review.locator(".review-audio-controls").evaluate(node => getComputedStyle(node).animationName), "none");
    await timeline.evaluate(port => { port.scrollLeft = 0; });
    const visible = await measure();
    assert.ok(visible.relative >= 0 && visible.relative <= 1);
    await picture.press("Enter");
    assert.equal(await library.getAttribute("aria-expanded"), pictureLibrary);
    assert.equal(await ruler.getAttribute("aria-valuenow"), String(visible.head));
    assert.ok(Math.abs((await measure()).relative - visible.relative) < .025, "可见播放头应留在尺子的同一位置附近");

    // Exercise a truly cold lazy import so the waiting and ready layouts can be compared.
    await page.goto(`${base}/?module=runs&project=${project}`);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const delayDesignChunk = async route => { await gate; await route.continue(); };
    const chunk = /\/assets\/DesignSpace-[^/]+\.js$/;
    await page.route(chunk, delayDesignChunk);
    try {
      await page.getByRole("button", { name: "设计画布", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "设计画布", exact: true });
      const loading = dialog.getByText("正在打开设计画布…", { exact: true });
      await loading.waitFor();
      const header = dialog.locator(":scope > header");
      const before = await header.boundingBox();
      release();
      await dialog.getByRole("group", { name: "设计空间视图", exact: true }).waitFor();
      const ready = await header.boundingBox();
      assert.ok(Math.abs(before.y - ready.y) <= 1 && Math.abs(before.height - ready.height) <= 1, "加载前后工具标题不能跳动");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    } finally { release(); await page.unroute(chunk, delayDesignChunk); }

    const tools = page.locator(".review-more-tools");
    if (!await tools.evaluate(node => node.open)) await tools.locator(":scope > summary").click();
    await tools.getByRole("button", { name: /^设计空间/ }).click();
    const design = page.getByRole("dialog", { name: "设计空间", exact: true });
    await design.getByRole("group", { name: "设计空间视图", exact: true }).waitFor();
    assert.equal(await design.getByRole("heading", { name: "设计空间", exact: true }).count(), 1);
    assert.equal(await design.locator(".cds-header h2").count(), 0);
    await page.keyboard.press("Escape");
    await design.waitFor({ state: "hidden" });
    await page.goto(`${base}/?module=design&project=${project}`);
    await page.locator(".cds-header").getByRole("heading", { name: "设计空间", exact: true }).waitFor();
    const views = page.getByRole("group", { name: "设计空间视图", exact: true });
    for (const name of ["设计画布", "方案与规则", "3D 影棚"]) {
      await views.getByRole("button", { name, exact: true }).waitFor();
    }
  } finally { await desktop.close(); }

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await phone.newPage();
    await page.goto(`${base}/?module=plan&project=${project}#plan-transitions`);
    const source = page.getByRole("button", { name: "转场", exact: true });
    await page.waitForFunction(() => document.querySelector("#plan-transitions:enabled"));
    await source.scrollIntoViewIfNeeded();
    const touch = await phone.newCDPSession(page);
    const point = async locator => {
      const box = await locator.boundingBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const send = (type, point) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
    const start = await point(source);
    await send("touchStart", start);
    await send("touchMove", { ...start, x: start.x + 14 });
    await page.locator(".scene-transition-ghost:not(.scene-guide-ghost)").waitFor();
    const oldScroll = await page.evaluate(() => scrollY);
    await send("touchMove", {x: 383, y: 827});
    await page.waitForFunction(scroll => scrollY > scroll + 80, oldScroll);
    const ghost = await page.locator(".scene-transition-ghost:not(.scene-guide-ghost)").boundingBox();
    assert.ok(ghost.x + ghost.width <= 390 && ghost.y + ghost.height <= 844, "触屏拖动预览必须留在屏幕内");
    await send("touchCancel");
    assert.equal((await call("listSceneTransitions", { project_id: project })).placements.length, 0);
    await source.scrollIntoViewIfNeeded();
    const origin = await point(source);
    await send("touchStart", origin);
    await send("touchMove", { ...origin, x: origin.x + 14 });
    const target = page.locator("[data-scene-transition-slot]").first();
    await target.scrollIntoViewIfNeeded();
    await send("touchMove", await point(target));
    await page.locator("[data-scene-transition-slot][data-target=true]").first().waitFor();
    await send("touchEnd");
    await target.locator("[data-motion-drop]").waitFor();
    assert.equal((await call("listSceneTransitions", { project_id: project })).placements.length, 1);

    const guideId = "scene/action-timing";
    await page.locator("#plan-guides > summary").tap();
    await page.locator("#plan-guides").getByRole("textbox", { name: "搜索场景参考指南" }).fill(guideId);
    const guide = page.locator(`[data-guide-index="${guideId}"]`).getByRole("button", { name: /^挂载指南 / });
    await guide.scrollIntoViewIfNeeded();
    const guideStart = await point(guide);
    await send("touchStart", guideStart);
    await send("touchMove", { ...guideStart, x: guideStart.x + 12 });
    const card = page.locator(".plan-scene-card").first();
    const summary = card.locator(":scope > summary");
    await summary.scrollIntoViewIfNeeded();
    await send("touchMove", await point(summary));
    await page.waitForFunction(() => document.querySelector(".plan-scene-card")?.getAttribute("data-guide-drop") === "hover");
    await send("touchEnd");
    await card.locator(":scope > summary").getByText(/1 篇指南/).waitFor();
    await page.locator(".plan-scene-card[data-guide-saved]").first().waitFor();
    assert.equal((await call("listScenes", { project_id: project })).scenes[0].guides[0].id, guideId);
  } finally { await phone.close(); }
}
