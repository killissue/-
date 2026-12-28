// 能力沉淀（双模式第四阶段）：AI 从调试成果提出入库建议，用户确认后吸纳为设计单元。
// 入库后的单元在 body.provenance 记下来源（提案、执行单、批次、受控修改），方便在第二个任务里复用时追溯；
// 之后的版本修改、项目指定版本引用和回退见 design-authoring.ts 的 listUnitVersions / rollbackUnit 和设计系统栈的 pins.versions。
import { desc, eq } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { capabilityProposalSchema, proposalEvidenceSchema, proposalFileSchema, proposalUnitSchema, type CapabilityProposal } from "../../../shared/capability-proposal";
import { systemIdSchema } from "../../../shared/design-unit";
import { changeRecordSchema } from "../../../shared/intent";
import { getDesignRegistry } from "../design-registry";
import * as schema from "../schema";
import { designAuthoringActions } from "./design-authoring";
import { assertFresh, nextTimestamp } from "./intent";
import { audited, BusinessError } from "./lib/audit";
import { designSystemsDir } from "./lib/design-unit-lookup";
import { getRunRow, parseRunBatches } from "./lib/run";

const positive = z.number().int().positive();
const text = (max: number) => z.string().trim().min(1).max(max);
const unique = <T,>(items: T[]) => [...new Set(items)];

async function readProposal(ctx: Ctx, id: number): Promise<CapabilityProposal> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.capabilityProposals).where(eq(schema.capabilityProposals.id, id)).limit(1);
  if (!row) throw new BusinessError(`能力沉淀建议 #${id} 不存在`);
  return capabilityProposalSchema.parse(JSON.parse(row.recordJson));
}

async function writeProposal(ctx: Ctx, record: CapabilityProposal, insert = false) {
  const parsed = capabilityProposalSchema.parse(record);
  const values = { projectId: parsed.project_id, runId: parsed.run_id, status: parsed.status, updatedAt: parsed.updated_at, recordJson: JSON.stringify(parsed) };
  const db = ctx.db<typeof schema>();
  if (insert) await db.insert(schema.capabilityProposals).values({ id: parsed.id, ...values });
  else await db.update(schema.capabilityProposals).set(values).where(eq(schema.capabilityProposals.id, parsed.id));
}

function editableSystem(ctx: Ctx, systemId: string) {
  const system = getDesignRegistry(true, designSystemsDir(ctx)).systems.find(item => item.id === systemId);
  if (!system) throw new BusinessError(`设计系统「${systemId}」不存在`);
  if (system.origin === "vendored") throw new BusinessError(`「${system.name}」是上游设计系统，只读；请沉淀到 core、自建或派生设计系统`);
  return system;
}

const summarySchema = z.object({
  id: positive, project_id: positive, run_id: positive, system_id: z.string(), unit_id: z.string(), unit_kind: z.string(), unit_name: z.string(),
  version: z.string(), purpose: z.string(), status: z.enum(["proposed", "accepted", "rejected"]), file_count: z.number().int(),
  evidence: proposalEvidenceSchema, accepted_unit: z.object({ system_id: z.string(), id: z.string(), version: z.string(), status: z.string(), content_hash: z.string() }).nullable(),
  updated_at: z.string(),
});

