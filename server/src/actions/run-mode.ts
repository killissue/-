// 双模式第一阶段（路线图阶段 F）：执行单的调试 / 极速模式、检查点与切换记录。
// 只记录执行策略和状态快照，不复制项目、资源或意图；两种模式共享同一张执行单。
import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { parseRunSteps } from "../../../shared/execution";
import {
  checkpointSchema, checkpointStageSchema, DEFAULT_RUN_MODE, DEFAULT_RUN_POLICIES, modeSwitchSchema, runModeLabels, runModeRecordSchema,
  runModeSchema, runPolicySchema, runSnapshotSchema, snapshotDrift,
  type RunCheckpoint, type RunModeRecord, type RunSnapshot, type UnitLock,
} from "../../../shared/run-mode";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { findDesignUnit } from "./lib/design-unit-lookup";
import { getRunRow, parseRunBatches, runIntent, type RunRow } from "./lib/run";

const positive = z.number().int().positive();
const queries = ["run-mode", "runs", "logs"] as const;
const unitRefSchema = z.object({ id: z.string().trim().min(1).max(200), system_id: z.string().trim().min(1).max(80).optional() });

export function nextTimestamp(previous?: string): string {
  const floor = previous ? Date.parse(previous) + 1 : 0;
  return new Date(Math.max(Date.now(), floor)).toISOString();
}

export async function loadRecord(ctx: Ctx, run: RunRow): Promise<{ record: RunModeRecord; stored: boolean }> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.runModes).where(eq(schema.runModes.runId, run.id)).limit(1);
  if (row) return { record: runModeRecordSchema.parse(JSON.parse(row.recordJson)), stored: true };
  const now = new Date(run.createdAt).toISOString();
  // 执行单用途决定首次触碰时的初始策略：work 工作模式复用极速（production）策略，
  // pretrain 预训练模式复用调试（debug）策略；没写过 run_intent 的旧执行单沿用原有默认（调试）。
  const intent = runIntent(run.taskPackJson);
  const initialMode = intent === "pretrain" ? "debug" as const : intent === "work" ? "production" as const : DEFAULT_RUN_MODE;
  return {
    stored: false,
    record: { run_id: run.id, project_id: run.projectId, mode: initialMode, policy: DEFAULT_RUN_POLICIES[initialMode], checkpoints: [], switches: [], attempts: [], overrides: [], pretrain_processed_batches: [], created_at: now, updated_at: now },
  };
}

export async function saveRecord(ctx: Ctx, record: RunModeRecord, stored: boolean, previousUpdatedAt: string) {
  const parsed = runModeRecordSchema.parse(record);
  const db = ctx.db<typeof schema>();
  const values = { mode: parsed.mode, updatedAt: parsed.updated_at, recordJson: JSON.stringify(parsed) };
  if (!stored) {
    await db.insert(schema.runModes).values({ runId: parsed.run_id, projectId: parsed.project_id, ...values });
    return;
  }
  const done = await db.update(schema.runModes).set(values)
    .where(and(eq(schema.runModes.runId, parsed.run_id), eq(schema.runModes.updatedAt, previousUpdatedAt))).returning({ runId: schema.runModes.runId });
  if (!done.length) throw new BusinessError("执行模式记录已被修改，请刷新后再操作");
}

// strict：用户指定的单元找不到或有歧义时直接报错；沿用旧锁定时找不到记为 missing（作为漂移报告）。
async function resolveLocks(ctx: Ctx, refs: { id: string; system_id?: string | undefined }[], strict = false): Promise<UnitLock[]> {
  const locks: UnitLock[] = [];
  for (const ref of refs) {
    try {
      const unit = await findDesignUnit(ctx, ref.id, ref.system_id);
      locks.push({ unit_id: unit.id, system_id: unit.system_id, version: unit.version, content_hash: unit.content_hash, status: unit.status });
    } catch (error) {
      if (strict || !(error instanceof BusinessError)) throw error;
      locks.push({ unit_id: ref.id, system_id: ref.system_id ?? "core", version: "", content_hash: "missing", status: "missing" });
    }
  }
  return locks;
}

async function currentSnapshot(ctx: Ctx, run: RunRow, unitRefs: { id: string; system_id?: string | undefined }[], strict = false): Promise<RunSnapshot> {
  const db = ctx.db<typeof schema>();
  const intents = await db.select().from(schema.intentContracts)
    .where(and(eq(schema.intentContracts.projectId, run.projectId), inArray(schema.intentContracts.status, ["proposed", "confirmed"])))
    .orderBy(schema.intentContracts.id);
  const changes = await db.select().from(schema.changeRequests)
    .where(and(eq(schema.changeRequests.runId, run.id), inArray(schema.changeRequests.status, ["planned", "needs_approval"])))
    .orderBy(schema.changeRequests.id);
  const [latest] = await db.select({ versionNo: schema.projectVersions.versionNo }).from(schema.projectVersions)
    .where(eq(schema.projectVersions.projectId, run.projectId)).orderBy(desc(schema.projectVersions.versionNo)).limit(1);
  const steps = parseRunSteps(run.stepsJson);
  return runSnapshotSchema.parse({
    intents: intents.map(row => ({ id: row.id, target: row.target, version: row.version, status: row.status, updated_at: row.updatedAt })),
    open_changes: changes.map(row => ({ id: row.id, status: row.status })),
    task_pack_hash: createHash("sha256").update(run.taskPackJson).digest("hex"),
    project_version: latest?.versionNo ?? 0,
    batch_ids: parseRunBatches(run.batchesJson).map(batch => batch.id),
    steps: steps.map(step => ({ key: step.key, status: step.status })),
    unit_locks: await resolveLocks(ctx, unitRefs, strict),
  });
}

