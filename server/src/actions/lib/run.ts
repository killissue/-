import {referenceEvidenceSchema} from "../../../../shared/reference-measurement";
import {performanceEvidence} from "../../../../shared/performance-evidence";
import { capabilityEvidenceSchema } from "../../../../shared/capability-match";
import { directorReferenceSchema, parsedDirectorReference } from "../../../../shared/director-reference";
import { annotationPaperSchema, parsedAnnotationPaper } from "../../../../shared/annotation-paper";
import {motionReferenceSchema} from "../../../../shared/design-sketch";
import { narrationBeatsSchema } from "../../../../shared/review-beats";
import { sceneAssemblySchema } from "../../../../shared/scene-assembly.mjs";
import { contactAudioReceiptSchema } from "../../../../shared/contact-audio";
// 由 server/src/actions.ts 原样迁出（拆分第 3 组，2026-11-22），逻辑未改。
import { eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import type { RunIntent } from "../../../../shared/run-mode";
import { annotationDesignResourcesSchema } from "../../../../shared/annotation-resources";
import { reviewGeometrySchema } from "../../../../shared/review-geometry";
import { audioAnchorSchema, audioTimelineMatchesOutputs, reviewAudioSchema } from "../../../../shared/review-audio";
import { audioSyncMatchesOutputs, audioSyncSchema } from "../../../../shared/audio-sync";
import { goalSummary, parseRunSteps, runStepsSchema, runWorkflow, workflowSchema } from "../../../../shared/execution";
import { finalOnlyReviewOutputs, finalReviewBatchId } from "../../../../shared/review-timeline";
import { matchesBatchCloseout } from "../../../../shared/run-closeout";
import * as schema from "../../schema";
import { asRecord, parseJsonArray } from "./parse";

export const runOutputSchema = z.object({ label: z.string(), ref: z.string() });

export function parseRunOutputs(raw: string): z.infer<typeof runOutputSchema>[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o) return [];
    return [
      {
        label: typeof o.label === "string" ? o.label : "",
        ref: typeof o.ref === "string" ? o.ref : "",
      },
    ];
  });
}

export const runCheckResultSchema = z.object({
  check: z.string(),
  result: z.enum(["pass", "fail"]),
  note: z.string(),
});

export type RunRow = typeof schema.runs.$inferSelect;

const reviewEditSuffix = " · 剪辑版";
const reviewEditSuffixes = /(?: · 剪辑版)+$/u;

export function reviewEditTitle(sourceTitle: string) {
  return sourceTitle.replace(reviewEditSuffixes, "").slice(0, 150).trimEnd() + reviewEditSuffix;
}

export function restoredRunTitle(title: string, taskPackJson: string) {
  if (!title.endsWith(reviewEditSuffix + reviewEditSuffix)) return title;
  try {
    const pack = asRecord(JSON.parse(taskPackJson));
    const edit = asRecord(pack?.review_edit);
    if (typeof edit?.id === "string") return title.replace(reviewEditSuffixes, reviewEditSuffix);
  } catch { /* Some older snapshots do not contain valid JSON. */ }
  return title;
}

export function parseRunCheckResults(
  raw: string,
): z.infer<typeof runCheckResultSchema>[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o) return [];
    return [
      {
        check: typeof o.check === "string" ? o.check : "",
        result: o.result === "fail" ? ("fail" as const) : ("pass" as const),
        note: typeof o.note === "string" ? o.note : "",
      },
    ];
  });
}

export const batchChecksSchema = z.array(z.object({
  check: z.string().trim().min(1).max(200),
  result: z.enum(["pass", "fail", "manual"]),
  note: z.string().trim().min(1).max(800),
  evidence: z.string().trim().min(1).max(2000).optional(),
})).max(50).refine(checks => new Set(checks.map(check => check.check)).size === checks.length, "批次检查名称不能重复");

