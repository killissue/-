import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { directorCall } from "../scripts/lib/director-api.mjs";

// This optional render regression uses a copy of the flexible-motion delivery and backup.
const [backup, initialDelivery = "flexible-run-10-a6059eb5"] = process.argv.slice(2);
assert.ok(backup && /^flexible-run-10-[a-f0-9]{8}$/.test(initialDelivery));
const root = process.cwd();
const fixture = await mkdtemp(resolve(root, "work/motion-optimization-"));
const data = resolve(fixture, "data");
const media = resolve(fixture, "media");
await mkdir(data);
await mkdir(media);
await cp(backup, resolve(data, "app.db"));
await cp(resolve(root, "deliverables", initialDelivery), resolve(media, initialDelivery), { recursive: true });
const port = 18738;
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, DIRECTOR_PORT: String(port), DIRECTOR_URL: base, DIRECTOR_DATA_DIR: data, DIRECTOR_DELIVERABLES_DIR: media };
const service = spawn(resolve(root, "node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let logs = "";
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });
const call = (action, args) => directorCall(action, args, base);
const getRun = async () => (await call("listRuns", { run_id: 10 })).runs[0];
const json = async path => JSON.parse(await readFile(path, "utf8"));
const command = (file, args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [file, ...args], { env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  let stdout = "";
  child.stdout.on("data", chunk => { stdout += chunk; if (!file.endsWith("director.mjs")) process.stdout.write(chunk); });
  child.on("error", reject);
  child.on("close", code => code === 0 ? resolve(stdout.trim()) : reject(new Error(`${file} failed with code ${code}`)));
});
const motion = "experiments/dual-engine-shot/flexible-motion";
console.log(`Fixture: ${fixture}`);
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const health = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) }).then(result => result.json()).catch(() => null);
    if (health?.pid === service.pid) { ready = true; break; }
    if (service.exitCode !== null) break;
    await delay(200);
  }
  assert.ok(ready, logs);
  const initial = await getRun();
  const original = initial.batches.at(-1);
  const output = original.outputs.find(item => item.ref.endsWith(".mp4"));
  const annotation = await call("createAnnotation", { project_id: initial.project_id, run_id: 10, batch_id: original.id,
    output_label: output.label, kind: "change", text: "丝带摆幅缩小约三分之一", address: "ribbon.start+45",
    anchor: { frame: 225, x: .73, y: .56, output_ref: output.ref, media_time: 7.5 },
  });
  const plan = await call("getRunRevisionPlan", { run_id: 10, annotation_ids: [annotation.id] });
  assert.deepEqual(plan.scenes.map(({ id, start_frame, end_frame }) => [id, start_frame, end_frame]), [["ribbon", 180, 270]]);
  const brief = await command("scripts/director.mjs", ["context", "--run", "10"]);
  const full = await command("scripts/director.mjs", ["context", "--run", "10", "--full"]);
  const scene = await command("scripts/director.mjs", ["context", "--run", "10", "--scene", "ribbon"]);
  assert.equal(JSON.parse(brief).workflow.phase, "revision");
  assert.equal(JSON.parse(brief).annotations[0].req_version, 1);
  assert.equal(JSON.parse(scene).scene.first_frame, 180);
  assert.ok(Buffer.byteLength(brief) < Buffer.byteLength(full) / 4);
  const params = resolve(fixture, "ribbon.json");
  await writeFile(params, JSON.stringify({ amplitude: .68 }));
  const preview = JSON.parse((await command(`${motion}/preview.mjs`, ["ribbon", "--settings", params])).split(/\r?\n/).at(-1));
  const renderArgs = ["10", "--requirements", `${annotation.id}:1`, "--settings", params];
  const scoped = JSON.parse((await command(`${motion}/render.mjs`, renderArgs)).split(/\r?\n/).at(-1));
  const all = JSON.parse((await command(`${motion}/render.mjs`, [...renderArgs, "--full-render"])).split(/\r?\n/).at(-1));
  const [scopedFrames, allFrames, beforeFrames] = await Promise.all([scoped.directory, all.directory, resolve(media, initialDelivery)]
    .map(directory => json(resolve(directory, "frames.json"))));
  assert.deepEqual(scopedFrames.asset_refs, allFrames.asset_refs);
  assert.deepEqual(scopedFrames.asset_refs.slice(0, 180), beforeFrames.asset_refs.slice(0, 180));
  const [scopedReport, fullReport] = await Promise.all([scoped.directory, all.directory].map(directory => json(resolve(directory, "frame-verification.json"))));
  assert.deepEqual([scopedReport.rendered_frames, scopedReport.reused_frames, fullReport.rendered_frames], [90, 180, 270]);
  const renderComparison = { scoped_ms: scopedReport.render_ms, full_ms: fullReport.render_ms, matched_png_frames: 270 };
  // Both runs shared the same isolated goal keys. Review only the scoped delivery.
  await command(`${motion}/review.mjs`, [basename(scoped.directory)]);
  const updated = await getRun();
  const batch = updated.batches.at(-1);
  assert.deepEqual(batch.covers, ["ribbon"]);
  assert.equal(batch.full_timeline, true);
  assert.equal(batch.response_versions[String(annotation.id)], 1);
  assert.equal(updated.workflow.phase, "review");
  await assert.rejects(call("acceptRunBatch", { run_id: 10, batch_id: batch.id }));
  await call("setAnnotationStatus", { id: annotation.id, action: "resolve", expected_req_version: 1 });
  await call("acceptRunBatch", { run_id: 10, batch_id: batch.id });
  assert.equal((await getRun()).workflow.phase, "accepted");
  const report = { fixture, context_bytes: { compact: Buffer.byteLength(brief), full: Buffer.byteLength(full) },
    render: renderComparison, preview, batch: batch.id, scoped_directory: scoped.directory,
    checks: ["compact-context", "scene-scope", "full-and-scoped-hash-match", "playback-and-same-frame-compare", "explicit-user-approval"] };
  await writeFile(resolve(fixture, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  service.kill();
  await writeFile(resolve(fixture, "server.log"), logs);
}