// 安全暂停点：没有正在执行的小目标，也没有已登记但尚未回报结果的受控修改。
function safePointBlockers(run: RunRow, snapshot: RunSnapshot): string[] {
  const out: string[] = [];
  if (run.status === "done" || run.status === "failed") out.push(`执行单已${run.status === "done" ? "完成" : "失败"}，不能再设检查点或切换模式`);
  const running = snapshot.steps.filter(step => step.status === "running").map(step => step.key);
  if (running.length) out.push(`小目标 ${running.join("、")} 正在执行，请先完成、暂停（waiting）或标记失败`);
  const planned = snapshot.open_changes.filter(change => change.status === "planned").map(change => `#${change.id}`);
  if (planned.length) out.push(`受控修改 ${planned.join("、")} 已登记但未回报结果，请先回报或取消`);
  return out;
}

function switchRisks(snapshot: RunSnapshot, to: "debug" | "production"): string[] {
  const out: string[] = [];
  for (const unit of snapshot.unit_locks) {
    if (unit.status === "deprecated") out.push(`设计单元 ${unit.unit_id} 已废弃`);
    else if (unit.status === "candidate" && to === "production") out.push(`设计单元 ${unit.unit_id} 尚未验证（candidate），极速模式默认不引用`);
  }
  for (const change of snapshot.open_changes) if (change.status === "needs_approval") out.push(`受控修改 #${change.id} 等待用户确认`);
  for (const intent of snapshot.intents) if (intent.status === "proposed") out.push(`意图契约 #${intent.id}（${intent.target}）尚未确认`);
  return out;
}

const lockRefs = (checkpoint: RunCheckpoint | undefined) => (checkpoint?.snapshot.unit_locks ?? []).map(lock => ({ id: lock.unit_id, system_id: lock.system_id }));

const stateSchema = z.object({
  record: runModeRecordSchema,
  current: runSnapshotSchema,
  latest_checkpoint: checkpointSchema.nullable(),
  // 当前状态与最新检查点的差异；为空表示停在该检查点上
  drift: z.array(z.string()),
  // 不能设检查点或切换的原因
  blockers: z.array(z.string()),
  can_switch: z.boolean(),
});

