import {frozenReferences} from "../../../../shared/reference-measurement";
import {bindReferenceReceipts} from "./reference-receipts";
import { stat } from "node:fs/promises";
import type { Ctx, z } from "../../../../runtime/actions";
import type { RunStep } from "../../../../shared/execution";
import { parseRunSteps } from "../../../../shared/execution";
import { parseTimeline } from "../../../../shared/review-timeline";
import type { capabilityMatchResult } from "../../../../shared/capability-match";
import {loopDiagnosticsSchema,type shotTechnicalView,type technicalProbeInput} from "../../../../shared/shot-technical-plan";
import { inspectDeliveryVideo, probeStreams } from "../../../../scripts/lib/video-output.mjs";
import {inspectLoopVideo} from "../../../../scripts/lib/loop-diagnostics.mjs";
import { localRenderFile, renderFileHash, sceneRenderContract } from "./render-relations";
import { asRecord } from "./parse";
import type { RunBatch, RunRow } from "./run";
import { capabilityEvidenceBatch } from "./capability-evidence";

export function validateShotTechnicalPlan(step: RunStep, raw: string, match: z.output<typeof capabilityMatchResult>) {
  const plan = step.technical_plan;
  if (!plan) return;
  const capability = step.capability_plan;
  if (!capability?.scene_id) throw Error("镜头技术方案须绑定冻结场景和能力需求");
  const timeline = parseTimeline(raw);
  const shot = timeline.scenes.find(scene => scene.id === capability.scene_id);
  const pack = asRecord(JSON.parse(raw));
  if (!shot || asRecord(pack?.project)?.version !== plan.script_version) throw Error("镜头或文稿版本与执行单冻结版本不符");
  const contracts = asRecord(pack?.render_relations);
  const contract = Object.hasOwn(contracts ?? {}, shot.id) ? sceneRenderContract.parse(contracts?.[shot.id]) : undefined;
  const needs = new Map(capability.query.needs.map(need => [need.key, need]));
  const decisions = new Map(plan.decisions.map(decision => [decision.need, decision]));
  const choices = new Map(capability.choices.map(choice => [choice.need, choice]));
  if (decisions.size !== plan.decisions.length || decisions.size !== needs.size ||
      plan.decisions.some(decision => !needs.has(decision.need)))
    throw Error("技术方案必须为每个能力需求写且只写一项路线决定");
  if (choices.size !== capability.choices.length) throw Error("技术方案每个需求只能选一条主路线");
  // A selected downstream output must not depend on an unimplemented optional producer.
  const essential = new Set(capability.query.needs.filter(need => need.priority === "required").map(need => need.key));
  for (const need of [...capability.query.needs].reverse())
    if (essential.has(need.key)) for (const link of need.inputs_from ?? []) essential.add(link.need);
  for (const [key, decision] of decisions) {
    const choice = choices.get(key);
    if ((decision.route === "registered") !== !!choice) throw Error("登记路线与实际选用项不一致：" + key);
    if (essential.has(key) && decision.route === "omit") throw Error("不可省略必要的结果或上游：" + key);
    const provider = match.results.find(item => item.need.key === key)?.candidates.find(candidate =>
      candidate.slug === choice?.slug && candidate.version === choice.version && candidate.contract.id === choice.route);
    if (choice && (!provider || provider.missing_inputs.length)) throw Error("选用路线仍缺输入：" + key);
    const accepted = decision.route === "registered" || decision.route === "self-built";
    const missingUpstream = needs.get(key)?.inputs_from?.find(link => {
      const route = decisions.get(link.need)?.route;
      return route === "omit" || route === "blocked";
    });
    if (accepted && missingUpstream) throw Error("本路线的上游仍未规划执行：" + missingUpstream.need);
  }

  if (contract) {
    const graph = plan.graph;
    if (!graph || graph.revision !== contract.graph_revision || graph.digest !== contract.digest)
      throw Error("技术方案须引用当前镜头的冻结编导图谱版本");
    const ids = new Set(contract.relations.map(item => item.id));
    const covered = new Set(graph.edges.map(item => item.id));
    if (covered.size !== graph.edges.length || covered.size !== ids.size ||
        graph.edges.some(item => !ids.has(item.id) || item.needs.some(key => !essential.has(key))))
      throw Error("技术方案须把每条冻结图谱关系关联到必要的制作需求");
  } else if (plan.graph) {
    throw Error("该镜头没有可引用的冻结图谱关系");
  }
  if (plan.probe) {
    const { start_frame, end_frame, needs: probes } = plan.probe;
    if (end_frame <= start_frame || end_frame > shot.dur || end_frame - start_frame > 3 * timeline.fps)
      throw Error("技术试拍须在冻结镜头内且最长 3 秒");
    if(plan.probe.loop_check&&end_frame-start_frame<3)throw Error("循环量尺至少需要三帧");
    if (new Set(probes).size !== probes.length || probes.some(key => {
      const route = decisions.get(key)?.route;
      return route !== "registered" && route !== "self-built";
    })) throw Error("技术试拍必须针对不重复且已有路线的需求");
  }
}

