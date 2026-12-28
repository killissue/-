// 意图内核 P0 动作（docs/后续任务路线图.md 阶段 C）：意图契约与受控修改。
// 起草、回报由 AI 调用；确认意图契约、批准越界或未验证的修改由用户决定后调用。
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import {
  adjustableSchema, changeRecordSchema, changeStatusSchema, intentIndexInputSchema, intentKeySchema, intentRecordSchema,
  intentStatusSchema, invariantSchema, judgeChangeResult, preserveResultSchema, projectPathSchema, verificationResultSchema,
  type ChangeRecord, type IntentRecord,
} from "../../../shared/intent";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { localChangeRecordSchema, takeChangeSnapshot, type LocalChangeRecord } from "./lib/change-snapshot";

const positive = z.number().int().positive();
const text = (max: number) => z.string().trim().min(1).max(max);
const unique = <T,>(items: T[]) => [...new Set(items)];
const normPath = (path: string) => path.trim().replaceAll("\\", "/").replace(/^\.\//, "");

export function nextTimestamp(previous?: string): string {
  const floor = previous ? Date.parse(previous) + 1 : 0;
  return new Date(Math.max(Date.now(), floor)).toISOString();
}

function insideRoot(root: string, path: string): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new BusinessError(`路径越出项目目录：${path}`);
  return full;
}

function hashFiles(root: string, paths: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const path of paths) {
    const full = insideRoot(root, path);
    if (!existsSync(full) || !statSync(full).isFile()) throw new BusinessError(`索引文件不存在：${path}`);
    out[path] = createHash("sha256").update(readFileSync(full)).digest("hex");
  }
  return out;
}

function indexState(root: string, record: IntentRecord) {
  const stale: string[] = [];
  const missing: string[] = [];
  for (const file of record.index.files) {
    let full: string;
    try { full = insideRoot(root, file.path); } catch { missing.push(file.path); continue; }
    if (!existsSync(full) || !statSync(full).isFile()) { missing.push(file.path); continue; }
    const hash = createHash("sha256").update(readFileSync(full)).digest("hex");
    if (record.index.file_hashes[file.path] !== hash) stale.push(file.path);
  }
  return { stale, missing };
}

function buildIndex(root: string, input: z.output<typeof intentIndexInputSchema>, at: string) {
  const files = input.files.map(file => ({ role: file.role, path: normPath(file.path) }));
  const paths = unique(files.map(file => file.path));
  if (paths.length !== files.length) throw new BusinessError("索引文件重复");
  return { ...input, files, file_hashes: hashFiles(root, paths), verified_at: paths.length ? at : null };
}

export async function readIntent(ctx: Ctx, id: number): Promise<IntentRecord> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.intentContracts).where(eq(schema.intentContracts.id, id)).limit(1);
  if (!row) throw new BusinessError(`意图契约 #${id} 不存在`);
  return intentRecordSchema.parse(JSON.parse(row.recordJson));
}

async function writeIntent(ctx: Ctx, record: IntentRecord, insert = false) {
  const parsed = intentRecordSchema.parse(record);
  const values = {
    projectId: parsed.project_id, target: parsed.target, version: parsed.version, status: parsed.status,
    updatedAt: parsed.updated_at, recordJson: JSON.stringify(parsed),
  };
  const db = ctx.db<typeof schema>();
  if (insert) await db.insert(schema.intentContracts).values({ id: parsed.id, ...values });
  else await db.update(schema.intentContracts).set(values).where(eq(schema.intentContracts.id, parsed.id));
}

export async function readChange(ctx: Ctx, id: number): Promise<LocalChangeRecord> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.changeRequests).where(eq(schema.changeRequests.id, id)).limit(1);
  if (!row) throw new BusinessError(`受控修改 #${id} 不存在`);
  return localChangeRecordSchema.parse(JSON.parse(row.recordJson));
}

export async function writeChange(ctx: Ctx, record: LocalChangeRecord, insert = false) {
  const parsed = localChangeRecordSchema.parse(record);
  const values = {
    projectId: parsed.project_id, runId: parsed.run_id, intentId: parsed.intent_id, status: parsed.status,
    updatedAt: parsed.updated_at, recordJson: JSON.stringify(parsed),
  };
  const db = ctx.db<typeof schema>();
  if (insert) await db.insert(schema.changeRequests).values({ id: parsed.id, ...values });
  else await db.update(schema.changeRequests).set(values).where(eq(schema.changeRequests.id, parsed.id));
}

