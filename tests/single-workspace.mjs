import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// This checks the actual review page without creating annotations or changing preferences.
// The application's legacy seedPresets bootstrap is intercepted locally, never sent.
const usage = "Usage: node tests/single-workspace.mjs <run-id>\nOr set DIRECTOR_REVIEW_RUN_ID. Uses only http://127.0.0.1:18735 and this app's Playwright dependency.";
const argv = process.argv.slice(2);
if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
  console.log(usage);
  process.exit(0);
}
const rawId = argv[0] ?? process.env.DIRECTOR_REVIEW_RUN_ID;
assert.ok(argv.length <= 1 && /^\d+$/.test(rawId ?? ""), usage);
const runId = Number(rawId);
assert.ok(Number.isSafeInteger(runId) && runId > 0, usage);
const base = "http://127.0.0.1:18735";
const root = fileURLToPath(new URL("..", import.meta.url));
const output = resolve(root, "docs/verification/single-workspace", `run-${runId}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
await mkdir(output, { recursive: true });
const digest = value => createHash("sha256").update(value).digest("hex");
const readableActions = new Set([
  "getPreferences", "getIndex", "getProject", "listProjects", "listRuns", "listAnnotations",
  "listCapabilities", "listLessons", "listReceipts", "listRecipes3d", "listDesignSystems", "listGuides", "listProjectAddresses",
]);
const report = {
  started_at: new Date().toISOString(), base, run_id: runId, read_only: true,
  checks: [], page_errors: [], blocked_requests: [], intercepted_bootstrap_actions: [],
  screenshots: {}, passed: false,
};
let browser;
let page;
let annotationsBefore;
let preferencesBefore;
let failure;

async function check(name, operation) {
  const result = { name, passed: false };
  report.checks.push(result);
  const value = await operation();
  result.passed = true;
  return value;
}
async function waitFor(predicate, description, timeout = 15000) {
  const began = Date.now();
  while (Date.now() - began < timeout) {
    if (await predicate()) return;
    await new Promise(done => setTimeout(done, 80));
  }
  throw new Error(`Timed out: ${description}`);
}
async function call(action, args = {}) {
  assert.ok(readableActions.has(action), `Read-only checker cannot call ${action}`);
  const response = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args }), signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  assert.ok(response.ok && result.ok, `${action}: ${JSON.stringify(result)}`);
  return result.data;
}
function deliveryUrl(ref) {
  const url = new URL(ref.startsWith("/") ? ref : `/${ref}`, base);
  assert.equal(url.origin, base, "Delivery must be served by this director app");
  assert.ok(url.pathname.startsWith("/deliverables/"), `Unsupported delivery path: ${ref}`);
  return url.href;
}
async function readJson(ref) {
  const response = await fetch(deliveryUrl(ref), { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, `${ref} must be readable`);
  return response.json();
}

try {
  const health = await check("single director service", async () => {
    const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    const value = await response.json();
    assert.equal(value.appId, "director-desk-local");
    assert.equal(value.status, "ready");
    return value;
  });
  report.database = health.database;
  annotationsBefore = (await call("listAnnotations", { run_id: runId })).annotations;
  preferencesBefore = (await call("getPreferences")).preferences;
  const run = await check("review run has a frozen 900-frame timeline at 30 fps", async () => {
    const value = (await call("listRuns", { run_id: runId })).runs.find(item => item.id === runId);
    assert.ok(value, `Review run #${runId} must exist`);
    assert.ok(["claimed", "running"].includes(value.status), "Review run must permit new annotations");
    const pack = JSON.parse(value.task_pack_json);
    assert.equal(pack.fps, 30);
    assert.equal(pack.scenes.reduce((sum, scene) => sum + scene.dur, 0), 900);
    report.project_id = value.project_id;
    report.timeline = { fps: pack.fps, frames: 900 };
    return value;
  });
  const outputs = run.batches.flatMap(batch => batch.outputs.map(item => ({ ...item, batch_id: batch.id })));
  const videos = outputs.filter(item => /\.mp4$/i.test(item.ref));
  assert.equal(videos.length, 1, "Review run must contain exactly one MP4 batch output");
  const videoOutput = videos[0];
  const provenanceOutputs = outputs.filter(item => /(?:^|\/)provenance\.json$/i.test(item.ref));
  assert.equal(provenanceOutputs.length, 1, "Review run must contain its provenance.json batch output");
  const provenanceOutput = provenanceOutputs[0];
  assert.equal(provenanceOutput.batch_id, videoOutput.batch_id);
  const mediaReports = outputs.filter(item => /(?:^|\/)media-report\.json$/i.test(item.ref));
  assert.equal(mediaReports.length, 1, "Review run must retain its media-report.json output");
  await check("local MP4 matches its provenance hash and media report", async () => {
    const provenance = await readJson(provenanceOutput.ref);
    assert.equal(provenance.schema, "harness-director-review-v1");
    assert.equal(provenance.media_ref, videoOutput.ref);
    assert.equal(provenance.timing.fps, 30);
    assert.equal(provenance.timing.frames, 900);
    const media = provenance.production.data.media;
    assert.match(media.sha256, /^[a-f0-9]{64}$/i);
    assert.equal(media.duration, 30);
    assert.equal(media.width, 1920);
    assert.equal(media.height, 1080);
    const mediaReport = await readJson(mediaReports[0].ref);
    assert.equal(mediaReport.successful, true);
    assert.equal(mediaReport.sha256, media.sha256);
    assert.equal(mediaReport.frames, 900);
    assert.equal(mediaReport.duration, 30);
    assert.equal(mediaReport.fps, "30/1");
    assert.equal(mediaReport.full_decode_exit, 0);
    const response = await fetch(deliveryUrl(videoOutput.ref), { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^video\/mp4/);
    const bytes = Buffer.from(await response.arrayBuffer());
    const sha256 = digest(bytes);
    assert.equal(sha256, media.sha256);
    if (media.bytes !== undefined) assert.equal(bytes.length, media.bytes);
    const range = await fetch(deliveryUrl(videoOutput.ref), { headers: { Range: "bytes=0-1023" }, signal: AbortSignal.timeout(15000) });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 1024);
    assert.equal(range.headers.get("content-range"), `bytes 0-1023/${bytes.length}`);
    report.media = { ref: videoOutput.ref, batch_id: videoOutput.batch_id, sha256, bytes: bytes.length, provenance_ref: provenanceOutput.ref, media_report_ref: mediaReports[0].ref, source_production_id: provenance.production.id, source_revision: provenance.production.revision };
  });

  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1560, height: 1100 }, serviceWorkers: "block" });
  // Do not permit UI regressions to turn this verification into production writes.
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) {
      report.blocked_requests.push({ url: request.url(), method: request.method(), reason: "outside director origin" });
      return route.abort();
    }
    if (["GET", "HEAD"].includes(request.method())) return route.continue();
    if (request.method() === "POST" && ["/actions", "/api/actions"].includes(url.pathname)) {
      let body;
      try { body = request.postDataJSON(); } catch { /* Reject malformed writes below. */ }
      if (body?.action === "seedPresets") {
        report.intercepted_bootstrap_actions.push(body.action);
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { seeded: false }, invalidated: false }) });
      }
      if (readableActions.has(body?.action)) return route.continue();
      report.blocked_requests.push({ url: request.url(), method: request.method(), action: body?.action ?? null, reason: "not a read-only action" });
    } else report.blocked_requests.push({ url: request.url(), method: request.method(), reason: "write method" });
    return route.abort();
  });
  page = await context.newPage();
  page.on("pageerror", error => report.page_errors.push(error.message));
  await page.goto(`${base}/?module=runs&run=${runId}`, { waitUntil: "domcontentloaded" });
  const review = page.getByTestId(`review-workspace-${runId}`);
  await review.waitFor();
  const selection = review.getByRole("combobox", { name: `执行单${runId}预览产物`, exact: true });
  await selection.selectOption(`${videoOutput.batch_id}:${videoOutput.ref}`);
  const video = review.locator("video").first();
  const frame = review.getByRole("spinbutton", { name: `执行单${runId}当前帧`, exact: true });
  await check("native review player decodes 30-second 1080p media", async () => {
    await waitFor(() => video.evaluate(element => element.readyState >= 2), "video decode");
    const metadata = await video.evaluate(element => ({ duration: element.duration, width: element.videoWidth, height: element.videoHeight, current_src: element.currentSrc }));
    assert.ok(Math.abs(metadata.duration - 30) < 0.01);
    assert.equal(metadata.width, 1920);
    assert.equal(metadata.height, 1080);
    assert.equal(metadata.current_src, deliveryUrl(videoOutput.ref));
    await video.evaluate(element => { element.muted = true; });
    report.player = metadata;
  });
  await check("play and pause use the review controls", async () => {
    const before = Number(await frame.inputValue());
    await review.getByRole("button", { name: "播放预览", exact: true }).click();
    await waitFor(async () => Number(await frame.inputValue()) > before + 3, "playhead advances");
    await review.getByRole("button", { name: "暂停预览", exact: true }).click();
    await waitFor(() => video.evaluate(element => element.paused), "paused player");
    await new Promise(done => setTimeout(done, 100));
    const paused = await video.evaluate(element => element.currentTime);
    await new Promise(done => setTimeout(done, 200));
    assert.ok(Math.abs(await video.evaluate(element => element.currentTime) - paused) < 0.01);
    report.player.paused_at = paused;
  });
  await check("seek 17.3 seconds and move forward/back one frame", async () => {
    await frame.fill("519");
    await waitFor(async () => Math.abs(await video.evaluate(element => element.currentTime) - 17.3) < 0.02, "seek 17.3s");
    await review.getByRole("button", { name: "前进一帧", exact: true }).click();
    assert.equal(Number(await frame.inputValue()), 520);
    await waitFor(async () => Math.abs(await video.evaluate(element => element.currentTime) - 520 / 30) < 0.02, "forward one frame");
    await review.getByRole("button", { name: "后退一帧", exact: true }).click();
    assert.equal(Number(await frame.inputValue()), 519);
    await waitFor(async () => Math.abs(await video.evaluate(element => element.currentTime) - 17.3) < 0.02, "back one frame");
    report.player.seek_seconds = 17.3;
    report.player.frame = 519;
  });
  const textbox = review.getByRole("textbox", { name: `执行单${runId}画面批注内容`, exact: true });
  async function inspectDraft() {
    await textbox.waitFor();
    await waitFor(() => textbox.evaluate(element => document.activeElement === element), "annotation textbox focus");
    assert.equal(await review.getByRole("button", { name: "保存批注", exact: true }).isDisabled(), true);
  }
  await check("annotation entrances are enabled; frame draft opens and cancels locally", async () => {
    await review.getByRole("button", { name: "标注工具", exact: true }).click();
    for (const name of ["当前帧批注", "点画面批注", "划线标注", "选区标注"]) {
      const button = review.getByRole("button", { name, exact: true });
      assert.equal(await button.isVisible(), true);
      assert.equal(await button.isEnabled(), true);
    }
    const corner = review.getByRole("button", { name: "批注面板", exact: true });
    assert.equal(await corner.isVisible(), true);
    assert.equal(await corner.getAttribute("aria-controls"), `review-inspector-${runId}`);
    assert.match(await corner.getAttribute("title"), /批注与跟进/);
    await review.getByRole("button", { name: "当前帧批注", exact: true }).click();
    await inspectDraft();
    report.screenshots.annotation_entrance = resolve(output, "annotation-entrance.png");
    await review.screenshot({ path: report.screenshots.annotation_entrance });
    await review.getByRole("button", { name: "取消批注", exact: true }).click();
    assert.equal(await textbox.count(), 0);
  });
  await check("point annotation opens a local focused draft without saving", async () => {
    await review.getByRole("button", { name: "标注工具", exact: true }).click();
    const button = review.getByRole("button", { name: "点画面批注", exact: true });
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    const hit = review.getByRole("button", { name: "在画面标记位置，方向键移动，回车确认", exact: true });
    await hit.waitFor();
    const bounds = await hit.boundingBox();
    assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
    await hit.click({ position: { x: bounds.width * 0.3, y: bounds.height * 0.4 } });
    await inspectDraft();
    assert.equal(await review.getByLabel("待提交的画面标记", { exact: true }).isVisible(), true);
    await review.getByRole("button", { name: "取消批注", exact: true }).click();
    assert.equal(await textbox.count(), 0);
  });
  report.screenshots.desktop = resolve(output, "review-desktop.png");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: report.screenshots.desktop, fullPage: true });
  await check("390px mobile view has usable annotation controls and no horizontal overflow", async () => {
    await page.setViewportSize({ width: 390, height: 900 });
    await review.getByRole("button", { name: "标注工具", exact: true }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `Mobile horizontal overflow: ${overflow}px`);
    assert.equal(await review.getByRole("button", { name: "当前帧批注", exact: true }).isEnabled(), true);
    assert.equal(await review.getByRole("button", { name: "点画面批注", exact: true }).isEnabled(), true);
    report.mobile = { width: 390, horizontal_overflow: overflow };
    report.screenshots.mobile = resolve(output, "review-mobile.png");
    // Reset the viewport before a full-page capture so offscreen fixed skip links
    // are not painted at a misleading document position by the screenshot pass.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: report.screenshots.mobile, fullPage: true });
  });
  await check("no browser errors or attempted business writes", async () => {
    assert.deepEqual(report.page_errors, []);
    assert.deepEqual(report.blocked_requests, []);
  });
} catch (error) {
  failure = error;
  report.error = error.stack ?? String(error);
  if (page) {
    report.active_element_at_failure = await page.evaluate(() => ({ tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute("aria-label"), class: document.activeElement?.className })).catch(() => null);
    report.screenshots.failure = resolve(output, "failure.png");
    await page.screenshot({ path: report.screenshots.failure, fullPage: true }).catch(() => {});
  }
} finally {
  await browser?.close().catch(() => {});
  if (annotationsBefore !== undefined) {
    try {
      await check("annotations and preferences are exactly unchanged", async () => {
        const annotationsAfter = (await call("listAnnotations", { run_id: runId })).annotations;
        const preferencesAfter = (await call("getPreferences")).preferences;
        report.annotations = { before_count: annotationsBefore.length, after_count: annotationsAfter.length, before_sha256: digest(JSON.stringify(annotationsBefore)), after_sha256: digest(JSON.stringify(annotationsAfter)) };
        assert.deepEqual(annotationsAfter, annotationsBefore);
        assert.deepEqual(preferencesAfter, preferencesBefore);
        report.annotations.unchanged = true;
        report.preferences_unchanged = true;
      });
    } catch (error) {
      failure ??= error;
      report.final_state_error = error.stack ?? String(error);
    }
  }
  report.passed = !failure;
  report.finished_at = new Date().toISOString();
  const reportPath = resolve(output, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ passed: report.passed, run_id: runId, checks: report.checks, report: reportPath, error: failure?.message }, null, 2));
  if (failure) process.exitCode = 1;
}