export async function bindTechnicalProbe(ctx: Ctx, row: RunRow, step: RunStep, request: z.output<typeof technicalProbeInput>) {
  const range = step?.technical_plan?.probe;
  const scene = step?.capability_plan?.scene_id;
  if (!scene || !range || !step || !["running", "completed"].includes(step.status))
    throw Error("技术试拍须绑定本单已开始的镜头技术方案");
  if ((step.technical_probes?.length ?? 0) >= 3) throw Error("同一路线最多试拍三次；请另开修订执行单");
  if (step.technical_probes?.some(probe => probe.ref === request.ref)) throw Error("技术试拍须以新路径保留版本");
  if(step.technical_plan?.probe?.review_required&&!request.review)throw Error("高风险试拍须先观察实际片段并记录通过或失败");
  const before = await verifyTechnicalFile(ctx, request.ref, range.start_frame, range.end_frame, parseTimeline(row.taskPackJson).fps);
  const {reference_observations,...input}=request;
  const referenceBatch:RunBatch={id:"probe",at:new Date().toISOString(),note:"试拍建议量尺",outputs:[{label:"试拍",ref:request.ref}],covers:[scene],responds_to:[],response_versions:{}};
  if(reference_observations?.length){
    const frozen=frozenReferences(row.taskPackJson);
    if(reference_observations.some(obs=>obs.output_ref!==request.ref||obs.sha256!==before||
      !frozen.some(c=>c.id===obs.contract_id&&c.reference_measurement.version===2&&c.reference_scene_slug===scene)))
      throw Error("试拍量尺须引用本镜头冻结的 v2 参考契约及当前试拍原件哈希");
    await bindReferenceReceipts(ctx,row,referenceBatch,reference_observations,true);
  }
  let loop_diagnostics;
  if(range.loop_check){
    const file=await localRenderFile(ctx,request.ref);
    if(await renderFileHash(file)!==before)throw Error("试拍原件已变化，须重新登记");
    loop_diagnostics=loopDiagnosticsSchema.parse(await inspectLoopVideo(file,range.end_frame-range.start_frame));
    if(await renderFileHash(file)!==before)throw Error("量尺检测期间试拍已变化，须重新登记");
  }
  return { ...input, ...(loop_diagnostics&&{loop_diagnostics}), scene_id: scene, start_frame: range.start_frame, end_frame: range.end_frame,
    ...(referenceBatch.reference_evidence&&{reference_evidence:referenceBatch.reference_evidence}),
    fps: parseTimeline(row.taskPackJson).fps, digest: before, at:new Date().toISOString() };
}
export async function verifyTechnicalFile(ctx: Ctx, ref: string, start: number, end: number, fps: number) {
  const file = await localRenderFile(ctx, ref);
  if ((await stat(file)).size > 64 * 1024 * 1024) throw Error("技术试拍视频最大 64 MiB");
  const report = await probeStreams(file, 10_000);
  const track = report.streams?.find((s: {codec_type:string}) => s.codec_type === "video");
  const declaredSeconds = Number(track?.duration ?? report.format?.duration);
  if (!track || track.width > 4096 || track.height > 4096 || !Number.isFinite(declaredSeconds) ||
      Math.abs(declaredSeconds - (end - start) / fps) > .05)
    throw Error("技术试拍时长或尺寸超出计划");
  const digest = await renderFileHash(file);
  const video = await inspectDeliveryVideo(file, digest);
  if (Math.abs(video.fps - fps) > .0001 || video.frames !== end - start || Math.abs(video.start_seconds ?? Infinity) > .002 ||
      Math.abs(video.duration_seconds - (end - start) / fps) > .002)
    throw Error("技术试拍时长、起点或帧率与计划不符");
  if (await renderFileHash(file) !== digest) throw Error("技术试拍文件已变化，须重新登记");
  return digest;
}
export async function requireTechnicalReadiness(ctx: Ctx, row: RunRow, batch: RunBatch | undefined, final?: RunBatch["outputs"]) {
  const steps = parseRunSteps(row.stepsJson).filter(step => step.technical_plan);
  if (!steps.length) return;
  const probes = new Set(steps.flatMap(step => step.technical_probes?.map(probe => probe.ref) ?? []));
  if ([...(batch?.outputs??[]),...(final??[])].some(output=>probes.has(output.ref)))
    throw Error("技术试拍不能当成最终交付");
  for (const step of steps) {
    const blocked = step.technical_plan!.decisions.find(item => item.route === "blocked" &&
      step.capability_plan?.query.needs.some(need => need.key === item.need && need.priority === "required"));
    if (blocked) throw Error("镜头必要能力仍无可执行路线：" + blocked.need);
    if (!step.technical_plan!.probe) continue;
    const probe = step.technical_probes?.at(-1);
    if (!probe) throw Error("缺少冻结技术方案的试拍：" + step.key);
    if(step.technical_plan!.probe.review_required&&probe.review?.result!=="pass")throw Error("高风险试拍尚未通过："+step.key);
    if (await verifyTechnicalFile(ctx, probe.ref, probe.start_frame, probe.end_frame, probe.fps) !== probe.digest)
      throw Error("技术试拍证据文件已变化：" + step.key);
  }
}

