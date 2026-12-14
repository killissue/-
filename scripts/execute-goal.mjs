// Run one concrete operation and report its real outcome to the goal tree.
// Usage: node scripts/execute-goal.mjs <JSON specification>
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { protectRenderCommand } from "./render-command.mjs";
import { toolSlugs } from "../shared/capability-tools.mjs";
import { lciTool } from "../shared/lci-event.mjs";
import { artifactStat, isVideoOutput, verifyVideoOutput } from "./lib/video-output.mjs";
import { traceLciTool } from "./lci-trace.mjs";
const spec = z.object({
  run_id: z.number().int().positive(), key: z.string().min(1),
  expected_claimed_at: z.iso.datetime().optional(),
  tool: z.string().min(1), note: z.string().min(1), result: z.string().min(1),
  cwd: z.string().min(1), command: z.array(z.string()).min(1),
  evidence_file: z.string().optional(), evidence: z.string().default(""),
  video_output: z.object({ width: z.number().int().positive(), height: z.number().int().positive(),
    fps: z.number().positive(), frames: z.number().int().positive() }).optional(),
  usage: z.array(z.object({ slug: z.string().trim().min(1).max(120), kind: z.enum(["skill", "capability"]) })).max(10).optional(),
  contact_input_key: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  diagnostic: lciTool.omit({ source: true, timing: true }).optional(),
}).parse(JSON.parse(readFileSync(resolve(process.argv[2] || ""), "utf8")));
const protectedCommand = protectRenderCommand(spec);
const evidencePath = spec.evidence_file ? resolve(spec.cwd, spec.evidence_file) : null;
if (spec.video_output && (!evidencePath || !isVideoOutput(evidencePath))) throw new Error("video_output 必须配合预期视频文件 evidence_file");
if (evidencePath && artifactStat(evidencePath)) throw new Error("预期产物执行前已存在，请用新路径，禁止把旧文件当成新交付");
const base = new URL(process.env.DIRECTOR_URL || "http://127.0.0.1:18735");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Goal updates require the local Director Desk");
// Only infer from the executable that produced a checked artifact, never from a proposed tool.
const executable = basename(protectedCommand[0]).replace(/\.exe$/i, "");
const completedUsage = spec.usage !== undefined ? { usage: spec.usage }
  : evidencePath && /^[a-zA-Z0-9_.-]{1,120}$/.test(executable) ? { executed_tool: executable } : {};
let claimedAt = spec.expected_claimed_at;
async function sendUpdate(status, note) {
  const response = await fetch(new URL("/actions", base), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "updateRunStep", args: { run_id: spec.run_id, key: spec.key, tool: spec.tool, status, note, ...(claimedAt ? { expected_claimed_at: claimedAt } : {}), ...(status !== "failed" && spec.contact_input_key ? { contact_input_key: spec.contact_input_key } : {}), ...(status === "completed" ? completedUsage : {}), ...(status === "completed" ? { evidence: spec.evidence || (completedUsage.executed_tool ? basename(evidencePath) : "") } : {}) } }),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(payload.error || "Goal update failed");
  claimedAt ??= payload.data?.claimed_at ?? undefined;
}
let reports = Promise.resolve();
function update(status, note) {
  // Drain any in-flight heartbeat before the final state, including after a failed request.
  const request = reports.catch(() => {}).then(() => sendUpdate(status, note));
  reports = request;
  return request;
}
await update("running", spec.note);
const diagnostic = spec.diagnostic ?? (completedUsage.executed_tool && toolSlugs(executable).length > 1
  ? { tool: executable, version: null, task_type: "execute-goal", environment: process.platform } : undefined);
const trace = diagnostic ? traceLciTool(spec.run_id, { ...diagnostic, timing: "adapter" }, base.href) : undefined;
let errorCode = "process_start";
let traced = false;
const heartbeat = setInterval(() => { void update("running", spec.note).catch(error => process.stderr.write(`Goal heartbeat: ${error.message}\n`)); }, 30000);
try {
  const result = await new Promise((done, reject) => {
    const child = spawn(protectedCommand[0], protectedCommand.slice(1), { cwd: resolve(spec.cwd), stdio: "inherit", windowsHide: true, shell: false });
    child.on("error", reject);
    child.on("exit", (code, signal) => done({ code, signal }));
  });
  clearInterval(heartbeat);
  errorCode = "process_exit";
  if (result.code !== 0) throw new Error(`操作退出：${result.signal || result.code}`);
  errorCode = "missing_output";
  if (evidencePath) {
    const produced = artifactStat(evidencePath);
    if (!produced?.isFile() || produced.size === 0) throw new Error("操作结束，但没有生成非空的预期产物文件");
    if (isVideoOutput(evidencePath)) {
      errorCode = "invalid_output";
      const metadata = await verifyVideoOutput(evidencePath, spec.video_output);
      process.stdout.write(`Video verified: ${metadata.width}×${metadata.height} / ${metadata.fps} fps / ${metadata.frames} frames / ${metadata.duration_seconds}s\n`);
    }
  }
  await trace?.("success");
  traced = true;
  await update("completed", spec.result);
  process.stdout.write(`Goal completed: ${spec.key}\n`);
} catch (error) {
  clearInterval(heartbeat);
  if (!traced) await trace?.("failed", { error_code: errorCode });
  await update("failed", `${spec.note}；${error.message}`).catch(() => {});
  throw error;
}