export function assertFresh(updatedAt: string, expected: string, label: string) {
  if (updatedAt !== expected) throw new BusinessError(`${label}已被更新（当前 ${updatedAt}），请重新读取后再写入`);
}

// 受控修改验证通过后，刷新意图索引里被修改文件的哈希，避免索引一直显示过期。
async function refreshIntentHashes(ctx: Ctx, change: ChangeRecord, at: string) {
  if (!change.intent_id || !change.result) return;
  const intent = await readIntent(ctx, change.intent_id);
  const indexed = intent.index.files.map(file => file.path).filter(path => change.result!.files_changed.includes(path));
  if (!indexed.length) return;
  const hashes = hashFiles(ctx.paths.root, indexed);
  const changes = Object.fromEntries(indexed.map(path => [path, { from: (intent.index.file_hashes[path] ?? "").slice(0, 12), to: (hashes[path] ?? "").slice(0, 12) }]));
  const updated = nextTimestamp(intent.updated_at > at ? intent.updated_at : at);
  await writeIntent(ctx, {
    ...intent, index: { ...intent.index, file_hashes: { ...intent.index.file_hashes, ...hashes }, verified_at: updated },
    history: [...intent.history, { at: updated, kind: "index_updated", note: `受控修改 #${change.id} 验证通过后刷新索引`, changes }],
    updated_at: updated,
  });
}

const intentSummarySchema = z.object({
  id: positive, project_id: positive, target: z.string(), version: positive, status: intentStatusSchema, purpose: z.string(),
  invariant_count: z.number().int(), adjustable_count: z.number().int(), updated_at: z.string(),
});
const changeSummarySchema = z.object({
  id: positive, project_id: positive, run_id: positive.nullable(), intent_id: positive.nullable(), target: z.string(),
  status: changeStatusSchema, change_keys: z.array(z.string()), approval_reasons: z.array(z.string()), updated_at: z.string(),
});