export function shotTechnicalContext(step: RunStep, batches: RunBatch[]): z.output<typeof shotTechnicalView> | undefined {
  const plan = step.technical_plan;
  if (!plan || !step.capability_plan) return undefined;
  const probe = step.technical_probes?.at(-1);
  const latest=batches.at(-1);
  const scene=step.capability_plan.scene_id;
  const batch=latest?.full_timeline ? capabilityEvidenceBatch(batches,latest,scene)
    : scene ? [...batches].reverse().find(b=>!b.full_timeline&&b.covers.length===1&&b.covers[0]===scene)??latest
    : latest;
  return { key: step.key, plan, bindings: plan.decisions.map(decision => {
    const chosen = step.capability_plan?.choices.find(choice => choice.need === decision.need);
    const candidate = step.capability_match?.results.find(item => item.need.key === decision.need)?.candidates.find(c =>
      c.slug === chosen?.slug && c.version === chosen.version && c.contract.id === chosen.route);
    const reported = !!chosen && !!step.usage?.some(u => u.slug === chosen.slug && u.version === chosen.version);
    const proof = batch?.capability_evidence?.find(e => e.goal_key === step.key && e.need === decision.need);
    return { need: decision.need, route: decision.route,
      ...(candidate && { integration: candidate.integration, readiness: candidate.readiness }),
      choice: chosen, provider_use_reported: reported,
      ...(batch && proof && { batch_evidence: { batch_id: batch.id, ref: proof.ref } }) };
  }), ...(probe && { probe }) };
}

/** Optional guarded probes are checked at actual production entry, scoped to
 * selected scenes. Other independent shots keep running. */
export async function requireReviewedProbes(ctx:Ctx,row:RunRow,covers:string[],full:boolean){
  for(const step of parseRunSteps(row.stepsJson)){
    if(!step.technical_plan?.probe?.review_required||!step.capability_plan?.scene_id||
      (!full&&!covers.includes(step.capability_plan.scene_id)))continue;
    const latest=step.technical_probes?.at(-1);
    if(latest?.review?.result!=="pass")throw Error("高风险试拍尚未通过："+step.key);
    if(await verifyTechnicalFile(ctx,latest.ref,latest.start_frame,latest.end_frame,latest.fps)!==latest.digest)
      throw Error("试拍原件已变化："+step.key);
  }
}
