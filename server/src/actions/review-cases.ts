// 审查池案件动作（docs/审查池系统归因与能力进化机制.md §9，V0.1）：
// 立案、记录发现、用户结案；只读查询。审查池只能记录与提案，结案确认由用户发起。
import { reverseStyleInputSchema, stageStyleDraftSchema } from "../../../shared/stage-style";
import { captureReverseTrial, checkReverseEvidence, requireReverseApproval } from "./lib/reverse-style";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { stepPools } from "../../../shared/design-pools";
import { parseRunSteps } from "../../../shared/execution";
import {
  causeSchema, experimentInputSchema, observationSchema, proposalInputSchema, poolFindingRefSchema, resolveDecisionSchema,
  reviewCaseKindSchema, reviewCaseRecordSchema, reviewCaseStatusSchema, reviewVerdictSchema, strengthProfileSchema,
  terminalReviewStatuses, verifiedVerdictProblem, type ReviewCaseRecord,
} from "../../../shared/review-case";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { findDesignUnit } from "./lib/design-unit-lookup";
import { parseRunBatches } from "./lib/run";

const positive = z.number().int().positive();
const text = (max: number) => z.string().trim().min(1).max(max);
const unique = <T,>(items: T[]) => [...new Set(items)];

const summarySchema = z.object({
  id: positive, kind: reviewCaseKindSchema, title: z.string(), fingerprint: z.string(), status: reviewCaseStatusSchema,
  verdict: reviewVerdictSchema, project_id: positive.nullable(), run_ids: z.array(positive),
  counts: z.object({ observations: z.number().int(), causes: z.number().int(), experiments: z.number().int() }),
  updated_at: z.string(),
});

function summary(record: ReviewCaseRecord): z.infer<typeof summarySchema> {
  return {
    id: record.id, kind: record.kind, title: record.title, fingerprint: record.fingerprint, status: record.status,
    verdict: record.verdict, project_id: record.project_id, run_ids: record.run_ids,
    counts: { observations: record.observations.length, causes: record.candidate_causes.length, experiments: record.experiments.length },
    updated_at: record.updated_at,
  };
}

async function readCase(ctx: Ctx, id: number): Promise<ReviewCaseRecord> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.reviewCases).where(eq(schema.reviewCases.id, id)).limit(1);
  if (!row) throw new Error(`案件 #${id} 不存在`);
  return reviewCaseRecordSchema.parse(JSON.parse(row.recordJson));
}

async function writeCase(ctx: Ctx, record: ReviewCaseRecord, previous?:string) {
  const parsed = reviewCaseRecordSchema.parse(record);
  const values = {
    kind: parsed.kind, status: parsed.status, projectId: parsed.project_id, fingerprint: parsed.fingerprint,
    createdAt: parsed.created_at, updatedAt: parsed.updated_at, recordJson: JSON.stringify(parsed),
  };
  const db = ctx.db<typeof schema>();
  if (!previous) await db.insert(schema.reviewCases).values({ id: parsed.id, ...values });
  else {
    const rows=await db.update(schema.reviewCases).set(values)
      .where(and(eq(schema.reviewCases.id,parsed.id),eq(schema.reviewCases.updatedAt,previous))).returning({id:schema.reviewCases.id});
    if (!rows.length) throw Error("案件已被更新，请重新读取后再写入");
  }
}

// 写入时间必须严格递增，乐观并发校验才可靠。
function nextTimestamp(previous?: string): string {
  const now = Date.now();
  const floor = previous ? Date.parse(previous) + 1 : 0;
  return new Date(Math.max(now, floor)).toISOString();
}

function assertEditable(record: ReviewCaseRecord, expected: string) {
  if (terminalReviewStatuses.includes(record.status) || record.status === "confirmed") {
    throw new Error(`案件 #${record.id} 已${record.status === "confirmed" ? "确认" : "结案"}，不能再写入；新的发现请另立案件`);
  }
  if (record.updated_at !== expected) throw new Error(`案件 #${record.id} 已被更新（当前 ${record.updated_at}），请重新读取后再写入`);
}

const proposalStateSchema = z.object({
  stale: z.boolean(), reason: z.string(), current_version: z.string().nullable(), current_content_hash: z.string().nullable(),
});