export const runBatchSchema = z.object({
  id: z.string(),
  at: z.string(),
  note: z.string(),
  outputs: z.array(runOutputSchema),
  covers: z.array(z.string()),
  responds_to: z.array(z.number()),
  // Missing entries are unknown historical versions, never inferred from today's requirement.
  response_versions: z.record(z.string().regex(/^[1-9]\d*$/), z.number().int().positive()).default({}),
  checks: batchChecksSchema.optional(),
  capability_evidence: capabilityEvidenceSchema.optional(),
  reference_evidence: referenceEvidenceSchema.optional(),
  performance_evidence: performanceEvidence.optional(),
  scene_assemblies: z.array(sceneAssemblySchema).max(16).optional(),
  contact_audio: contactAudioReceiptSchema.optional(),
  narration_beats: narrationBeatsSchema.optional(),
  audio_sync: audioSyncSchema.optional(),
  audio_timeline: reviewAudioSchema.optional(),
  full_timeline: z.literal(true).optional(),
  reviewed_at: z.iso.datetime().optional(),
});

export type RunBatch = z.infer<typeof runBatchSchema>;

export function responseVersions(value: unknown, respondsTo: number[]): Record<string, number> {
  const record = asRecord(value);
  if (!record) return {};
  return Object.fromEntries(Object.entries(record).filter((entry): entry is [string, number] => {
    const [id, version] = entry;
    return /^[1-9]\d*$/.test(id) && respondsTo.includes(Number(id)) && typeof version === "number" && Number.isSafeInteger(version) && version > 0;
  }));
}

export function parseRunBatches(raw: string): RunBatch[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o || typeof o.id !== "string") return [];
    const ids = Array.isArray(o.respondsTo) ? o.respondsTo : Array.isArray(o.responds_to) ? o.responds_to : [];
    const respondsTo = ids.filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0);
    const checks = batchChecksSchema.safeParse(o.checks);
    const castEvidence=performanceEvidence.safeParse(o.performance_evidence);
    const capEvidence = capabilityEvidenceSchema.safeParse(o.capability_evidence);
    const referenceEvidence = referenceEvidenceSchema.safeParse(o.reference_evidence);
    const assemblies = z.array(sceneAssemblySchema).max(16).safeParse(o.scene_assemblies);
    const narrationBeats = narrationBeatsSchema.safeParse(o.narration_beats);
    const contactAudio = contactAudioReceiptSchema.safeParse(o.contact_audio);
    const sound = audioSyncSchema.safeParse(o.audio_sync);
    const tracks = reviewAudioSchema.safeParse(o.audio_timeline);
    const reviewedAt = z.iso.datetime().safeParse(o.reviewed_at);
    const outputs = parseRunOutputs(JSON.stringify(o.outputs ?? []));
    return [
      {
        id: o.id,
        at: typeof o.at === "string" ? o.at : "",
        note: typeof o.note === "string" ? o.note : "",
        outputs,
        covers: Array.isArray(o.covers)
          ? (o.covers as unknown[]).filter(
              (x): x is string => typeof x === "string",
            )
          : [],
        responds_to: respondsTo,
        response_versions: responseVersions(o.response_versions ?? o.responseVersions, respondsTo),
        ...(checks.success ? { checks: checks.data } : {}),
        ...(castEvidence.success&&outputs.some(o=>o.ref===castEvidence.data.ref)&&outputs.some(o=>o.ref===castEvidence.data.receipt_ref)?{performance_evidence:castEvidence.data}:{}),
        ...(capEvidence.success ? {capability_evidence:capEvidence.data} : {}),
        ...(referenceEvidence.success ? {reference_evidence:referenceEvidence.data} : {}),
        ...(assemblies.success ? { scene_assemblies:assemblies.data.filter(item => outputs.some(output=>output.ref===item.output.ref)) } : {}),
        ...(narrationBeats.success && outputs.filter(output => output.ref === narrationBeats.data.ref).length === 1 ? { narration_beats: narrationBeats.data } : {}),
        ...(contactAudio.success && outputs.some(output => output.ref === contactAudio.data.ref) ? { contact_audio: contactAudio.data } : {}),
        ...(sound.success && audioSyncMatchesOutputs(sound.data,outputs) ? { audio_sync:sound.data } : {}),
        ...(tracks.success && audioTimelineMatchesOutputs(tracks.data,outputs) ? { audio_timeline:tracks.data } : {}),
        ...(o.full_timeline === true ? { full_timeline: true as const } : {}),
        ...(reviewedAt.success ? { reviewed_at: reviewedAt.data } : {}),
      },
    ];
  });
}

