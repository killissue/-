import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { directorCall } from "../../../scripts/67js.mjs";
import { appRoot } from "../render-tools.mjs";

const folder = process.argv[2];
const match = /^flexible-run-([1-9]\d*)-[a-f0-9]{8}$/.exec(folder ?? "");
if (!match || !Number.isSafeInteger(Number(match[1]))) throw new Error("Pass the flexible motion delivery folder name");
const runId = Number(match[1]);
const directory = resolve(appRoot, process.env.DIRECTOR_DELIVERABLES_DIR ?? "deliverables", folder);
const base = process.env.DIRECTOR_URL ?? "http://127.0.0.1:18735";
const call = (action, args) => directorCall(action, args, base);
const ref = file => `deliverables/${folder}/${file}`;
const videoRef = ref("flexible-motion.mp4");
const revision = await readFile(resolve(directory, "revision.json"), "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return null;
  throw error;
});
const { runs } = await call("listRuns", { run_id: runId });
const run = runs[0];
assert.ok(run?.id === runId && run.status === "running" && run.steps.find(step => step.key === (revision?.compose_key ?? "compose"))?.status === "completed");
const verification = JSON.parse(await readFile(resolve(directory, "media-verification.json"), "utf8"));
assert.equal(verification.full_decode, "passed");
const update = (status, note, evidence) => call("updateRunStep", {
  run_id: runId, key: revision?.review_key ?? "review", status, note, ...(evidence ? { evidence: ref(evidence) } : {}),
});

