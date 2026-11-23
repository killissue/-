import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { directorCall } from "./67js.mjs";
import { sendLciEvents } from "./lci-trace.mjs";
import { fileRecord, validateArtifact } from "../shared/visual-artifact.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const endpoint = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
const json = async ref => JSON.parse(await readFile(resolve(root, ref), "utf8"));
const run = async id => (await directorCall("listRuns", { run_id: id }, endpoint)).runs[0];
const dateAfter = (at, ms) => new Date(Date.parse(at) + ms).toISOString();
const events = [];

function receipt({ runId, attempt, tool, version, task, environment, timing, began, ended, ms, evidence, artifacts }) {
  const shared = { schema_version: 1, run_id: runId, attempt_id: attempt };
  events.push({ ...shared, kind: "tool_started", at: began, tool, version, task_type: task, environment, timing, source: "receipt" });
  events.push({ ...shared, kind: "tool_finished", at: ended, result: "success", duration_ms: ms, evidence, artifacts });
}

const orbit = "deliverables/orbit-run-9-82beb5ad";
const [orbitRun, stages, frameManifest, baseline, dual, checked] = await Promise.all([
  run(9), json(`${orbit}/execution-log.json`), json(`${orbit}/orbit-frames.json`), json(`${orbit}/orbit-baseline.json`),
  json(`${orbit}/orbit-dual.json`), json(`${orbit}/delivery-verification.json`),
]);
assert.equal(checked.verified_manifest, `${orbit}/orbit-dual.json`);
assert.equal(checked.full_decode, "passed");
assert.equal(checked.decoded_source_frames, 150);
assert.equal((await validateArtifact(resolve(root, orbit), frameManifest)).validation_status, "verified");
const [baselineFile, dualFile, frameIndex] = await Promise.all([fileRecord(root, `${orbit}/baseline.mp4`), fileRecord(root, `${orbit}/dual.mp4`), fileRecord(root, `${orbit}/orbit-frames.json`)]);
assert.equal(baselineFile.sha256, baseline.asset_refs[0].sha256);
assert.equal(dualFile.sha256, dual.asset_refs[0].sha256);
assert.ok(dual.dependencies.some(dep => dep.path === "orbit-frames.json" && dep.sha256 === frameIndex.sha256));
for (const output of [baselineFile, dualFile]) assert.ok(orbitRun.batches.some(batch => batch.outputs.some(item => item.ref === output.path)));
function orbitReceipt(name, manifest, file, parents = []) {
  const attempt = stages.find(step => step.key === name);
  const goal = orbitRun.steps.find(step => step.key === name);
  const began = attempt?.started_at ?? goal?.started_at;
  const ended = attempt ? dateAfter(began, attempt.elapsed_ms) : goal?.completed_at;
  assert.ok(began && ended, name);
  if (attempt) assert.equal(attempt.result, "completed");
  else assert.equal(goal.status, "completed");
  receipt({ runId: 9, attempt: `orbit-receipt-${name}`, tool: manifest.producer.name.toLowerCase(), version: manifest.producer.version,
    task: "motion-composition", environment: "win32-edge-swiftshader", timing: "stage", began, ended, ms: attempt?.elapsed_ms ?? null,
    evidence: `${orbit}/delivery-verification.json`, artifacts: [{ id: manifest.artifact_id, ref: file.path, sha256: file.sha256, parents }] });
}
orbitReceipt("baseline", baseline, baselineFile);
orbitReceipt("three", frameManifest, frameIndex);
orbitReceipt("assembly", dual, dualFile, [frameManifest.artifact_id]);

const engine = "deliverables/67js-connect-video-v3";
const [engineRun, manifest, render] = await Promise.all([run(14), json(`${engine}/manifest.json`), json(`${engine}/render-result.json`)]);
assert.ok(manifest.checks.render && manifest.checks.videoDecoded && Number.isFinite(render.metrics.elapsedSeconds));
const mp4 = await fileRecord(root, `${engine}/render.mp4`);
assert.ok(manifest.artifacts.some(item => item.sha256 === mp4.sha256));
const delivery = engineRun.batches.find(batch => batch.outputs.some(item => item.ref === mp4.path));
assert.ok(delivery);
receipt({ runId: 14, attempt: "67js-video-v3-receipt", tool: "67js", version: manifest.version, task: "3d-render", environment: `win32-${manifest.backend}`,
  timing: "engine", began: manifest.created_at, ended: delivery.at, ms: Math.round(render.metrics.elapsedSeconds * 1000), evidence: `${engine}/manifest.json`,
  artifacts: [{ id: "67js-video-v3", ref: mp4.path, sha256: mp4.sha256 }] });

const result = await sendLciEvents(events, endpoint);
console.log(JSON.stringify({ ...result, receipt_events: events.length }));
