import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";

const fixture = testDir("creation-activity");
const base = "http://127.0.0.1:18787";
const server = spawn(process.env.DIRECTOR_BUN || resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: "18787", DIRECTOR_DATA_DIR: resolve(fixture, "data"),
    DIRECTOR_DELIVERABLES_DIR: resolve(fixture, "deliverables") },
});
let browser, log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", data => log += data);
async function call(action, args, headers = {}) {
  const r = await fetch(base + "/actions", { method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ action, args }) });
  const j = await r.json();
  assert.ok(j.ok, action + " " + j.error);
  return j.data;
}
try {
  for (let i = 0; ; i++) {
    const health = await fetch(base + "/api/health").then(r => r.json()).catch(() => null);
    if (health?.pid === server.pid) break;
    if (i === 80 || server.exitCode !== null) throw Error(log || "Isolated server unavailable");
    await delay(200);
  }
  const manual = { "X-Director-Client": "local" };
  const { id: project_id } = await call("createProject", { name: "导航反馈", script: "开场", goal: "检查导航" }, manual);
  browser = await chromium.launch({ headless: true, ...(process.env.DIRECTOR_DEBUG_BROWSER ?
    { executablePath: process.env.DIRECTOR_DEBUG_BROWSER } : { channel: "msedge" }) });
  const page = await browser.newPage({ viewport: { width: 910, height: 686 }, reducedMotion: "no-preference" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const url = base + "/?module=projects&project=" + project_id;
  await page.goto(url);
  const tab = name => page.getByRole("link", { name, exact: true }).locator(".creation-label");
  const nav = key => page.locator('[data-nav="' + key + '"] .creation-label');
  const marks = page.locator(".creation-label");
  await page.getByRole("link", { name: "视觉规划", exact: true }).waitFor();
  const scene = { project_id, title: "入场", slug: "start", intent: "开场动画", dur_frames: 60 };
  await call("upsertScene", scene, { Origin: base });
  await call("listScenes", { project_id });
  await assert.rejects(call("saveVersion", { project_id: -1 }));
  await delay(200);
  assert.equal(await marks.count(), 0);
  await call("upsertScene", { ...scene, slug: "second", title: "新入场" });
  await tab("视觉规划").waitFor({ timeout: 2000 });
  assert.equal(await nav("projects").count(), 1);
  assert.equal(await nav("runs").count(), 0);
  assert.equal(await tab("创作项目").count(), 0);
  const motion = () => tab("视觉规划").evaluate(e => getComputedStyle(e, "::after").animationName);
  assert.equal(await motion(), "creation-pulse");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await motion(), "none");
  await call("saveVersion", { project_id, script: "新的开场", change_reason: "验证文案反馈" });
  await tab("创作项目").waitFor({ timeout: 2000 });
  assert.equal(await tab("视觉规划").count(), 1);
  assert.equal(page.url(), url);
  await marks.first().waitFor({ state: "detached", timeout: 5500 });
  const { id: run_id } = await call("createRun", { project_id }, manual);
  await call("claimRun", { id: run_id, claimed_by: "test" }, manual);
  await call("startRun", { id: run_id }, manual);
  await call("planRunSteps", { run_id, steps: [{ key: "clip", title: "制作动画" }] }, manual);
  const step = status => call("updateRunStep", { run_id, key: "clip", status, note: "检查动画" });
  await step("running");
  await nav("runs").waitFor({ timeout: 2000 });
  await page.reload();
  await nav("runs").waitFor({ timeout: 2500 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".app-menu-toggle .creation-label").waitFor({ timeout: 1500 });
  await page.locator(".app-menu-toggle").click();
  assert.ok(await nav("runs").isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await step("completed");
  await nav("runs").waitFor({ state: "detached", timeout: 2000 });
  const switchTab = async name => {
    const link = page.getByRole("link", { name, exact: true });
    await link.click();
    await link.and(page.locator('[aria-current="page"]')).waitFor();
    return link.evaluate(el => getComputedStyle(el, "::before").animationName);
  };
  await page.evaluate(() => {
    window.departures = [];
    document.addEventListener("animationstart", event => {
      if (event.animationName === "forma-depart") window.departures.push(document.documentElement.dataset.panelMotion);
    });
  });
  assert.equal(await switchTab("视觉规划"), "none");
  assert.deepEqual(await page.evaluate(() => window.departures), []);
  await page.setViewportSize({ width: 910, height: 686 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.equal(await switchTab("能力与资料"), "forma-tab-glide");
  await page.waitForFunction(() => window.departures.includes("right"));
  await page.getByRole("button", { name: "设计资料库", exact: true }).click();
  const card = page.locator(".motion-resource-card").first();
  await card.locator("summary").first().click();
  assert.equal(await card.locator(".motion-resource-content").evaluate(e => getComputedStyle(e).animationName), "forma-unfold");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await card.locator(".motion-resource-content").evaluate(e => getComputedStyle(e).animationName), "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await switchTab("视觉规划");
  await page.waitForFunction(() => window.departures.includes("left"));
  await page.locator('[data-nav="settings"]').click();
  await page.waitForFunction(() => window.departures.includes("down"));
  await page.locator('[data-nav="projects"]').click();
  await page.waitForFunction(() => window.departures.includes("up"));
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-motion"));
  assert.equal(await page.locator('[style*="view-transition-name"]').count(), 0);
  assert.equal(await page.locator(".module-view-navigation [aria-current]").textContent(), "创作项目");
  assert.deepEqual(errors, []);
  console.log("PASS: activity lifecycle, mobile navigation, reduced motion, four transition directions and interruption cleanup");
} finally {
  await browser?.close();
  server.kill();
}
