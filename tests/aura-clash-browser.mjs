import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { chromium } from "playwright";

const server = spawn(process.execPath, ["scripts/aura-clash-preview.mjs"], {
  env: { ...process.env, AURA_PREVIEW_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const reader = createInterface({ input: server.stdout });
  const [url] = await Promise.race([
    once(reader, "line", { signal: AbortSignal.timeout(8000) }),
    once(server, "exit").then(([code]) => { throw Error("Preview failed to start: " + code); }),
  ]);
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.equal((await fetch(url + "actions", { method: "POST" })).status, 405);
  assert.equal((await fetch(url + "upstream/src/all.js")).status, 404);
  assert.match(await fetch(url + "LICENSE").then(r => r.text()), /Justin Finkelman/);
  const path = process.env.AURA_TEST_BROWSER;
  browser = await chromium.launch({ ...(path ? { executablePath: path } : {}), args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 820 } });
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.goto(url);
  await page.waitForFunction(() => !!customElements.get("aura-button") && !!window.AuraClash?.muted);
  assert.equal(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2")), true);
  assert.equal(await page.evaluate(() => ["button","slider","checkbox","toggle","tabs","input","radio","hold","toast","dropzone","copy","meter"].every(k => !!customElements.get("aura-" + k))), true);
  const button = page.locator("aura-button").getByRole("button", { name: "Unleash" });
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(320);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("aura-button").shadowRoot.querySelector("#l-button").textContent !== "Hold to build pressure, release for a 2-frame impact burst.");
  const range = page.locator("aura-slider").getByRole("slider");
  await range.focus();
  await range.press("ArrowRight");
  await page.waitForFunction(() => Number(document.querySelector("aura-meter").getAttribute("value")) > 50);
  assert.deepEqual(errors, []);
  if (process.env.AURA_TEST_PROOF) await page.screenshot({ path: process.env.AURA_TEST_PROOF, fullPage: true });
  console.log("Aura Clash: local preview, 12 registered definitions, WebGL2, charge/release, slider/meter, no page errors");
} finally {
  await browser?.close();
  if (server.exitCode === null) { const ended = once(server, "exit"); server.kill(); await ended; }
}