export const runModeActions = {
  getRunMode: defineAction({
    description: "读取执行单当前的执行模式（debug 调试 / production 极速）与执行策略，检查点和切换记录，当前状态快照（意图契约版本、未结受控修改、任务包、剧本版本、交付批次、小目标状态、锁定的设计单元），与最新检查点的差异，以及能否切换。从未设置过的执行单为调试模式。只读。",
    request: z.object({ run_id: positive }),
    response: stateSchema,
    async handler(ctx, args) {
      const run = await getRunRow(ctx, args.run_id);
      const { record } = await loadRecord(ctx, run);
      const latest = record.checkpoints.at(-1);
      const current = await currentSnapshot(ctx, run, lockRefs(latest));
      const blockers = safePointBlockers(run, current);
      const drift = latest ? snapshotDrift(latest.snapshot, current) : [];
      const fresh = current.steps.every(step => step.status === "pending") && !current.batch_ids.length;
      const can_switch = !blockers.length && (latest ? !drift.length : fresh);
      return { record, current, latest_checkpoint: latest ?? null, drift, blockers, can_switch };
    },
  }),

  recordRunCheckpoint: defineAction({
    description: "在安全暂停点记录检查点：没有正在执行的小目标、没有已登记未回报的受控修改时才可记录。保存当前状态快照，unit_refs 指定本次引用并锁定的设计单元（按当前版本与内容哈希记录；不填则沿用上一个检查点锁定的单元）。调试模式可在规划、生成、构建、渲染、审查、提交前设断点；切换模式前必须先记录检查点。",
    request: z.object({
      run_id: positive,
      stage: checkpointStageSchema,
      step_key: z.string().trim().min(1).max(64).optional(),
      note: z.string().trim().max(1000).default(""),
      unit_refs: z.array(unitRefSchema).max(60).optional(),
    }),
    response: z.object({ checkpoint: checkpointSchema }),
    async handler(ctx, args) {
      return audited(ctx, { module: "runmode", action: "记录检查点", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        const { record, stored } = await loadRecord(ctx, run);
        const previous = record.updated_at;
        if (args.step_key && !parseRunSteps(run.stepsJson).some(step => step.key === args.step_key)) throw new BusinessError(`执行单没有小目标「${args.step_key}」`);
        const refs = args.unit_refs ?? lockRefs(record.checkpoints.at(-1));
        const snapshot = await currentSnapshot(ctx, run, refs, Boolean(args.unit_refs));
        const blockers = safePointBlockers(run, snapshot);
        if (blockers.length) throw new BusinessError(`当前不是安全暂停点：${blockers.join("；")}`);
        const number = record.checkpoints.reduce((max, item) => Math.max(max, Number(item.id.slice(3))), 0) + 1;
        const now = nextTimestamp(previous);
        const checkpoint: RunCheckpoint = { id: `cp-${number}`, at: now, stage: args.stage, step_key: args.step_key ?? null, note: args.note, mode: record.mode, snapshot };
        if (record.checkpoints.length >= 200) record.checkpoints.shift();
        record.checkpoints.push(checkpoint);
        record.updated_at = now;
        await saveRecord(ctx, record, stored, previous);
        ctx.invalidateQueries(queries);
        return { checkpoint };
      }, result => ({ detail: `${result.checkpoint.id} · ${args.stage}${result.checkpoint.snapshot.unit_locks.length ? ` · 锁定 ${result.checkpoint.snapshot.unit_locks.length} 个单元` : ""}` }));
    },
  }),

  switchRunMode: defineAction({
    description: "切换执行单的执行模式（debug 调试 ↔ production 极速）。必须指定最新检查点，且当前状态与该检查点一致（期间没有新的执行、意图修订或资源变化）；尚未开始执行的执行单可不指定检查点。切到极速模式时冻结检查点锁定的设计单元版本，未验证或已废弃的资源、待确认的修改和意图作为风险记入切换记录。policy 可覆盖新模式的默认策略；两种模式都不能跳过底线检查。切换前界面应提示保存或放弃未保存的参数修改。",
    request: z.object({
      run_id: positive,
      mode: runModeSchema,
      checkpoint_id: z.string().regex(/^cp-\d+$/).nullable(),
      reason: z.string().trim().min(1).max(1000),
      by: z.enum(["user", "ai"]).default("user"),
      policy: runPolicySchema.partial().optional(),
    }),
    response: z.object({ mode: runModeSchema, policy: runPolicySchema, switch: modeSwitchSchema }),
    async handler(ctx, args) {
      return audited(ctx, { module: "runmode", action: "切换执行模式", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        const { record, stored } = await loadRecord(ctx, run);
        const previous = record.updated_at;
        if (record.mode === args.mode) throw new BusinessError(`执行单已经是${runModeLabels[args.mode]}`);
        const latest = record.checkpoints.at(-1);
        let snapshot: RunSnapshot;
        if (args.checkpoint_id === null) {
          snapshot = await currentSnapshot(ctx, run, lockRefs(latest));
          const fresh = snapshot.steps.every(step => step.status === "pending") && !snapshot.batch_ids.length;
          if (!fresh) throw new BusinessError("执行单已开始执行，切换模式前请先记录检查点");
        } else {
          if (!latest || latest.id !== args.checkpoint_id) {
            throw new BusinessError(record.checkpoints.some(item => item.id === args.checkpoint_id)
              ? `检查点 ${args.checkpoint_id} 不是最新的检查点${latest ? `（最新为 ${latest.id}）` : ""}，请在最新检查点上切换` : `检查点 ${args.checkpoint_id} 不存在`);
          }
          snapshot = await currentSnapshot(ctx, run, lockRefs(latest));
          const drift = snapshotDrift(latest.snapshot, snapshot);
          if (drift.length) throw new BusinessError(`检查点 ${latest.id} 之后状态已变化，请重新记录检查点：${drift.join("；")}`);
        }
        const blockers = safePointBlockers(run, snapshot);
        if (blockers.length) throw new BusinessError(`当前不是安全暂停点：${blockers.join("；")}`);
        const risks = switchRisks(snapshot, args.mode);
        const now = nextTimestamp(previous);
        const entry = modeSwitchSchema.parse({ at: now, mode_from: record.mode, mode_to: args.mode, checkpoint_id: args.checkpoint_id, reason: args.reason, by: args.by, risks });
        record.mode = args.mode;
        record.policy = runPolicySchema.parse({ ...DEFAULT_RUN_POLICIES[args.mode], ...(args.policy ?? {}) });
        if (record.switches.length >= 200) record.switches.shift();
        record.switches.push(entry);
        record.updated_at = now;
        await saveRecord(ctx, record, stored, previous);
        ctx.invalidateQueries(queries);
        return { mode: record.mode, policy: record.policy, switch: entry };
      }, result => ({ detail: `${runModeLabels[result.switch.mode_from]} → ${runModeLabels[result.switch.mode_to]}${args.checkpoint_id ? ` · ${args.checkpoint_id}` : ""}${result.switch.risks.length ? ` · 风险 ${result.switch.risks.length} 项` : ""}` }));
    },
  }),
} satisfies ActionsModule;