export const capabilityIntakeActions = {
  proposeCapability: defineAction({
    description: "AI 从调试成果提出能力沉淀建议（组件、模板、特征规则、Skill、参考案例等，以设计单元的形式），附用途、适用边界（applies_when）、依赖、示例、已知缺陷，以及证据：本执行单的交付批次（batch_ids）和已通过的受控修改（change_ids），至少一项。只能沉淀到 core、自建或派生设计系统；必须写明许可和来源。只登记建议，不入库；入库由用户用 resolveCapabilityProposal 确认。不要因为一次运行成功就提议升为已验证。",
    request: z.object({
      run_id: positive, system_id: systemIdSchema, unit: proposalUnitSchema, files: z.array(proposalFileSchema).max(40).default([]),
      purpose: text(1000), applies_when: z.array(text(200)).min(1).max(20), dependencies: z.array(text(200)).max(40).default([]),
      example: z.string().trim().max(2000).default(""), known_defects: z.array(text(300)).max(20).default([]), evidence: proposalEvidenceSchema,
    }),
    response: z.object({ id: positive, updated_at: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intake", action: "提出能力沉淀建议", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        const system = editableSystem(ctx, args.system_id);
        if (system.unit_ids.includes(args.unit.id)) throw new BusinessError(`设计系统「${args.system_id}」里已有单元「${args.unit.id}」；要发布新版本请修改该单元`);
        if (!args.unit.source.license.trim()) throw new BusinessError("请写明来源许可（source.license）；自制内容可写「自制」");
        if (!args.unit.source.origin.trim() && !args.unit.source.attribution.trim()) throw new BusinessError("请写明来源（source.origin）或署名（source.attribution）");
        const batchIds = unique(args.evidence.batch_ids);
        const changeIds = unique(args.evidence.change_ids);
        if (!batchIds.length && !changeIds.length) throw new BusinessError("需要至少一项证据：本执行单的交付批次或已通过的受控修改");
        const batches = parseRunBatches(run.batchesJson);
        const missing = batchIds.filter(id => !batches.some(batch => batch.id === id));
        if (missing.length) throw new BusinessError(`执行单 #${run.id} 没有批次：${missing.join("、")}`);
        for (const id of changeIds) {
          const [row] = await ctx.db<typeof schema>().select().from(schema.changeRequests).where(eq(schema.changeRequests.id, id)).limit(1);
          if (!row) throw new BusinessError(`受控修改 #${id} 不存在`);
          const change = changeRecordSchema.parse(JSON.parse(row.recordJson));
          if (change.run_id !== run.id) throw new BusinessError(`受控修改 #${id} 不属于执行单 #${run.id}`);
          if (change.status !== "verified") throw new BusinessError(`受控修改 #${id} 当前为 ${change.status}，只有已通过的修改能作为证据`);
        }
        const pending = await ctx.db<typeof schema>().select().from(schema.capabilityProposals).where(eq(schema.capabilityProposals.status, "proposed"));
        const twin = pending.map(row => capabilityProposalSchema.parse(JSON.parse(row.recordJson))).find(item => item.system_id === args.system_id && item.unit.id === args.unit.id);
        if (twin) throw new BusinessError(`单元「${args.unit.id}」已有待确认的建议 #${twin.id}`);
        const [last] = await ctx.db<typeof schema>().select({ id: schema.capabilityProposals.id }).from(schema.capabilityProposals).orderBy(desc(schema.capabilityProposals.id)).limit(1);
        const at = nextTimestamp();
        const record: CapabilityProposal = {
          id: (last?.id ?? 0) + 1, project_id: run.projectId, run_id: run.id, system_id: args.system_id, unit: args.unit, files: args.files,
          purpose: args.purpose, applies_when: args.applies_when, dependencies: args.dependencies, example: args.example, known_defects: args.known_defects,
          evidence: { batch_ids: batchIds, change_ids: changeIds }, status: "proposed", resolution: null, created_at: at, updated_at: at,
        };
        await writeProposal(ctx, record, true);
        ctx.invalidateQueries();
        return { id: record.id, updated_at: at };
      }, result => ({ detail: `#${result.id} · ${args.system_id}/${args.unit.id}` }));
    },
  }),

  listCapabilityProposals: defineAction({
    readOnly: true,
    description: "列出能力沉淀建议，可按执行单、项目、状态（proposed 待确认 / accepted 已入库 / rejected 已驳回）筛选，按最近更新排序；不含附带文件内容。只读。",
    request: z.object({ run_id: positive.optional(), project_id: positive.optional(), status: z.enum(["proposed", "accepted", "rejected"]).optional() }),
    response: z.object({ proposals: z.array(summarySchema) }),
    async handler(ctx, args) {
      const rows = await ctx.db<typeof schema>().select().from(schema.capabilityProposals).orderBy(desc(schema.capabilityProposals.updatedAt), desc(schema.capabilityProposals.id));
      const proposals = rows.map(row => capabilityProposalSchema.parse(JSON.parse(row.recordJson)))
        .filter(item => (args.run_id === undefined || item.run_id === args.run_id) && (args.project_id === undefined || item.project_id === args.project_id) && (args.status === undefined || item.status === args.status))
        .map(item => ({
          id: item.id, project_id: item.project_id, run_id: item.run_id, system_id: item.system_id, unit_id: item.unit.id, unit_kind: item.unit.kind,
          unit_name: item.unit.name, version: item.unit.version, purpose: item.purpose, status: item.status, file_count: item.files.length,
          evidence: item.evidence, accepted_unit: item.resolution?.unit ?? null, updated_at: item.updated_at,
        }));
      return { proposals };
    },
  }),

  resolveCapabilityProposal: defineAction({
    description: "用户处理能力沉淀建议：accept 吸纳为设计单元（状态 candidate，body.provenance 记下来源：建议、执行单、批次、受控修改、用途、适用边界、依赖、示例、已知缺陷），可改投到另一套设计系统（system_id）；promote_verified 为 true 时，用建议里已经用户验收的批次作证据同时升为 verified（没有已验收批次则拒绝）。reject 驳回。只在用户明确决定后调用。",
    request: z.object({
      id: positive, expected_updated_at: z.iso.datetime(), decision: z.enum(["accept", "reject"]), note: text(1000),
      system_id: systemIdSchema.optional(), promote_verified: z.boolean().default(false),
    }),
    response: z.object({ status: z.enum(["accepted", "rejected"]), unit: z.object({ system_id: z.string(), id: z.string(), version: z.string(), status: z.string(), content_hash: z.string() }).nullable(), updated_at: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intake", action: "处理能力沉淀建议", targetType: "capability_proposal", targetId: args.id }, async () => {
        const record = await readProposal(ctx, args.id);
        assertFresh(record.updated_at, args.expected_updated_at, `能力沉淀建议 #${record.id} `);
        if (record.status !== "proposed") throw new BusinessError(`能力沉淀建议 #${record.id} 已处理（${record.status}）`);
        const at = nextTimestamp(record.updated_at);
        if (args.decision === "reject") {
          await writeProposal(ctx, { ...record, status: "rejected", resolution: { decision: "reject", note: args.note, by: "user", at, unit: null }, updated_at: at });
          ctx.invalidateQueries();
          return { status: "rejected" as const, unit: null, updated_at: at };
        }
        const systemId = args.system_id ?? record.system_id;
        editableSystem(ctx, systemId);
        let accepted: { run_id: number; batch_id: string }[] = [];
        if (args.promote_verified) {
          if (record.unit.kind === "skill") throw new BusinessError("Skill 先入库为候选，换一个镜头复测并验收后再升级");
          const run = await getRunRow(ctx, record.run_id);
          const batches = parseRunBatches(run.batchesJson);
          accepted = record.evidence.batch_ids.filter(id => batches.some(batch => batch.id === id && batch.reviewed_at)).map(batch_id => ({ run_id: record.run_id, batch_id }));
          if (!accepted.length) throw new BusinessError("建议里的批次都还没经用户验收，不能同时升为 verified；可以先入库为 candidate");
        }
        const provenance = {
          proposal_id: record.id, project_id: record.project_id, run_id: record.run_id, batch_ids: record.evidence.batch_ids, change_ids: record.evidence.change_ids,
          purpose: record.purpose, applies_when: record.applies_when, dependencies: record.dependencies, example: record.example, known_defects: record.known_defects,
        };
        const intake = designAuthoringActions.intakeUnit;
        const created = await intake.handler(ctx, intake.request.parse({
          system_id: systemId, files: record.files, reason: `调试成果入库（建议 #${record.id}，执行单 #${record.run_id}）：${args.note}`.slice(0, 1000),
          unit: { ...record.unit, body: { ...(record.unit.body ?? {}), provenance } },
        }));
        let unit = { system_id: created.system_id, id: created.id, version: created.version, status: created.status, content_hash: created.content_hash };
        if (accepted.length) {
          const status = designAuthoringActions.setUnitStatus;
          const promoted = await status.handler(ctx, status.request.parse({
            system_id: systemId, id: created.id, expected_hash: created.content_hash, status: "verified",
            reason: `调试成果入库时随批次验收升级（建议 #${record.id}）`, evidence: accepted,
          }));
          unit = { system_id: promoted.system_id, id: promoted.id, version: promoted.version, status: promoted.status, content_hash: promoted.content_hash };
        }
        await writeProposal(ctx, { ...record, status: "accepted", resolution: { decision: "accept", note: args.note, by: "user", at, unit }, updated_at: at });
        ctx.invalidateQueries();
        return { status: "accepted" as const, unit, updated_at: at };
      }, result => ({ detail: result.unit ? `入库 ${result.unit.system_id}/${result.unit.id}@${result.unit.version} · ${result.unit.status}` : "驳回" }));
    },
  }),
} satisfies ActionsModule;
