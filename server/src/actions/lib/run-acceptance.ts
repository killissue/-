import { frozenChecks } from "../../../../shared/creative-guidance.mjs";
import {verifyReferenceReceipts} from "./reference-receipts";
import {requireSelectedPerformance} from "./performance-evidence";
import { requireTechnicalReadiness } from "./shot-technical-plan";
import { requireCapabilityEvidence } from "./capability-evidence";
import { frozenRegion, regionBinding, regionCheck, singleMovie } from "./fixed-region";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Ctx } from "../../../../runtime/actions";
import { assertFrozenVideoCoverage, inspectDeliveryVideo, isVideoOutput } from "../../../../scripts/lib/video-output.mjs";
import { matchesBatchCloseout } from "../../../../shared/run-closeout";
import { parseRunCheckResults, parseRunOutputs, snapshotInfo, type RunBatch, type RunRow } from "./run";

type Conclusion = ReturnType<typeof parseRunCheckResults>[number];

export async function requireRunAcceptance(ctx: Ctx, row: RunRow, batch: RunBatch | undefined,
  conclusions: Conclusion[], proposedOutputs?: RunBatch["outputs"]) {
  // 结单检查本次提交，补验和重试只认已入库的结单产物。
  const finalOutputs = row.status === "done" ? parseRunOutputs(row.outputsJson) : proposedOutputs;
  const mismatch = batch && finalOutputs && !matchesBatchCloseout(batch, finalOutputs);
  const region = frozenRegion(row.taskPackJson);
  await requireTechnicalReadiness(ctx,row,batch,finalOutputs);
  await requireCapabilityEvidence(ctx,row,batch);
  await requireSelectedPerformance(ctx,row,batch);
  await verifyReferenceReceipts(ctx,row,batch);
  if (!proposedOutputs && batch?.reviewed_at && !region && !mismatch) return;
  const { checks, check_scope } = snapshotInfo(row.taskPackJson);
  const required = frozenChecks({check_scope,checks});
  const failed = [...conclusions, ...(batch?.checks ?? [])].find(check => check.result === "fail");
  if (failed) throw new Error(`检查未通过：${failed.check}。请修正后补交检查或提交新版。`);
  const missing = required.filter(name => !batch?.checks?.some(check => check.check === name && check.result === "pass" && check.evidence));
  if (missing.length) throw new Error(`该批次还缺少通过且有依据的检查结果：${missing.join("、")}`);
  if (region) {
    if (!batch?.full_timeline) throw Error("先提交带固定区域实测的完整视频");
    const video = singleMovie(batch.outputs);
    if (finalOutputs && singleMovie(finalOutputs) !== video) throw Error("固定区域实测与结单视频不一致");
    if (!batch.checks?.some(c => c.check === regionCheck && c.evidence === video && c.result === "pass"))
      throw Error("缺少本批成片的固定区域实测");
  }
  if (!batch) return;
  if (mismatch) throw new Error("结单产物必须与最新验收批次一致，并包含该批次的成片。");
  if (!batch.full_timeline) return;
  const pack = JSON.parse(row.taskPackJson);
  if (!Array.isArray(pack.scenes) || !pack.scenes.length) return; // Imported review/voice-only runs have no frozen picture timeline.
  for (const { ref } of batch.outputs.filter(output => isVideoOutput(output.ref))) {
    const [mount, ...parts] = ref.replace(/^\//, "").split("/");
    const base = mount === "deliverables" ? ctx.paths.deliverables
      : mount === "viz3d-run" ? resolve(ctx.paths.library, "试跑证据") : null;
    if (!base || !parts.length || parts.some(part => !part || part === "." || part === ".." || /[\\?#:%]/.test(part)))
      throw new Error("全片验收需要工作台内可核验的视频原件。");
    const root = await realpath(base);
    const path = await realpath(resolve(root, ...parts)).catch(() => null);
    const rel = path ? relative(root,path) : "";
    if (!path || !rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel) || !(await stat(path)).isFile())
      throw new Error(`找不到全片验收原件：${ref}`);
    const digest = async () => {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      return hash.digest("hex");
    };
    const before = await digest();
    if (region && !batch.checks?.find(c => c.check === regionCheck)?.note.startsWith(regionBinding(region, before)))
      throw Error("成片或固定区域已变化，请重新提交实测");
    assertFrozenVideoCoverage(pack, await inspectDeliveryVideo(path, before));
    if (await digest() !== before) throw new Error("全片在验收期间发生变化，请重新核验。");
  }
}
