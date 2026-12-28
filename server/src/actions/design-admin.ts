// 设计系统管理界面的只读查询（综合体第 5 期）：系统目录、单元原始清单、单元证据与采用统计。
// 写操作沿用 design-authoring.ts（新建、派生、编辑、吸纳、状态流转、版本回退）。
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { designStackRecordSchema } from "../../../shared/design-stack";
import { capabilityProposalSchema } from "../../../shared/capability-proposal";
import { systemIdSchema, unitIdSchema } from "../../../shared/design-unit";
import { getDesignRegistry } from "../design-registry";
import * as schema from "../schema";
import { BusinessError } from "./lib/audit";
import { designSystemsDir, unitReviewWarnings } from "./lib/design-unit-lookup";
import { asRecord } from "./lib/parse";
import { parseRunBatches } from "./lib/run";

const positive = z.number().int().positive();
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const designAdminActions = {
  listDesignSystemCatalog: defineAction({
    readOnly: true,
    description: "列出全部设计系统（上游、core、自建、派生）供管理界面使用：id、名称、来源、版本、标记、类别、主色、继承、自有单元数、能否编辑、扫描问题数，以及哪些项目在用（单选设计系统或设计系统栈里引用，含钉选）。只读。",
    request: z.object({ refresh: z.boolean().default(false) }),
    response: z.object({
      systems: z.array(z.object({
        id: z.string(), name: z.string(), origin: z.enum(["vendored", "core", "user", "fork"]), version: z.string(), badge: z.string(),
        category: z.string(), color: z.string(), extends: z.array(z.string()), unit_count: z.number().int(), editable: z.boolean(),
        issue_count: z.number().int(), used_by_projects: z.array(positive),
      })),
      issues: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const registry = getDesignRegistry(args.refresh, designSystemsDir(ctx));
      const db = ctx.db<typeof schema>();
      const projects = await db.select({ id: schema.projects.id, ds: schema.projects.designSystemId }).from(schema.projects);
      const stacks = (await db.select().from(schema.projectDesignStacks)).map(row => designStackRecordSchema.parse(JSON.parse(row.recordJson)));
      const usage = new Map<string, Set<number>>();
      const use = (id: string, project: number) => { if (!usage.has(id)) usage.set(id, new Set()); usage.get(id)!.add(project); };
      for (const project of projects) if (project.ds) use(project.ds, project.id);
      for (const record of stacks) {
        for (const entry of record.stack.entries) use(entry.system_id, record.project_id);
        for (const id of [...Object.values(record.stack.pins.units), ...Object.values(record.stack.pins.tokens)]) use(id, record.project_id);
      }
      return {
        systems: registry.systems.map(system => ({
          id: system.id, name: system.name, origin: system.origin, version: system.version, badge: system.display.badge,
          category: system.display.category, color: system.display.color, extends: system.extends, unit_count: system.unit_ids.length,
          editable: system.origin !== "vendored",
          issue_count: registry.issues.filter(issue => issue.startsWith(`${system.id}/`) || issue.startsWith(`${system.id}：`)).length,
          used_by_projects: [...(usage.get(system.id) ?? [])].sort((a, b) => a - b),
        })),
        issues: registry.issues,
      };
    },
  }),

  getUnitManifest: defineAction({
    readOnly: true,
    description: "读取设计系统里一个 unit.json 单元的原始清单（编辑表单用）和内容哈希（作 updateUnit、setUnitStatus、rollbackUnit、removeUnit 的 expected_hash），以及能否编辑。资料目录投影和能力表单元没有 unit.json，会拒绝。只读。",
    request: z.object({ system_id: systemIdSchema, id: unitIdSchema }),
    response: z.object({ manifest: z.record(z.string(), z.unknown()), content_hash: z.string(), editable: z.boolean() }),
    async handler(ctx, args) {
      const registry = getDesignRegistry(false, designSystemsDir(ctx));
      const system = registry.systems.find(item => item.id === args.system_id);
      if (!system) throw new BusinessError(`设计系统「${args.system_id}」不存在`);
      const unit = registry.units.find(item => item.system_id === args.system_id && item.manifest.id === args.id);
      if (!unit) throw new BusinessError(`设计系统「${args.system_id}」里没有单元「${args.id}」`);
      if (unit.origin !== "manifest") throw new BusinessError(`单元「${args.id}」由资料目录投影生成，没有 unit.json`);
      return { manifest: unit.manifest as unknown as Record<string, unknown>, content_hash: unit.content_hash, editable: system.origin !== "vendored" };
    },
  }),

  getDesignUnitUsage: defineAction({
    readOnly: true,
    description: "单元的证据与采用统计：哪些执行单的任务包冻结了这个单元（版本、内容哈希、是否与当前版本相同、执行单状态、交付批次数和已验收批次数，可作为 setUnitStatus 升为 verified 的证据），采用次数、有已验收批次的执行单数和验收率；引用它且未结案的审查池案件；由哪条能力沉淀建议入库。只读。",
    request: z.object({ system_id: systemIdSchema, id: z.string().trim().min(1).max(200) }),
    response: z.object({
      runs: z.array(z.object({
        run_id: positive, project_id: positive, title: z.string(), status: z.string(), version: z.string(), current_version: z.boolean(),
        batches: z.number().int(), accepted_batches: z.array(z.string()),
      })),
      adoption: z.object({ runs: z.number().int(), projects: z.number().int(), runs_with_accepted: z.number().int(), acceptance_rate: z.number().nullable() }),
      open_cases: z.array(z.object({ case_id: positive, kind: z.string(), status: z.string(), title: z.string() })),
      proposals: z.array(z.object({ id: positive, run_id: positive, status: z.string(), version: z.string() })),
    }),
    async handler(ctx, args) {
      const registry = getDesignRegistry(false, designSystemsDir(ctx));
      const current = registry.units.find(item => item.system_id === args.system_id && item.manifest.id === args.id);
      const db = ctx.db<typeof schema>();
      const runs = await db.select().from(schema.runs);
      const out: { run_id: number; project_id: number; title: string; status: string; version: string; current_version: boolean; batches: number; accepted_batches: string[] }[] = [];
      for (const run of runs) {
        let pack: Record<string, unknown> | null = null;
        try { pack = asRecord(JSON.parse(run.taskPackJson)); } catch { continue; }
        const frozen = list(asRecord(pack?.["designStack"])?.["selected_units"]).map(asRecord)
          .find(item => item?.["id"] === args.id && item?.["system_id"] === args.system_id);
        if (!frozen) continue;
        const batches = parseRunBatches(run.batchesJson);
        out.push({
          run_id: run.id, project_id: run.projectId, title: run.title, status: run.status, version: String(frozen["version"] ?? ""),
          current_version: Boolean(current) && frozen["content_hash"] === current!.content_hash,
          batches: batches.length, accepted_batches: batches.filter(batch => batch.reviewed_at).map(batch => batch.id),
        });
      }
      out.sort((a, b) => b.run_id - a.run_id);
      const delivered = out.filter(item => item.batches > 0).length;
      const accepted = out.filter(item => item.accepted_batches.length > 0).length;
      const proposals = (await db.select().from(schema.capabilityProposals)).map(row => capabilityProposalSchema.parse(JSON.parse(row.recordJson)))
        .filter(item => item.unit.id === args.id && (item.resolution?.unit?.system_id ?? item.system_id) === args.system_id)
        .map(item => ({ id: item.id, run_id: item.run_id, status: item.status, version: item.resolution?.unit?.version ?? item.unit.version }));
      return {
        runs: out,
        adoption: { runs: out.length, projects: new Set(out.map(item => item.project_id)).size, runs_with_accepted: accepted, acceptance_rate: delivered ? accepted / delivered : null },
        open_cases: ((await unitReviewWarnings(ctx)).get(args.id) ?? []).map(item => ({ case_id: item.case_id, kind: item.kind, status: item.status, title: item.title })),
        proposals,
      };
    },
  }),
} satisfies ActionsModule;
