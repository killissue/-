import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { directorCall } from "../scripts/67js.mjs";

const root = process.cwd();
const backup = process.argv[2];
assert.ok(backup, "Pass a SQLite backup containing the #14 67js verification run");
const fixture = await mkdtemp(resolve(root, "work/lci-render-"));
const data = resolve(fixture, "data");
await mkdir(data);
await cp(backup, resolve(data, "app.db"));
const port = 18739;
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, DIRECTOR_PORT: String(port), DIRECTOR_URL: base, DIRECTOR_DATA_DIR: data };
const service = spawn(resolve(root, "node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let logs = "";
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });
const call = (action, args) => directorCall(action, args, base);
function runNode(file, args) {
  return new Promise((settle, reject) => {
    const child = spawn(process.execPath, [file, ...args], { env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
    let stdout = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.on("error", reject);
    child.on("close", code => code ? reject(new Error(`${file} exited ${code}`)) : settle(JSON.parse(stdout)));
  });
}
const prefix = `deliverables/${basename(fixture)}`;
await mkdir(resolve(root, prefix));
console.log(`Fixture: ${fixture}`);
try {
  let ready = false;
  for (let attempts = 0; attempts < 60; attempts++) {
    const health = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) }).then(result => result.json()).catch(() => null);
    if (health?.pid === service.pid) { ready = true; break; }
    if (service.exitCode !== null) break;
    await delay(200);
  }
  assert.ok(ready, logs);
  await runNode("scripts/lci-load-samples.mjs", []);
  const existing = await call("getLciDiagnostics", {});
  assert.equal(existing.pairs.find(pair => pair.from === "three.js" && pair.to === "remotion")?.links, 1);
  const samples = [];
  for (const [index, enabled] of [false, true, true, false, false, true].entries()) {
    await call("updatePreferences", { patch: { lci_capture: enabled } });
    const began = performance.now();
    const output = await runNode("scripts/67js.mjs", ["render", "--project-id", "9", "--recipe-id", "3", "--run", "14",
      "--kind", "video", "--duration", "1", "--fps", "24", "--output", `${prefix}/sample-${index}`]);
    assert.equal(output.media[0].frames, "24");
    const elapsed_ms = Math.round(performance.now() - began);
    samples.push({ enabled, elapsed_ms });
    console.log(JSON.stringify({ enabled, elapsed_ms }));
  }
  const trace = await call("getLciDiagnostics", { run_id: 14 });
  assert.equal(trace.events.filter(event => event.kind === "tool_started" && event.source === "live").length, 3);
  assert.equal(trace.events.filter(event => event.kind === "tool_finished" && event.attempt_id !== "67js-video-v3-receipt").length, 3);
  const median = enabled => samples.filter(sample => sample.enabled === enabled).map(sample => sample.elapsed_ms).sort((a, b) => a - b)[1];
  const overhead = (median(true) - median(false)) / median(false);
  const report = { samples, disabled_median_ms: median(false), enabled_median_ms: median(true), overhead, added_llm_calls: 0,
    expected_live_events: 6, observed_live_events: trace.events.length - 2, target_overhead: .05,
    scope: "本机同一 67js 配方，640×360 / 1 秒 / 24 帧，采集关闭和开启各 3 次。统计包含 CLI、渲染、校验与批次交付。" };
  await writeFile(resolve(root, prefix, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, evidence: `${prefix}/report.json` }));
} finally {
  service.kill();
  await writeFile(resolve(fixture, "server.log"), logs);
}