export function storedRunBatch(batch: RunBatch) {
  const { responds_to, ...fields } = batch;
  return { ...fields, respondsTo: responds_to };
}

export function reviewSourceBatches(run: RunRow) {
  const batches = parseRunBatches(run.batchesJson);
  if (run.status !== "done") return batches;
  const outputs = finalOnlyReviewOutputs(batches, parseRunOutputs(run.outputsJson));
  return outputs.length ? [...batches, {
    id: finalReviewBatchId, at: "", note: "最终交付", outputs, covers: [],
    responds_to: [], response_versions: {}, full_timeline: true as const,
  }] : batches;
}

export function verifyBatchCheckRefs(checks: z.infer<typeof batchChecksSchema>, outputs: RunBatch["outputs"]) {
  for (const check of checks) {
    if (check.result !== "manual" && !check.evidence) throw new Error(`检查「${check.check}」缺少实测依据`);
    if (check.evidence && !outputs.some(output => output.ref === check.evidence)) throw new Error(`检查「${check.check}」的依据不属于该批次`);
  }
}

export const visualAnchorSchema = z.object({
  frame: z.number().int().nonnegative(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  output_ref: z.string().min(1),
  media_time: z.number().nonnegative().nullable().default(null),
  geometry: reviewGeometrySchema.optional(),
  motion_reference:motionReferenceSchema.optional(),
});

export const annotationCommentSchema = z.object({
  id: z.number(), annotation_id: z.number(), author: z.string(), body: z.string(),
  kind: z.enum(["note", "previous_requirement"]), req_version: z.number(), created_at: z.string(),
  design_resources: annotationDesignResourcesSchema,
  design_paper: annotationPaperSchema.optional(),
  director_reference: directorReferenceSchema.optional(),
});

export function parsedAnchor(json: string) {
  try { const parsed = visualAnchorSchema.safeParse(JSON.parse(json)); return parsed.success ? parsed.data : null; }
  catch { return null; }
}

export function parsedAudioAnchor(json:string) {
  try { const parsed=audioAnchorSchema.safeParse(JSON.parse(json)); return parsed.success ? parsed.data : undefined; }
  catch { return undefined; }
}

export function parsedAnnotationResources(json: string) {
  const parsed = annotationDesignResourcesSchema.safeParse(parseJsonArray(json));
  return parsed.success ? parsed.data : [];
}

export function commentOut(row: typeof schema.annotationComments.$inferSelect) {
  return { id: row.id, annotation_id: row.annotationId, author: row.author, body: row.body,
    kind: row.kind, req_version: row.reqVersion, created_at: row.createdAt.toISOString(),
    design_resources: parsedAnnotationResources(row.designResourcesJson),
    design_paper: parsedAnnotationPaper(row.designPaperJson),
    director_reference: parsedDirectorReference(row.directorReferenceJson) };
}

export const annotationOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  run_id: z.number(),
  batch_id: z.string().nullable(),
  output_label: z.string(),
  anchor: visualAnchorSchema.nullable(),
  audio_anchor:audioAnchorSchema.optional(),
  comments: z.array(annotationCommentSchema),
  address: z.string(),
  kind: z.enum(["problem", "change", "keep"]),
  text: z.string(),
  // 时间线点选插入载荷：提示词（重渲指令）与着重技能（能力 slug + 名称，无技能为 ""/null）
  prompt: z.string(),
  skill_id: z.string(),
  skill_name: z.string().nullable(),
  design_resources: annotationDesignResourcesSchema,
  design_paper: annotationPaperSchema.optional(),
  director_reference: directorReferenceSchema.optional(),
  // 来源 live 实时 / preset 预置（规划标记转入）+ 来源标记名；blocking 为派生：open 且（实时批注 或 预置带 prompt 指令）时阻断完成
  origin: z.enum(["live", "preset"]),
  source_mark: z.string(),
  blocking: z.boolean(),
  // 要求版本：req_version 当前要求版本（新建 1，改要求递增）；handled_req_version 最近一次处理/确认针对的版本（0=未处理过）
  req_version: z.number(),
  handled_req_version: z.number(),
  status: z.enum(["open", "addressed", "resolved"]),
  created_at: z.string(),
  addressed_at: z.string().nullable(),
  resolved_at: z.string().nullable(),
});