// 修订提案是否仍指向单元的当前版本：版本号或内容哈希任一变化即失效。
async function proposalState(ctx: Ctx, record: ReviewCaseRecord): Promise<z.infer<typeof proposalStateSchema> | null> {
  const proposal = record.proposal;
  if (!proposal) return null;
  try {
    const unit = await findDesignUnit(ctx, proposal.unit_id, proposal.system_id);
    const versionChanged = unit.version !== proposal.target_version;
    const contentChanged = unit.content_hash !== proposal.target_content_hash;
    const reason = versionChanged ? `单元版本已从 ${proposal.target_version} 变为 ${unit.version}` : contentChanged ? `单元内容已变化（版本仍为 ${unit.version}）` : "";
    return { stale: versionChanged || contentChanged, reason, current_version: unit.version, current_content_hash: unit.content_hash };
  } catch {
    return { stale: true, reason: `单元「${proposal.unit_id}」已不存在`, current_version: null, current_content_hash: null };
  }
}

export const reviewCaseActions = {
  listReviewCases: defineAction({
    readOnly: true,
    description: "检索审查池案件（缺陷、趋势、优势），可按类型、状态、执行单筛选，按最近更新排序并分页。只读。",
    request: z.object({
      kind: reviewCaseKindSchema.optional(), status: reviewCaseStatusSchema.optional(), run_id: positive.optional(), project_id:positive.optional(),
      limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().nonnegative().default(0),
    }),
    response: z.object({ total: z.number().int().nonnegative(), cases: z.array(summarySchema) }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.reviewCases).orderBy(desc(schema.reviewCases.updatedAt), desc(schema.reviewCases.id));
      const records = rows.map(row => reviewCaseRecordSchema.parse(JSON.parse(row.recordJson))).filter(record =>
        (!args.kind || record.kind === args.kind) && (!args.status || record.status === args.status)
        && (!args.run_id || record.run_ids.includes(args.run_id)) && (!args.project_id || record.project_id===args.project_id));
      return { total: records.length, cases: records.slice(args.offset, args.offset + args.limit).map(summary) };
    },
  }),

  getReviewCase: defineAction({
    readOnly: true,
    description: "读取一个审查池案件的完整证据链：关联执行单、批次、批注、双池结论、观察、候选归因、对照实验、优势描述、修订提案、结案记录。修订提案附带 proposal_state：单元自提案后版本或内容已变化时 stale 为 true，提案失效，需重新提出。只读。",
    request: z.object({ id: positive, verify_reverse_evidence:z.boolean().optional() }),
    response: z.object({ case: reviewCaseRecordSchema, proposal_state: proposalStateSchema.nullable(),
      style_draft:stageStyleDraftSchema.optional(),
      reverse_evidence:z.object({available:z.boolean(), issue:z.string().optional()}).optional() }),
    async handler(ctx, args) {
      const record = await readCase(ctx, args.id);
      const evidence = args.verify_reverse_evidence && record.reverse_trial
        ? await (record.resolution?.decision==="confirm" ? requireReverseApproval(ctx,record) : checkReverseEvidence(ctx,record))
          .then(()=>({available:true}),()=>({available:false,issue:"原片、试样或验收证据已变更或缺失"}))
        : undefined;
      const candidate=record.reverse_trial?.trial;
      const profile=record.strength_profile;
      const styleDraft=candidate && profile ? {stage:candidate.stage,lesson:{rule:candidate.rule,
        why:profile.goal,check_text:candidate.check,triggers:[],source_project:`优势案件 #${record.id}`,
        style_stage:candidate.stage,status:"candidate" as const,reverse_case_id:record.id}} : undefined;
      return { case: record, proposal_state: await proposalState(ctx, record),
        ...(evidence && {reverse_evidence:evidence}), ...(styleDraft && {style_draft:styleDraft}) };
    },
  }),

  openReviewCase: defineAction({
    description: "立案：从批注、审查池结论或直接观察创建缺陷、趋势或优势案件。至少提供一项证据；批注与结论所属的执行单、批次自动关联，并记录各执行单冻结任务包的哈希。同一问题指纹已有未结案件时拒绝重复立案。",
    request: z.object({
      kind: reviewCaseKindSchema,
      title: text(160),
      fingerprint: z.string().trim().max(120).default(""),
      project_id: positive.optional(),
      run_ids: z.array(positive).max(50).default([]),
      batch_ids: z.array(text(160)).max(50).default([]),
      annotation_ids: z.array(positive).max(100).default([]),
      pool_findings: z.array(poolFindingRefSchema).max(50).default([]),
      observations: z.array(observationSchema).max(100).default([]),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: positive }),
    async handler(ctx, args) {
      return audited(ctx, { module: "reviewcase", action: "立案", targetType: "review_case", targetLabel: args.title }, async () => {
        if (!args.annotation_ids.length && !args.pool_findings.length && !args.observations.length) {
          throw new Error("立案至少需要一项证据：批注、审查池结论或观察");
        }
        const db = ctx.db<typeof schema>();
        const annotationIds = unique(args.annotation_ids);
        const annotations = annotationIds.length
          ? await db.select().from(schema.annotations).where(inArray(schema.annotations.id, annotationIds)) : [];
        const missing = annotationIds.filter(id => !annotations.some(row => row.id === id));
        if (missing.length) throw new Error(`批注不存在：${missing.map(id => `#${id}`).join("、")}`);

        const runIds = unique([...args.run_ids, ...annotations.map(row => row.runId), ...args.pool_findings.map(item => item.run_id)]);
        const runs = runIds.length ? await db.select().from(schema.runs).where(inArray(schema.runs.id, runIds)) : [];
        const missingRuns = runIds.filter(id => !runs.some(row => row.id === id));
        if (missingRuns.length) throw new Error(`执行单不存在：${missingRuns.map(id => `#${id}`).join("、")}`);

        const projects = unique(runs.map(row => row.projectId));
        if (projects.length > 1) throw new Error("一个案件只能关联同一项目的执行单");
        if (args.project_id && projects.length && projects[0] !== args.project_id) throw new Error(`执行单属于项目 #${projects[0]}，与指定的项目 #${args.project_id} 不一致`);
        if (args.project_id && !projects.length) {
          const [project] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
          if (!project) throw new Error(`项目 #${args.project_id} 不存在`);
        }

        const batchesByRun = new Map(runs.map(row => [row.id, parseRunBatches(row.batchesJson).map(batch => batch.id)]));
        const knownBatches = new Set([...batchesByRun.values()].flat());
        const batchIds = unique([...args.batch_ids, ...annotations.flatMap(row => row.batchId ? [row.batchId] : [])]);
        const unknownBatches = batchIds.filter(id => !knownBatches.has(id));
        if (unknownBatches.length) throw new Error(`批次不属于关联的执行单：${unknownBatches.join("、")}`);

        const poolFindings = args.pool_findings.map(ref => {
          const run = runs.find(row => row.id === ref.run_id)!;
          const step = parseRunSteps(run.stepsJson).find(item => item.key === ref.key);
          const result = step && stepPools(step).find(item => item.activation.pool === "review")?.result;
          if (!result || result.pool !== "review") throw new Error(`执行单 #${ref.run_id} 的小目标「${ref.key}」没有审查池结论`);
          const finding = result.findings[ref.index];
          if (!finding) throw new Error(`执行单 #${ref.run_id} 的小目标「${ref.key}」没有第 ${ref.index + 1} 条审查结论`);
          return { ...ref, category: finding.category, claim: finding.claim };
        });

        const fingerprint = args.fingerprint;
        if (fingerprint) {
          const open = await db.select().from(schema.reviewCases).where(eq(schema.reviewCases.fingerprint, fingerprint));
          const active = open.find(row => row.kind === args.kind && !["confirmed", "rejected", "closed"].includes(row.status));
          if (active) throw new Error(`问题指纹「${fingerprint}」已有未结案件 #${active.id}，请在该案件中补充证据`);
        }

        const [last] = await db.select({ id: schema.reviewCases.id }).from(schema.reviewCases).orderBy(desc(schema.reviewCases.id)).limit(1);
        const at = nextTimestamp();
        const record: ReviewCaseRecord = {
          id: (last?.id ?? 0) + 1, kind: args.kind, title: args.title, fingerprint, status: "open", verdict: "undetermined",
          project_id: projects[0] ?? args.project_id ?? null, run_ids: runIds, batch_ids: batchIds, annotation_ids: annotationIds,
          pool_findings: poolFindings,
          task_pack_hashes: Object.fromEntries(runs.map(row => [String(row.id), createHash("sha256").update(row.taskPackJson).digest("hex")])),
          observations: args.observations, candidate_causes: [], experiments: [], strength_profile: null, proposal: null, lesson_ids: [],
          notes: args.note ? [{ at, text: args.note }] : [], resolution: null, created_at: at, updated_at: at,
        };
        await writeCase(ctx, record);
        ctx.invalidateQueries();
        return { id: record.id };
      }, result => ({ targetId: result.id, detail: `${args.kind} · ${args.title}` }));
    },
  }),

  recordReviewFinding: defineAction({
    description: "向办理中的案件写入观察、候选归因（整体替换）、对照实验（追加）、判定和优势描述，可同时提交用户确认。写入须带 expected_updated_at 防止覆盖；判定为已验证且指向技能、工具或设计库时，必须先记录执行层已排除的证据。",
    request: z.object({
      id: positive,
      expected_updated_at: z.iso.datetime(),
      observations: z.array(observationSchema).max(50).default([]),
      run_ids: z.array(positive).max(50).default([]),
      annotation_ids: z.array(positive).max(100).default([]),
      reverse_trial: z.object({run_id:positive, trial:reverseStyleInputSchema}).optional(),
      candidate_causes: z.array(causeSchema).max(30).optional(),
      experiments: z.array(experimentInputSchema).max(20).default([]),
      verdict: reviewVerdictSchema.optional(),
      fingerprint: z.string().trim().max(120).optional(),
      strength_profile: strengthProfileSchema.optional(),
      note: z.string().trim().max(1000).default(""),
      submit_for_approval: z.boolean().default(false),
    }),
    response: z.object({ status: reviewCaseStatusSchema, updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "reviewcase", action: "记录案件发现", targetType: "review_case", targetId: args.id }, async () => {
        const record = await readCase(ctx, args.id);
        assertEditable(record, args.expected_updated_at);
        const nothing = !args.observations.length && !args.candidate_causes && !args.experiments.length && !args.verdict
          && args.fingerprint === undefined && !args.strength_profile && !args.note && !args.submit_for_approval
          && !args.run_ids.length && !args.annotation_ids.length && !args.reverse_trial;
        if (nothing) throw new Error("没有可写入的内容");
        if (args.strength_profile && record.kind !== "strength") throw new Error("只有优势案件可以写优势描述");
        const db=ctx.db<typeof schema>();
        const annotations=args.annotation_ids.length ? await db.select().from(schema.annotations)
          .where(inArray(schema.annotations.id,unique(args.annotation_ids))) : [];
        if (annotations.length!==unique(args.annotation_ids).length) throw Error("关联批注不存在");
        const runIds=unique([...record.run_ids,...args.run_ids,...annotations.map(row=>row.runId),...(args.reverse_trial?[args.reverse_trial.run_id]:[])]);
        const runs=runIds.length ? await db.select().from(schema.runs).where(inArray(schema.runs.id,runIds)) : [];
        if (runs.length!==runIds.length) throw Error("关联执行单不存在");
        const projectIds=unique([...runs.map(row=>row.projectId),...(record.project_id?[record.project_id]:[])]);
        if (projectIds.length>1 || annotations.some(row=>row.projectId!==projectIds[0])) throw Error("案件只能关联同一项目的执行单与批注");
        const trial=args.reverse_trial;
        if (trial && (record.kind!=="strength" || !projectIds[0])) throw Error("只有逆向项目的优势案件可以登记迁移");
        const saved=trial ? await captureReverseTrial(ctx,projectIds[0]!,trial.run_id,trial.trial): record.reverse_trial;
        const linkedBatches=unique([...record.batch_ids,...annotations.flatMap(row=>row.batchId?[row.batchId]:[]),
          ...(saved?.outputs.map(item=>item.batch_id) ?? [])]);
        for (const row of annotations)
          if (row.batchId && !parseRunBatches(runs.find(run=>run.id===row.runId)!.batchesJson).some(batch=>batch.id===row.batchId))
            throw Error("关联批注不属于现有试验批次");
        const comparisonIds = unique(args.experiments.flatMap(item => item.comparison_id ? [item.comparison_id] : []));
        if (comparisonIds.length) {
          const rows = await ctx.db<typeof schema>().select({ id: schema.comparisons.id }).from(schema.comparisons).where(inArray(schema.comparisons.id, comparisonIds));
          const missing = comparisonIds.filter(id => !rows.some(row => row.id === id));
          if (missing.length) throw new Error(`方案对比不存在：${missing.map(id => `#${id}`).join("、")}`);
        }
        const at = nextTimestamp(record.updated_at);
        // 嫌疑指向单元时绑定其设计系统、当前版本与内容哈希（已填写的历史版本保持不变）
        const causes = args.candidate_causes ? await Promise.all(args.candidate_causes.map(async cause => {
          if (!cause.unit_id || (cause.unit_version && cause.unit_content_hash)) return cause;
          const unit = await findDesignUnit(ctx, cause.unit_id, cause.system_id ?? undefined);
          return { ...cause, unit_id: unit.id, system_id: unit.system_id, unit_version: cause.unit_version ?? unit.version, unit_content_hash: cause.unit_content_hash ?? unit.content_hash };
        })) : undefined;
        const next: ReviewCaseRecord = {
          ...record,
          project_id:projectIds[0] ?? null, run_ids:runIds, batch_ids:linkedBatches,
          annotation_ids:unique([...record.annotation_ids,...args.annotation_ids]),
          task_pack_hashes:{...Object.fromEntries(runs.map(row=>[String(row.id),createHash("sha256").update(row.taskPackJson).digest("hex")])),...record.task_pack_hashes},
          ...(saved && {reverse_trial:saved}),
          observations: [...record.observations, ...args.observations],
          candidate_causes: causes ?? record.candidate_causes,
          experiments: [...record.experiments, ...args.experiments.map(item => ({ ...item, at }))],
          verdict: args.verdict ?? record.verdict,
          fingerprint: args.fingerprint ?? record.fingerprint,
          strength_profile: args.strength_profile ?? record.strength_profile,
          notes: args.note ? [...record.notes, { at, text: args.note }] : record.notes,
          status: args.submit_for_approval ? "awaiting_approval" : "open",
          updated_at: at,
        };
        if (next.verdict === "verified") {
          const problem = verifiedVerdictProblem(next.candidate_causes);
          if (problem) throw new Error(problem);
        }
        if (args.submit_for_approval) {
          if (next.kind === "strength" && !next.strength_profile) throw new Error("优势案件提交确认前需要写明五元描述");
          if (next.kind !== "strength" && next.verdict === "undetermined") throw new Error("未定位的案件不能提交确认，可以直接结案");
        }
        await writeCase(ctx, next, record.updated_at);
        ctx.invalidateQueries();
        return { status: next.status, updated_at: at };
      });
    },
  }),

  resolveReviewCase: defineAction({
    description: "用户结案：确认（confirm，案件须为待确认）、驳回（reject）或结案（close）。优势案件确认需要至少一条保留类（keep）批注和一次支持结论的对照实验。只在用户明确决定后调用；可同时关联沉淀的经验。",
    request: z.object({
      id: positive,
      expected_updated_at: z.iso.datetime(),
      decision: resolveDecisionSchema,
      note: text(1000),
      lesson_ids: z.array(positive).max(50).default([]),
    }),
    response: z.object({ status: reviewCaseStatusSchema, updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "reviewcase", action: "案件结案", targetType: "review_case", targetId: args.id }, async () => {
        const record = await readCase(ctx, args.id);
        if (terminalReviewStatuses.includes(record.status)) throw new Error(`案件 #${record.id} 已结案`);
        if (record.status === "confirmed" && args.decision !== "close") throw new Error(`案件 #${record.id} 已确认，只能结案`);
        if (record.updated_at !== args.expected_updated_at) throw new Error(`案件 #${record.id} 已被更新（当前 ${record.updated_at}），请重新读取后再结案`);
        const db = ctx.db<typeof schema>();
        if (args.decision === "confirm") {
          if (record.status !== "awaiting_approval") throw new Error("只有待确认的案件可以确认");
          const state = await proposalState(ctx, record);
          if (state?.stale) throw new BusinessError(`修订提案已失效：${state.reason}。请重新评估，再用 proposeUnitRevision 重新提出`);
          if (record.reverse_trial) await requireReverseApproval(ctx,record);
          if (record.kind === "strength") {
            const keepRows = record.annotation_ids.length
              ? (await db.select().from(schema.annotations).where(inArray(schema.annotations.id, record.annotation_ids))).filter(row => row.kind === "keep")
              : [];
            if (!keepRows.length) throw new Error("优势沉淀需要用户的保留类（keep）批注");
            if (!record.experiments.some(item => item.outcome === "supports")) throw new Error("优势沉淀需要至少一次支持结论的对照实验");
          }
        }
        const lessonIds = unique(args.lesson_ids);
        if (lessonIds.length) {
          const rows = await db.select({ id: schema.lessons.id }).from(schema.lessons).where(inArray(schema.lessons.id, lessonIds));
          const missing = lessonIds.filter(id => !rows.some(row => row.id === id));
          if (missing.length) throw new Error(`经验不存在：${missing.map(id => `#${id}`).join("、")}`);
        }
        const at = nextTimestamp(record.updated_at);
        const status = ({ confirm: "confirmed", reject: "rejected", close: "closed" } as const)[args.decision];
        const next: ReviewCaseRecord = {
          ...record, status, lesson_ids: unique([...record.lesson_ids, ...lessonIds]),
          resolution: record.reverse_trial && args.decision==="close" && record.resolution?.decision==="confirm" ? record.resolution
            : { decision: args.decision, note: args.note, by: "user", at }, updated_at: at,
        };
        await writeCase(ctx, next, record.updated_at);
        ctx.invalidateQueries();
        return { status, updated_at: at };
      }, result => ({ detail: `${args.decision} → ${result.status} · ${args.note.slice(0, 120)}` }));
    },
  }),

  proposeUnitRevision: defineAction({
    description: "审查池为未结案件提出单元修订提案：绑定单元当前的版本和内容哈希，写明改什么、不改什么、可能的副作用、回退办法和验收标准，案件转为待确认。缺陷和趋势案件的判定不能是未定位，提案单元必须出现在候选归因中且未被排除。确认前单元版本或内容发生变化，提案即失效，需重新提出；再次调用会替换原提案。",
    request: z.object({ id: positive, expected_updated_at: z.iso.datetime(), proposal: proposalInputSchema, note: z.string().trim().max(1000).default("") }),
    response: z.object({ status: reviewCaseStatusSchema, updated_at: z.iso.datetime(), target_version: z.string(), target_content_hash: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "reviewcase", action: "提出修订提案", targetType: "review_case", targetId: args.id }, async () => {
        const record = await readCase(ctx, args.id);
        assertEditable(record, args.expected_updated_at);
        const unit = await findDesignUnit(ctx, args.proposal.unit_id, args.proposal.system_id);
        if (record.kind !== "strength") {
          if (record.verdict === "undetermined") throw new BusinessError("未定位的案件不能提出修订提案，请先记录判定");
          const suspected = record.candidate_causes.some(cause => cause.unit_id === unit.id && cause.confidence !== "ruled_out");
          if (!suspected) throw new BusinessError(`单元「${unit.id}」不在案件的候选归因中（或已被排除），请先记录归因证据`);
        }
        const at = nextTimestamp(record.updated_at);
        const p = args.proposal;
        const next: ReviewCaseRecord = {
          ...record,
          proposal: {
            unit_id: unit.id, system_id: unit.system_id, target_version: unit.version, target_content_hash: unit.content_hash,
            change: p.change, not_changed: p.not_changed, side_effects: p.side_effects, rollback: p.rollback, acceptance: p.acceptance, at,
          },
          status: "awaiting_approval",
          notes: args.note ? [...record.notes, { at, text: args.note }] : record.notes,
          updated_at: at,
        };
        await writeCase(ctx, next, record.updated_at);
        ctx.invalidateQueries();
        return { status: "awaiting_approval" as const, updated_at: at, target_version: unit.version, target_content_hash: unit.content_hash };
      }, result => ({ detail: `${args.proposal.unit_id} @ ${result.target_version}` }));
    },
  }),
} satisfies ActionsModule;