export const intentActions = {
  listIntentContracts: defineAction({
    readOnly: true,
    description: "列出意图契约（目的、不变量、可调项与语义索引），可按项目、目标元素、状态筛选，按最近更新排序。只读。",
    request: z.object({ project_id: positive.optional(), target: z.string().trim().max(120).optional(), status: intentStatusSchema.optional() }),
    response: z.object({ contracts: z.array(intentSummarySchema) }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.intentContracts).orderBy(desc(schema.intentContracts.updatedAt), desc(schema.intentContracts.id));
      const records = rows.map(row => intentRecordSchema.parse(JSON.parse(row.recordJson))).filter(record =>
        (!args.project_id || record.project_id === args.project_id) && (!args.target || record.target === args.target)
        && (!args.status || record.status === args.status));
      return { contracts: records.map(record => ({
        id: record.id, project_id: record.project_id, target: record.target, version: record.version, status: record.status,
        purpose: record.purpose, invariant_count: record.invariants.length, adjustable_count: record.adjustable.length, updated_at: record.updated_at,
      })) };
    },
  }),

  getIntentContract: defineAction({
    readOnly: true,
    description: "读取一份意图契约的全部内容和变更记录，并核对语义索引：列出登记后内容已变化（stale）或已不存在（missing）的文件。索引过期时应先核对源码再修改。只读。",
    request: z.object({ id: positive }),
    response: z.object({ contract: intentRecordSchema, index_state: z.object({ stale: z.array(z.string()), missing: z.array(z.string()) }) }),
    async handler(ctx, args) {
      const contract = await readIntent(ctx, args.id);
      return { contract, index_state: indexState(ctx.paths.root, contract) };
    },
  }),

  draftIntentContract: defineAction({
    description: "AI 起草意图契约：目的、不变量（本次任务必须保持的关系）、可调项、证据方式和语义索引（元素对应的源码文件、可调参数、依赖、场景地址）。新建契约，或用 supersedes_id 修订已确认契约的不变量；起草后为待确认，需用户确认才生效。同一目标同时只能有一份待确认草稿。",
    request: z.object({
      project_id: positive,
      target: text(120),
      purpose: text(1000),
      invariants: z.array(invariantSchema).min(1).max(30),
      adjustable: z.array(adjustableSchema).max(60).default([]),
      evidence: z.array(text(200)).max(20).default([]),
      index: intentIndexInputSchema.default({ files: [], controls: [], dependencies: [], addresses: [] }),
      supersedes_id: positive.optional(),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: positive, version: positive }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intent", action: "起草意图契约", targetType: "intent", targetLabel: args.target }, async () => {
        const db = ctx.db<typeof schema>();
        const [project] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
        if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
        const rows = await db.select().from(schema.intentContracts)
          .where(and(eq(schema.intentContracts.projectId, args.project_id), eq(schema.intentContracts.target, args.target)));
        const existing = rows.map(row => intentRecordSchema.parse(JSON.parse(row.recordJson)));
        const draft = existing.find(record => record.status === "proposed");
        if (draft) throw new BusinessError(`目标「${args.target}」已有待确认的草稿 #${draft.id}，请先确认或驳回`);
        let version = 1;
        if (args.supersedes_id) {
          const old = existing.find(record => record.id === args.supersedes_id);
          if (!old) throw new BusinessError(`意图契约 #${args.supersedes_id} 不属于项目 #${args.project_id} 的目标「${args.target}」`);
          if (old.status !== "confirmed") throw new BusinessError(`只能修订已确认的意图契约，#${old.id} 当前为 ${old.status}`);
          version = old.version + 1;
        } else {
          const confirmed = existing.find(record => record.status === "confirmed");
          if (confirmed) throw new BusinessError(`目标「${args.target}」已有已确认的意图契约 #${confirmed.id}（v${confirmed.version}），修改不变量请用 supersedes_id 起草新版本`);
          version = Math.max(0, ...existing.filter(record => record.status !== "rejected").map(record => record.version)) + 1;
        }
        const at = nextTimestamp();
        const [last] = await db.select({ id: schema.intentContracts.id }).from(schema.intentContracts).orderBy(desc(schema.intentContracts.id)).limit(1);
        const record: IntentRecord = {
          id: (last?.id ?? 0) + 1, project_id: args.project_id, target: args.target, version, status: "proposed",
          purpose: args.purpose, invariants: args.invariants, adjustable: args.adjustable, evidence: args.evidence,
          index: buildIndex(ctx.paths.root, args.index, at), supersedes_id: args.supersedes_id ?? null,
          history: [{ at, kind: "drafted", note: args.note || (args.supersedes_id ? `修订 #${args.supersedes_id}` : "新建"), changes: {} }],
          created_at: at, updated_at: at, confirmed_at: null,
        };
        await writeIntent(ctx, record, true);
        ctx.invalidateQueries();
        return { id: record.id, version };
      }, result => ({ targetId: result.id, detail: `${args.target} v${result.version}` }));
    },
  }),

  confirmIntentContract: defineAction({
    description: "用户确认（confirm）或驳回（reject）一份待确认的意图契约。确认修订版时，被修订的旧版本转为已替代。只在用户明确决定后调用。",
    request: z.object({ id: positive, expected_updated_at: z.iso.datetime(), decision: z.enum(["confirm", "reject"]), note: z.string().trim().max(1000).default("") }),
    response: z.object({ status: intentStatusSchema, updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intent", action: args.decision === "confirm" ? "确认意图契约" : "驳回意图契约", targetType: "intent", targetId: args.id }, async () => {
        const record = await readIntent(ctx, args.id);
        if (record.status !== "proposed") throw new BusinessError(`意图契约 #${record.id} 当前为 ${record.status}，只有待确认的草稿可以确认或驳回`);
        assertFresh(record.updated_at, args.expected_updated_at, `意图契约 #${record.id} `);
        const at = nextTimestamp(record.updated_at);
        if (args.decision === "confirm" && record.supersedes_id) {
          const old = await readIntent(ctx, record.supersedes_id);
          if (old.status !== "confirmed") throw new BusinessError(`被修订的意图契约 #${old.id} 已不是已确认状态（${old.status}）`);
          const oldAt = nextTimestamp(old.updated_at > at ? old.updated_at : at);
          await writeIntent(ctx, { ...old, status: "superseded", updated_at: oldAt,
            history: [...old.history, { at: oldAt, kind: "superseded", note: `由 #${record.id}（v${record.version}）替代`, changes: {} }] });
        }
        const status = args.decision === "confirm" ? "confirmed" as const : "rejected" as const;
        await writeIntent(ctx, { ...record, status, updated_at: at, confirmed_at: status === "confirmed" ? at : null,
          history: [...record.history, { at, kind: status, note: args.note, changes: {} }] });
        ctx.invalidateQueries();
        return { status, updated_at: at };
      });
    },
  }),

  adjustIntentContract: defineAction({
    description: "调整意图契约的可调项取值，或更新语义索引（重新登记文件哈希）。不需要用户确认，但每次调整都记入变更记录。不能改不变量：修改不变量请用 draftIntentContract 的 supersedes_id 起草新版本。",
    request: z.object({
      id: positive,
      expected_updated_at: z.iso.datetime(),
      values: z.record(intentKeySchema, z.string().trim().max(200)).default({}),
      index: intentIndexInputSchema.optional(),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ updated_at: z.iso.datetime(), changed: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intent", action: "调整意图契约", targetType: "intent", targetId: args.id }, async () => {
        const record = await readIntent(ctx, args.id);
        if (record.status !== "confirmed" && record.status !== "proposed") throw new BusinessError(`意图契约 #${record.id} 当前为 ${record.status}，不能再调整`);
        assertFresh(record.updated_at, args.expected_updated_at, `意图契约 #${record.id} `);
        const changes: Record<string, { from: string; to: string }> = {};
        const adjustable = record.adjustable.map(item => {
          const value = args.values[item.key];
          if (value === undefined || value === item.value) return item;
          changes[item.key] = { from: item.value, to: value };
          return { ...item, value };
        });
        for (const key of Object.keys(args.values)) {
          if (record.invariants.some(item => item.id === key)) throw new BusinessError(`「${key}」是不变量，修改需要用 supersedes_id 起草新版本并经用户确认`);
          if (!record.adjustable.some(item => item.key === key)) throw new BusinessError(`「${key}」不是这份契约的可调项`);
        }
        const at = nextTimestamp(record.updated_at);
        const history = [...record.history];
        if (Object.keys(changes).length) history.push({ at, kind: "adjusted", note: args.note, changes });
        let index = record.index;
        if (args.index) {
          index = buildIndex(ctx.paths.root, args.index, at);
          history.push({ at, kind: "index_updated", note: args.note, changes: {} });
        }
        if (history.length === record.history.length) throw new BusinessError("没有可调整的内容");
        await writeIntent(ctx, { ...record, adjustable, index, history, updated_at: at });
        ctx.invalidateQueries();
        return { updated_at: at, changed: Object.keys(changes) };
      }, result => ({ detail: result.changed.length ? `调整：${result.changed.join("、")}` : "更新语义索引" }));
    },
  }),

  listChangeRequests: defineAction({
    readOnly: true,
    description: "列出受控修改记录，可按项目、执行单、意图契约、状态筛选。只读。",
    request: z.object({ project_id: positive.optional(), run_id: positive.optional(), intent_id: positive.optional(), status: changeStatusSchema.optional() }),
    response: z.object({ changes: z.array(changeSummarySchema) }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.changeRequests).orderBy(desc(schema.changeRequests.updatedAt), desc(schema.changeRequests.id));
      const records = rows.map(row => changeRecordSchema.parse(JSON.parse(row.recordJson))).filter(record =>
        (!args.project_id || record.project_id === args.project_id) && (!args.run_id || record.run_id === args.run_id)
        && (!args.intent_id || record.intent_id === args.intent_id) && (!args.status || record.status === args.status));
      return { changes: records.map(record => ({
        id: record.id, project_id: record.project_id, run_id: record.run_id, intent_id: record.intent_id, target: record.target,
        status: record.status, change_keys: Object.keys(record.change), approval_reasons: record.approval_reasons, updated_at: record.updated_at,
      })) };
    },
  }),

  planChange: defineAction({
    description: "修改前登记受控修改：目标、要改的项（change）、必须保持的关系（preserve）、允许修改的文件、修改后要做的检查。绑定意图契约时，只能改契约里的可调项，契约的全部不变量自动加入 preserve，未填允许文件时取契约索引里的文件。",
    request: z.object({
      project_id: positive.optional(),
      run_id: positive.optional(),
      intent_id: positive.optional(),
      target: text(120),
      change: z.record(intentKeySchema, text(300)),
      preserve: z.array(text(120)).max(30).default([]),
      allowed_files: z.array(projectPathSchema).max(30).default([]),
      verification: z.array(text(120)).min(1).max(30),
      annotation_ids: z.array(positive).max(50).default([]),
      reason: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: positive, preserve: z.array(z.string()), allowed_files: z.array(z.string()), updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "change", action: "登记受控修改", targetType: "change", targetLabel: args.target }, async () => {
        const db = ctx.db<typeof schema>();
        const keys = Object.keys(args.change);
        if (!keys.length) throw new BusinessError("change 至少要有一项");
        let projectId = args.project_id;
        if (args.run_id) {
          const [run] = await db.select({ id: schema.runs.id, projectId: schema.runs.projectId }).from(schema.runs).where(eq(schema.runs.id, args.run_id)).limit(1);
          if (!run) throw new BusinessError(`执行单 #${args.run_id} 不存在`);
          if (projectId && projectId !== run.projectId) throw new BusinessError(`执行单 #${run.id} 属于项目 #${run.projectId}，与指定的项目不一致`);
          projectId = run.projectId;
        }
        let intent: IntentRecord | null = null;
        if (args.intent_id) {
          intent = await readIntent(ctx, args.intent_id);
          if (projectId && projectId !== intent.project_id) throw new BusinessError(`意图契约 #${intent.id} 属于项目 #${intent.project_id}，与执行单或指定的项目不一致`);
          projectId = intent.project_id;
          if (intent.status !== "confirmed") throw new BusinessError(`意图契约 #${intent.id} 当前为 ${intent.status}，需要已确认的契约`);
          if (intent.target !== args.target) throw new BusinessError(`意图契约 #${intent.id} 的目标是「${intent.target}」，与本次修改的目标不一致`);
          for (const key of keys) {
            if (intent.invariants.some(item => item.id === key)) throw new BusinessError(`「${key}」是不变量，不能作为修改项；需要改变时请先修订意图契约`);
            if (!intent.adjustable.some(item => item.key === key)) throw new BusinessError(`「${key}」不在意图契约 #${intent.id} 的可调项中，请先修订意图契约`);
          }
        }
        if (!projectId) throw new BusinessError("需要 project_id、run_id 或 intent_id 之一来确定项目");
        const [project] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
        if (!project) throw new BusinessError(`项目 #${projectId} 不存在`);
        const annotationIds = unique(args.annotation_ids);
        if (annotationIds.length) {
          const rows = await db.select({ id: schema.annotations.id, projectId: schema.annotations.projectId }).from(schema.annotations).where(inArray(schema.annotations.id, annotationIds));
          const missing = annotationIds.filter(id => !rows.some(row => row.id === id));
          if (missing.length) throw new BusinessError(`批注不存在：${missing.map(id => `#${id}`).join("、")}`);
          if (rows.some(row => row.projectId !== projectId)) throw new BusinessError("批注必须属于同一项目");
        }
        const preserve = unique([...(intent?.invariants.map(item => item.id) ?? []), ...args.preserve]);
        const allowedFiles = unique((args.allowed_files.length ? args.allowed_files : intent?.index.files.map(file => file.path) ?? []).map(normPath));
        if (!allowedFiles.length) throw new BusinessError("需要列出允许修改的文件（或绑定带语义索引的意图契约）");
        for (const path of allowedFiles) insideRoot(ctx.paths.root, path);
        const [last] = await db.select({ id: schema.changeRequests.id }).from(schema.changeRequests).orderBy(desc(schema.changeRequests.id)).limit(1);
        const at = nextTimestamp();
        const record: LocalChangeRecord = {
          snapshot_key: randomUUID(),
          id: (last?.id ?? 0) + 1, project_id: projectId, run_id: args.run_id ?? null, intent_id: intent?.id ?? null, intent_version: intent?.version ?? null,
          target: args.target, change: args.change, preserve, allowed_files: allowedFiles, verification: unique(args.verification),
          annotation_ids: annotationIds, reason: args.reason, status: "planned", result: null, approval_reasons: [], approval: null,
          created_at: at, updated_at: at,
        };
        // 修改前快照（调试闭环）：供 compareChange 对照、revertChange 回退
        takeChangeSnapshot(ctx, record);
        await writeChange(ctx, record, true);
        ctx.invalidateQueries();
        return { id: record.id, preserve, allowed_files: allowedFiles, updated_at: at };
      }, result => ({ targetId: result.id, detail: `${args.target} · ${Object.keys(args.change).join("、")}` }));
    },
  }),

  recordChangeResult: defineAction({
    description: "修改后回报结果：实际改动的文件、每个保留项是否保持（kept/broken/unverified）、每项检查结果（pass/fail/skipped）。保持和通过必须附运行或渲染证据；改了允许范围外的文件须填 scope_expansion 说明原因。有保留项被破坏或检查失败判为 failed；有越界、未验证或跳过的项交用户确认；其余判为 verified。",
    request: z.object({
      id: positive,
      expected_updated_at: z.iso.datetime(),
      files_changed: z.array(projectPathSchema).max(60),
      preserve_results: z.array(preserveResultSchema).max(60),
      verification_results: z.array(verificationResultSchema).max(30),
      scope_expansion: z.object({ files: z.array(projectPathSchema).min(1).max(30), reason: text(1000) }).nullable().default(null),
      summary: text(1000),
    }),
    response: z.object({ status: changeStatusSchema, reasons: z.array(z.string()), updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "change", action: "回报受控修改结果", targetType: "change", targetId: args.id }, async () => {
        const record = await readChange(ctx, args.id);
        if (record.status !== "planned") throw new BusinessError(`受控修改 #${record.id} 当前为 ${record.status}，只有已登记未回报的修改可以回报结果`);
        assertFresh(record.updated_at, args.expected_updated_at, `受控修改 #${record.id} `);
        const result = {
          files_changed: unique(args.files_changed.map(normPath)),
          preserve_results: args.preserve_results,
          verification_results: args.verification_results,
          scope_expansion: args.scope_expansion ? { files: unique(args.scope_expansion.files.map(normPath)), reason: args.scope_expansion.reason } : null,
          summary: args.summary,
        };
        const judged = judgeChangeResult(record, result);
        const at = nextTimestamp(record.updated_at);
        const next: ChangeRecord = { ...record, status: judged.status, result: { ...result, at }, approval_reasons: judged.reasons, updated_at: at };
        await writeChange(ctx, next);
        if (judged.status === "verified") await refreshIntentHashes(ctx, next, at);
        ctx.invalidateQueries();
        return { status: judged.status, reasons: judged.reasons, updated_at: at };
      }, result => ({ detail: `${result.status}${result.reasons.length ? ` · ${result.reasons.join("；").slice(0, 200)}` : ""}` }));
    },
  }),

  resolveChangeRequest: defineAction({
    description: "用户处理受控修改：对待确认的结果批准（approve，视为通过）或驳回（reject，视为失败）；对尚未回报的修改取消（cancel）。只在用户明确决定后调用。",
    request: z.object({ id: positive, expected_updated_at: z.iso.datetime(), decision: z.enum(["approve", "reject", "cancel"]), note: text(1000) }),
    response: z.object({ status: changeStatusSchema, updated_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "change", action: "处理受控修改", targetType: "change", targetId: args.id }, async () => {
        const record = await readChange(ctx, args.id);
        assertFresh(record.updated_at, args.expected_updated_at, `受控修改 #${record.id} `);
        if (args.decision === "cancel" && record.status !== "planned") throw new BusinessError("只有尚未回报结果的修改可以取消");
        if (args.decision !== "cancel" && record.status !== "needs_approval") throw new BusinessError(`受控修改 #${record.id} 当前为 ${record.status}，只有待确认的结果可以批准或驳回`);
        const at = nextTimestamp(record.updated_at);
        const status = ({ approve: "verified", reject: "failed", cancel: "cancelled" } as const)[args.decision];
        const next: ChangeRecord = { ...record, status, updated_at: at,
          approval: args.decision === "cancel" ? record.approval : { decision: args.decision, note: args.note, by: "user", at } };
        await writeChange(ctx, next);
        if (status === "verified") await refreshIntentHashes(ctx, next, at);
        ctx.invalidateQueries();
        return { status, updated_at: at };
      }, result => ({ detail: `${args.decision} → ${result.status}` }));
    },
  }),
} satisfies ActionsModule;