export type AnnotationRow = typeof schema.annotations.$inferSelect;

/** 过期处理派生：已 addressed/resolved 但处理针对的是旧要求版本（handled < req）——旧版本的确认不算数 */
export function annotationStaleHandled(row: Pick<AnnotationRow, "status" | "handledReqVersion" | "reqVersion">): boolean {
  return (
    (row.status === "addressed" || row.status === "resolved") &&
    row.handledReqVersion < row.reqVersion
  );
}

/** 阻断派生：open 状态下——实时批注恒阻断；预置批注中带 prompt 的是指令（阻断），仅带 skillId 的是强调（不阻断）；另：过期处理（addressed/resolved 但 handled 版本落后）同样阻断 */
export function annotationBlocking(row: Pick<AnnotationRow, "status" | "handledReqVersion" | "reqVersion" | "origin" | "prompt">): boolean {
  if (annotationStaleHandled(row)) return true;
  if (row.status !== "open") return false;
  if (row.origin === "live") return true;
  return row.prompt.trim() !== "";
}

export function annotationOut(row: AnnotationRow, skillName: string | null = null, comments: z.infer<typeof annotationCommentSchema>[] = []) {
  const audio=parsedAudioAnchor(row.anchorJson);
  return {
    id: row.id,
    project_id: row.projectId,
    run_id: row.runId,
    batch_id: row.batchId ?? null,
    output_label: row.outputLabel,
    anchor: audio ? null : parsedAnchor(row.anchorJson),
    ...(audio ? {audio_anchor:audio} : {}),
    comments,
    address: row.address,
    kind: row.kind,
    text: row.text,
    prompt: row.prompt,
    skill_id: row.skillId,
    skill_name: row.skillId ? skillName : null,
    design_resources: parsedAnnotationResources(row.designResourcesJson),
    design_paper: parsedAnnotationPaper(row.designPaperJson),
    director_reference: parsedDirectorReference(row.directorReferenceJson),
    origin: row.origin,
    source_mark: row.sourceMark,
    blocking: annotationBlocking(row),
    req_version: row.reqVersion,
    handled_req_version: row.handledReqVersion,
    status: row.status,
    created_at: row.createdAt.toISOString(),
    addressed_at: row.addressedAt ? row.addressedAt.toISOString() : null,
    resolved_at: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

/** 从任务包快照 JSON 里取摘要：场景数、设计系统、checks 全量（完成校验与界面逐项回写都用它） */
export function snapshotInfo(taskPackJson: string): {
  scene_count: number;
  design_system_name: string | null;
  checks: string[];
  check_scope: "legacy" | "run";
} {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(taskPackJson);
  } catch {
    parsed = null;
  }
  const o = asRecord(parsed);
  const scenes = o && Array.isArray(o.scenes) ? o.scenes : [];
  const checks =
    o && Array.isArray(o.checks)
      ? (o.checks as unknown[]).filter(
          (x): x is string => typeof x === "string",
        )
      : [];
  const dsRec = o ? asRecord(o.designSystem) : null;
  return {
    scene_count: scenes.length,
    design_system_name:
      dsRec && typeof dsRec.name === "string" ? dsRec.name : null,
    checks,
    check_scope: o?.check_scope === "run" ? "run" as const : "legacy" as const,
  };
}

// 保留历史批次本身的验收时间，但错配的结单不能借用它显示为已验收。
export function workflowDelivery(row: RunRow, batch: RunBatch | undefined) {
  if (row.status === "done" && batch && !matchesBatchCloseout(batch, parseRunOutputs(row.outputsJson))) return undefined;
  return batch;
}

export function runOut(
  row: RunRow,
  projectName: string,
  annotationCounts: {
    open: number;
    addressed: number;
    total: number;
    blocking: number;
  } = {
    open: 0,
    addressed: 0,
    total: 0,
    blocking: 0,
  },
  // 漂移状态（纯派生展示）：快照指纹与项目当前规划指纹比对——
  // same 一致 / drifted 已漂移（规划已变更）/ unknown 任一侧指纹不可算（项目已删或快照损坏）
  drift: "same" | "drifted" | "unknown" = "unknown",
) {
  const info = snapshotInfo(row.taskPackJson);
  const batches = parseRunBatches(row.batchesJson);
  const steps = parseRunSteps(row.stepsJson);
  return {
    id: row.id,
    project_id: row.projectId,
    project_name: projectName,
    title: row.title,
    purpose: runPurpose(row.taskPackJson),
    run_intent: runIntent(row.taskPackJson),
    status: row.status,
    claimed_by: row.claimedBy,
    claimed_at: row.claimedAt ? row.claimedAt.toISOString() : null,
    started_at: row.startedAt ? row.startedAt.toISOString() : null,
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    summary: row.summary,
    outputs: parseRunOutputs(row.outputsJson),
    check_results: parseRunCheckResults(row.checkResultsJson),
    batches,
    steps,
    workflow: runWorkflow(row.status, steps, annotationCounts.blocking, annotationCounts.addressed, workflowDelivery(row, batches.at(-1)), row.failureReason),
    open_annotation_count: annotationCounts.open,
    addressed_annotation_count: annotationCounts.addressed,
    annotation_count: annotationCounts.total,
    blocking_annotation_count: annotationCounts.blocking,
    failure_reason: row.failureReason,
    scene_count: info.scene_count,
    design_system_name: info.design_system_name,
    checks: info.checks,
    check_scope: info.check_scope,
    drift,
    task_pack_json: row.taskPackJson,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const runProgressQueries = ["runs", "index", "logs", "sketch-renders", "step-capabilities"] as const;

export function runPurpose(taskPack: string): "production" | "sketch" {
  try { return asRecord(JSON.parse(taskPack))?.purpose === "sketch" ? "sketch" : "production"; }
  catch { return "production"; }
}

// 执行单用途（全局入口 work/pretrain）：只在创建时由 createRun 写入任务包快照的 run_intent 字段；
// 返回 null 表示该执行单没有写过这个字段（本功能上线前创建的旧执行单），不强行补一个默认值。
export function runIntent(taskPack: string): RunIntent | null {
  try { const value = asRecord(JSON.parse(taskPack))?.run_intent; return value === "pretrain" ? "pretrain" : value === "work" ? "work" : null; }
  catch { return null; }
}

export const runOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  project_name: z.string(),
  title: z.string(),
  purpose: z.enum(["production", "sketch"]),
  // 全局入口用途：work 工作模式 / pretrain 预训练；null 为未保存用途的旧执行单
  run_intent: z.enum(["work", "pretrain"]).nullable(),
  status: z.enum(["pending", "claimed", "running", "done", "failed"]),
  claimed_by: z.string(),
  claimed_at: z.string().nullable(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  summary: z.string(),
  outputs: z.array(runOutputSchema),
  check_results: z.array(runCheckResultSchema),
  batches: z.array(runBatchSchema),
  steps: runStepsSchema,
  workflow: workflowSchema,
  open_annotation_count: z.number(),
  addressed_annotation_count: z.number(),
  annotation_count: z.number(),
  blocking_annotation_count: z.number(),
  failure_reason: z.string(),
  scene_count: z.number(),
  design_system_name: z.string().nullable(),
  checks: z.array(z.string()),
  check_scope: z.enum(["run", "legacy"]),
  // 漂移状态：same 与当前规划一致 / drifted 规划已变更 / unknown 不可判定（纯派生，不存状态）
  drift: z.enum(["same", "drifted", "unknown"]),
  task_pack_json: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export async function getRunRow(ctx: Ctx, id: number): Promise<RunRow> {
  const db = ctx.db<typeof schema>();
  const [row] = await db
    .select()
    .from(schema.runs)
    .where(eq(schema.runs.id, id))
    .limit(1);
  if (!row) throw new Error(`执行单 #${id} 不存在`);
  return row;
}

export async function activePoolGoal(ctx: Ctx, runId: number, key: string) {
  const run = await getRunRow(ctx, runId);
  const steps = parseRunSteps(run.stepsJson);
  return { run, steps, step: selectPoolGoal(run, steps, key) };
}

export function selectPoolGoal(run: Pick<RunRow, "id" | "status">, steps: ReturnType<typeof parseRunSteps>, key: string) {
  const runId = run.id;
  if (run.status !== "running" && run.status !== "claimed" && run.status !== "pending")
    throw new Error(`执行单 #${runId} 已处于终态 ${run.status}，小目标只读`);
  const { current, leaves } = goalSummary(steps);
  const claim = run.status === "pending" ? `请先调用 claimRun 领取执行单 #${runId}（claimed 或 running 均可），` : "";
  if (!steps.length) throw new Error(`${claim}请用 planRunSteps 拆分小目标，再用 updateRunStep 将叶目标设为 running`);
  if (current && current.key === key && !claim) return current;
  const target = steps.find(item => item.key === key);
  const reason = !target ? `小目标 key=${key} 不存在`
    : !leaves.includes(target) ? `key=${key} 是分组，不能直接使用双池` : `叶目标 ${key} 当前为 ${target.status}`;
  const next = current ? `正在执行的叶目标 key=${current.key}，请使用该 key`
    : `请先开始要使用双池的小目标，调用 updateRunStep 设为 running。叶目标 key（状态）为 ${leaves.map(s => `${s.key}（${s.status}）`).join("、")}`;
  throw new Error(`${claim}${reason}。${next}`);
}

// ---------- 总览索引（渐进式披露 + 目录即注册表） ----------
// getIndex 的三层结构：root（根索引：系统名与读法）→ groups（按原语分组：
// 项目 / 能力 / 设计系统 / 指南 / 经验 / 执行单 / 三维配方）→ entities（实体指针：
// 只有名称、一句话、状态、计数与引用，不带全文）。载荷刻意远小于 exportAll：
// 全文一律按指针去对应动作/模块取（listDesignSystems / listGuides 等）。
export const indexEntitySchema = z.object({
  ref: z.string(),
  name: z.string(),
  status: z.string(),
  blurb: z.string(),
  meta: z.string(),
});

export const indexGroupSchema = z.object({
  key: z.string(),
  label: z.string(),
  blurb: z.string(),
  module: z.string(),
  pointer: z.string(),
  count: z.number(),
  subgroups: z.array(z.object({ label: z.string(), count: z.number() })),
  entities: z.array(indexEntitySchema),
});

export const indexResponseSchema = z.object({
  root: z.object({
    name: z.string(),
    generated_at: z.string(),
    note: z.string(),
  }),
  groups: z.array(indexGroupSchema),
});

/** 一句话摘要：截断到 n 字（索引层纪律——只给一句话，不给全文） */
export function briefText(s: string, n = 80): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}