await update("running", "采用经验 #7 将新 MP4 批次挂入导演台，以真实审片页检查播放、拖帧、逐帧和批注入口。");
let browser;
try {
  let batchId = run.batches.find(batch => batch.outputs.some(output => output.ref === videoRef))?.id;
  if (!batchId) {
    const covers = revision ? revision.scene_ranges.map(scene => scene.id) : ["jelly", "tentacle", "ribbon"];
    const combinesExisting = revision?.render_scope === "affected-scenes";
    const { batch_id } = await call("addRunBatch", {
      run_id: runId, covers, full_timeline: true,
      ...(revision ? { expected_previous_batch_id: revision.previous_batch_id, response_versions: revision.response_versions,
        responds_to: Object.keys(revision.response_versions).map(Number) } : {}),
      note: combinesExisting ? `重渲${revision.scene_ranges.map(scene => scene.title).join("、")}，复用上一批 ${revision.reused_frames} 帧。` : "三段柔性动画 · 9 秒 · 1080p30。Three.js 制作形变及材质，Remotion 合成画面和中文字幕。",
      checks: [
        { check: "成片规格与解码", result: "pass", note: "H.264，1920×1080，30 fps，270 帧，9 秒，完整解码。", evidence: ref("media-verification.json") },
        { check: "帧序与可复现性", result: "pass", note: combinesExisting ? "复用帧的 SHA-256 与上一批一致，新渲关键帧通过反向复渲染核对。" : "270 张 PNG 帧齐全，关键帧重复渲染像素一致。", evidence: ref("frame-verification.json") },
        { check: "动作与节奏", result: "manual", note: "请在审片窗判断形变幅度和节奏是否符合预期。" },
      ],
      outputs: [
        ["柔性动画 · 果冻、触手与丝带", "flexible-motion.mp4"],
        ["场景源码", "source/scene.mjs"], ["合成源码", "source/composition.jsx"],
        ["成片检查", "media-verification.json"], ["帧序和复现检查", "frame-verification.json"],
        ["丝带配方参数", "source/ribbon.json"],
        ...(revision ? [["返工范围和要求版本", "revision.json"]] : []),
      ].map(([label, file]) => ({ label, ref: ref(file) })),
    });
    batchId = batch_id;
  }
  const annotations = await call("listAnnotations", { run_id: runId });
  browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1560, height: 1050 } });
  const readActions = new Set(["getPreferences", "listRuns", "listProjects", "listAnnotations", "listCapabilities",
    "getIndex", "getProject", "listProjectAddresses", "listReceipts", "listRecipes3d", "listLessons"]);
  const writes = [];
  await context.route("**/actions", async route => {
    const request = route.request();
    const action = request.method() === "POST" ? request.postDataJSON().action : "";
    if (action === "seedPresets") return route.fulfill({ json: { ok: true, data: { seeded: false }, invalidated: false } });
    if (readActions.has(action)) return route.continue();
    writes.push(action);
    return route.abort();
  });
  const partial = await context.request.get(`${base}/${videoRef}`, { headers: { Range: "bytes=0-1023" } });
  assert.equal(partial.status(), 206);
  assert.equal((await partial.body()).length, 1024);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
  const review = page.getByTestId(`review-workspace-${runId}`);
  const video = review.locator("video").first();
  const frame = review.getByRole("spinbutton", { name: `执行单${runId}当前帧` });
  const picker = review.getByRole("combobox", { name: `执行单${runId}预览产物` });
  await picker.selectOption(`${batchId}:${videoRef}`);
  await page.waitForFunction(ref => {
    const media = document.querySelector("video");
    return media?.currentSrc.endsWith(ref) && media.readyState >= 2;
  }, videoRef, { timeout: 15_000 });
  assert.deepEqual(await video.evaluate(media => [media.duration, media.videoWidth, media.videoHeight]), [9, 1920, 1080]);
  await frame.fill("0");
  await review.getByRole("button", { name: "播放预览", exact: true }).click();
  await page.waitForFunction(() => {
    const media = document.querySelector("video");
    return media && !media.paused && media.currentTime > .1;
  });
  await review.getByRole("button", { name: "暂停预览", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("video")?.paused);

  const ruler = review.getByRole("slider", { name: "审片播放头" });
  await ruler.scrollIntoViewIfNeeded();
  const bounds = await ruler.boundingBox();
  assert.ok(bounds && bounds.width > 270);
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width * .17, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 5 / 6, y, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => Math.abs(document.querySelector("video")?.currentTime - 7.5) < .02);
  assert.equal(await frame.inputValue(), "225");
  await review.getByRole("button", { name: "前进一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "226");
  await review.getByRole("button", { name: "后退一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "225");

  await review.getByRole("button", { name: "当前帧批注", exact: true }).click();
  const editor = review.getByRole("textbox", { name: `执行单${runId}画面批注内容` });
  await editor.waitFor();
  assert.equal(await editor.evaluate(element => element === document.activeElement), true);
  await review.getByRole("button", { name: "取消批注", exact: true }).click();
  await editor.waitFor({ state: "detached" });
  if (revision) {
    const anchor = annotations.annotations.find(annotation => revision.response_versions[annotation.id] && annotation.anchor)?.anchor;
    if (anchor) {
      await frame.fill(String(anchor.frame));
      await review.getByRole("button", { name: "双画面对照", exact: true }).click();
      await page.waitForFunction(time => {
        const videos = [...document.querySelectorAll(".review-viewers video")];
        return videos.length === 2 && videos.every(video => video.readyState >= 2 && Math.abs(video.currentTime - time) < .025);
      }, anchor.frame / 30, { timeout: 15_000 });
    }
  }
  assert.deepEqual(await call("listAnnotations", { run_id: runId }), annotations);
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, []);

  await writeFile(resolve(directory, "director-review.json"), JSON.stringify({
    runId, batchId, tested_at: new Date().toISOString(), duration: 9, dimensions: [1920, 1080],
    checks: ["range-206", "play", "pause", "drag-to-frame-225", "single-frame-step", "annotation-draft-focus"],
  }, null, 2) + "\n", { flag: "wx" });
  await update("completed", "该批次已在真实审片页验证播放、暂停、拖到第 225 帧、双向逐帧和打开批注编辑器。", "director-review.json");
  console.log(`${base}/?module=runs&run=${runId}`);
} catch (error) {
  await update("failed", error.message.slice(0, 1900)).catch(console.error);
  throw error;
} finally {
  await browser?.close();
}
