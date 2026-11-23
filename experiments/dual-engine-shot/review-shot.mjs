import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { directorCall } from "../../scripts/67js.mjs";
import { appRoot } from "./render-tools.mjs";

const runId = Number(process.argv[2]);
if (!Number.isSafeInteger(runId) || runId < 1) throw new Error("Pass the Director Desk run ID");
const base = "http://127.0.0.1:18735";
const { runs } = await directorCall("listRuns", { run_id: runId });
const run = runs[0];
const batchFor = name => run?.batches.findLast(batch => batch.outputs.some(output => output.ref.endsWith(`/${name}`)));
const dual = batchFor("dual.mp4");
const baseline = batchFor("baseline.mp4");
assert.ok(dual && baseline);
const asset = (batch, name) => batch.outputs.find(output => output.ref.endsWith(`/${name}`)).ref;
const videoRef = asset(dual, "dual.mp4");
assert.match(videoRef, /^deliverables\/orbit-run-[0-9]+-[a-f0-9]{8}\/dual\.mp4$/);
const directory = resolve(appRoot, videoRef, "..");
const before = await directorCall("listAnnotations", { run_id: runId });
const errors = [];
const unexpectedWrites = [];
const browser = await chromium.launch({ channel: "msedge" });
try {
  const context = await browser.newContext({ viewport: { width: 1560, height: 1050 } });
  const readActions = new Set(["getPreferences", "listRuns", "listProjects", "listAnnotations", "listCapabilities",
    "getIndex", "getProject", "listProjectAddresses", "listReceipts", "listRecipes3d", "listLessons"]);
  await context.route("**/actions", async route => {
    const request = route.request();
    const action = request.method() === "POST" ? request.postDataJSON().action : "";
    if (action === "seedPresets") return route.fulfill({ json: { ok: true, data: { seeded: false }, invalidated: false } });
    if (readActions.has(action)) return route.continue();
    unexpectedWrites.push(action);
    return route.abort();
  });
  const range = await context.request.get(`${base}/${videoRef}`, { headers: { Range: "bytes=0-1023" } });
  assert.equal(range.status(), 206);
  assert.equal((await range.body()).length, 1024);
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
  const review = page.getByTestId(`review-workspace-${runId}`);
  const picker = review.getByRole("combobox", { name: `执行单${runId}预览产物` });
  const video = review.locator("video").first();
  const frame = review.getByRole("spinbutton", { name: `执行单${runId}当前帧` });
  async function select(batch, name) {
    const ref = asset(batch, name);
    await picker.selectOption(`${batch.id}:${ref}`);
    await page.waitForFunction(ref => {
      const media = document.querySelector("video");
      return media?.currentSrc.endsWith(ref) && media.readyState >= 2;
    }, ref);
    assert.deepEqual(await video.evaluate(media => [media.duration, media.videoWidth, media.videoHeight]), [5, 1920, 1080]);
  }
  await select(baseline, "baseline.mp4");
  await select(dual, "dual.mp4");
  await frame.fill("0");
  await review.getByRole("button", { name: "播放预览", exact: true }).click();
  await page.waitForFunction(() => {
    const media = document.querySelector("video");
    return media && !media.paused && media.currentTime > 0.1;
  });
  await review.getByRole("button", { name: "暂停预览", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("video")?.paused);
  await frame.fill("90");
  await page.waitForFunction(() => Math.abs(document.querySelector("video")?.currentTime - 3) < 0.02);
  await review.getByRole("button", { name: "前进一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "91");
  await review.getByRole("button", { name: "后退一帧", exact: true }).click();
  assert.equal(await frame.inputValue(), "90");
  await review.getByRole("button", { name: "当前帧批注", exact: true }).click();
  const textbox = review.getByRole("textbox", { name: `执行单${runId}画面批注内容` });
  await textbox.waitFor();
  assert.equal(await textbox.evaluate(input => input === document.activeElement), true);
  await review.screenshot({ path: resolve(directory, "director-review.png") });
  await review.getByRole("button", { name: "取消批注", exact: true }).click();
  assert.equal(await textbox.count(), 0);
  assert.deepEqual(await directorCall("listAnnotations", { run_id: runId }), before);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpectedWrites, []);
  const report = {
    run_id: runId, checked_at: new Date().toISOString(), passed: true, duration_seconds: 5, frame: 90,
    checks: ["range-206", "fallback-playable", "dual-play-and-pause", "seek-3-seconds", "single-frame-step",
      "annotation-draft-focus", "annotations-unchanged"],
  };
  const target = resolve(directory, "director-review.json");
  await writeFile(target, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(target);
} finally {
  await browser.close();
}
