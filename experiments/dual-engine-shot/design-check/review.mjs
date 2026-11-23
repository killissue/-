import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { directorCall as call } from "../../../scripts/67js.mjs";
import { appRoot } from "../render-tools.mjs";

const folder = process.argv[2];
const match = /^design-check-run-([1-9]\d*)-[a-f0-9]{8}$/.exec(folder ?? "");
assert.ok(match, "Pass the design review delivery folder name");
const runId = Number(match[1]);
const directory = resolve(appRoot, "deliverables", folder);
const ref = file => `deliverables/${folder}/${file}`;
const { runs: [run] } = await call("listRuns", { run_id: runId });
assert.ok(["art", "technical", "editorial"].every(key => run.steps.some(step => step.key === key && step.status === "completed")));
const visual = JSON.parse(await readFile(resolve(directory, "visual-assessment.json"), "utf8"));
const variants = [
  { id: "technical", label: "A · 技术演示", note: visual.technical },
  { id: "editorial", label: "B · 品牌片头", note: visual.editorial },
];
const update = (status, note, evidence) => call("updateRunStep", {
  run_id: runId, key: "review", status, note, ...(evidence ? { evidence: ref(evidence) } : {}),
});
await update("running", "交付两版独立批次，用同一帧核对画面，并在导演台实测播放与批注入口。");
let browser;
try {
  for (const variant of variants) {
    const video = `${variant.id}.mp4`;
    const verification = `${variant.id}-verification.json`;
    variant.video = ref(video);
    const prior = run.batches.find(batch => batch.outputs.some(output => output.ref === variant.video));
    if (prior) { variant.batchId = prior.id; continue; }
    const { batch_id } = await call("addRunBatch", {
      run_id: runId, covers: ["ribbon"], note: variant.note,
      outputs: [[variant.label, video], ["设计命题及共同输入", "design-brief.json"], ["媒体验证", verification], ["AI 设计复盘", "visual-assessment.json"]]
        .map(([label, file]) => ({ label, ref: ref(file) })),
      checks: [
        { check: "同源帧与时间基准", result: "pass", note: "使用同一组经过 SHA-256 核对的原版丝带帧，共 90 帧。", evidence: ref("design-brief.json") },
        { check: "媒体可解码", result: "pass", note: "1920×1080、30 fps、3 秒，H.264 完整解码。", evidence: ref(verification) },
        { check: "构图与表达", result: "manual", note: "请同帧观察主体、文字和背景的阅读顺序。", evidence: ref("visual-assessment.json") },
      ],
    });
    variant.batchId = batch_id;
  }
  const base = "http://127.0.0.1:18735";
  browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1560, height: 1080 } });
  const writes = [];
  const reads = new Set(["getPreferences", "listRuns", "listProjects", "listAnnotations", "listCapabilities", "getIndex", "getProject", "listProjectAddresses", "listReceipts", "listRecipes3d", "listLessons"]);
  await context.route("**/actions", async route => {
    const action = route.request().postDataJSON()?.action;
    if (action === "seedPresets") return route.fulfill({ json: { ok: true, data: { seeded: false }, invalidated: false } });
    if (reads.has(action)) return route.continue();
    writes.push(action);
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
  const review = page.getByTestId(`review-workspace-${runId}`);
  const picker = review.getByRole("combobox", { name: `执行单${runId}预览产物` });
  const frame = review.getByRole("spinbutton", { name: `执行单${runId}当前帧` });
  for (const variant of variants) {
    const response = await context.request.get(`${base}/${variant.video}`, { headers: { Range: "bytes=0-1023" } });
    assert.equal(response.status(), 206);
    await picker.selectOption(`${variant.batchId}:${variant.video}`);
    await page.waitForFunction(ref => {
      const video = document.querySelector(".review-viewers video");
      return video?.currentSrc.endsWith(ref) && video.readyState >= 2 && video.duration === 3;
    }, variant.video);
    await frame.fill("180");
    await review.getByRole("button", { name: "播放预览", exact: true }).click();
    await page.waitForFunction(() => {
      const video = document.querySelector(".review-viewers video");
      return video && !video.paused && video.currentTime > .12;
    });
    await review.getByRole("button", { name: "暂停预览", exact: true }).click();
  }
  await picker.selectOption(`${variants[0].batchId}:${variants[0].video}`);
  const ruler = review.getByRole("slider", { name: "审片播放头" });
  await ruler.scrollIntoViewIfNeeded();
  const bounds = await ruler.boundingBox();
  assert.ok(bounds && bounds.width > 270);
  await page.mouse.move(bounds.x + bounds.width * (193 / 270), bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * (225 / 270), bounds.y + bounds.height / 2, { steps: 6 });
  await page.mouse.up();
  assert.equal(await frame.inputValue(), "225");
  await review.getByRole("button", { name: "双画面对照", exact: true }).click();
  await page.waitForFunction(() => {
    const videos = Array.from(document.querySelectorAll(".review-viewers video"));
    return videos.length === 2 && videos.every(video => video.readyState >= 2 && Math.abs(video.currentTime - 1.5) < .025);
  });
  await review.getByRole("button", { name: "前进一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "226");
  await review.getByRole("button", { name: "后退一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "225");
  await review.getByRole("button", { name: "当前帧批注", exact: true }).click();
  await review.getByRole("textbox", { name: `执行单${runId}画面批注内容` }).waitFor();
  await review.getByRole("button", { name: "取消批注", exact: true }).click();
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, []);
  await writeFile(resolve(directory, "director-review.json"), JSON.stringify({ run_id: runId, compared_at: 225,
    batch_ids: variants.map(variant => variant.batchId), checks: ["range", "play/pause", "scrub", "same-frame-compare", "frame-step", "annotation-editor"] }, null, 2) + "\n", { flag: "wx" });
  await update("completed", "A/B 已在全片第 225 帧完成同帧对照，播放、暂停、拖帧、逐帧与批注入口均通过。", "director-review.json");
  console.log(`${base}/?module=runs&run=${runId}`);
} catch (error) {
  await update("failed", error.message.slice(0, 1900)).catch(console.error);
  throw error;
} finally {
  await browser?.close();
}
