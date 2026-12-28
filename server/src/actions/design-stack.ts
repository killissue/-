import { styleVotesSchema, stageStyleDigestsSchema, stageStyleRecommendationSchema, stageStyleSelectionSchema, stageStyleSnapshotSchema, styleStageSchema } from "../../../shared/stage-style";
import { readProjectStageStyle, readStageSelection, recommendStageStyle } from "./lib/stage-style";
// 项目设计系统栈（综合体第 4 期）：读取、预览、保存，以及核对执行单冻结的栈。
import { and, desc, eq } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import {
  designStackInputSchema, designStackRecordSchema, reviewPendingSchema, selectedUnitSchema, stackResolutionSchema, type DesignStackInput,
} from "../../../shared/design-stack";
import { liveDesignSystemId } from "../retired-design-systems";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { legacyStack, readProjectStack, resolveDesignStack, stackCorpus } from "./lib/design-stack";
import { loadDesignUnits } from "./lib/design-unit-lookup";
import { stableStringify } from "./lib/hash";
import { asRecord } from "./lib/parse";
import { getRunRow } from "./lib/run";

const positive = z.number().int().positive();
const stageContext = z.object({ preferences:styleVotesSchema.optional(), version:z.number().int().nonnegative(), selection:stageStyleSelectionSchema, phases: stageStyleSnapshotSchema, unavailable: z.array(z.object({ stage: styleStageSchema, id: positive })) });
const resolvedSchema = z.object({ resolution: stackResolutionSchema, selected_units: z.array(selectedUnitSchema), review_pending: z.array(reviewPendingSchema) });

async function projectContext(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!project) throw new BusinessError(`项目 #${projectId} 不存在`);
  const [latest] = await db.select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, projectId)).orderBy(desc(schema.projectVersions.versionNo)).limit(1);
  const scenes = await db.select().from(schema.scenes).where(eq(schema.scenes.projectId, projectId));
  return { project, corpus: stackCorpus(project, latest?.script ?? "", scenes) };
}

export const designStackActions = {
  getProjectDesignStack: defineAction({
    readOnly: true,
    description: "读取项目的设计系统栈与解析结果：栈（从低到高：core → entries，靠后的优先；每项的用法 full / foundation-only / units-only）、钉选、展开后的各层、合并后的单元计数、冲突报告（同 id 覆盖、排除、钉选、互斥停用）、Token 覆盖、警告、指纹，以及按项目目标和场景文本命中的单元和其中待复核的单元。没有保存过栈的项目按旧的单选设计系统推出等价的栈（stored 为 false，version 为 0）。available_systems 列出可加入栈的全部设计系统。只读。",
    request: z.object({ project_id: positive, style_preview:z.object({stage:styleStageSchema,query:z.string().trim().max(240).optional()}).optional() }),
    response: resolvedSchema.extend({
      stored: z.boolean(), version: z.number().int().nonnegative(), stack: designStackInputSchema,
      stage_style: stageContext.optional(),
      style_recommendation: stageStyleRecommendationSchema.optional(),
      available_systems: z.array(z.object({ id: z.string(), name: z.string(), origin: z.string() })),
    }),
    async handler(ctx, args) {
      const { project, corpus } = await projectContext(ctx, args.project_id);
      const record = await readProjectStack(ctx, args.project_id);
      const stack = record?.stack ?? legacyStack(project.designSystemId);
      const resolved = await resolveDesignStack(ctx, stack, corpus);
      const selectedStyle = readStageSelection(project.stageStyleJson);
      const { registry } = await loadDesignUnits(ctx);
      return {
        stored: Boolean(record), version: record?.version ?? 0, stack, ...resolved,
        stage_style:{preferences:selectedStyle.preferences,version:selectedStyle.version,selection:selectedStyle.stages,...await readProjectStageStyle(ctx,selectedStyle.stages,false,selectedStyle.digests ?? {})},
        ...(args.style_preview && { style_recommendation:await recommendStageStyle(ctx,args.style_preview.stage,
          args.style_preview.query?.trim() || project.goal,selectedStyle.stages) }),
        available_systems: registry.systems.filter(system => system.id !== "core").map(system => ({ id: system.id, name: system.name, origin: system.origin })),
      };
    },
  }),

  previewDesignStack: defineAction({
    readOnly: true,
    description: "不保存，按给定的设计系统栈解析并返回合并结果、冲突报告和按项目文本命中的单元，供界面实时预览。栈引用不存在的设计系统或继承有问题时拒绝。只读。",
    request: z.object({ project_id: positive, stack: designStackInputSchema }),
    response: resolvedSchema,
    async handler(ctx, args) {
      const { corpus } = await projectContext(ctx, args.project_id);
      return await resolveDesignStack(ctx, args.stack, corpus);
    },
  }),

  setProjectDesignStack: defineAction({
    description: "保存项目的设计系统栈；传 style_selection 时保存各阶段经验编号，可用 style_preferences 对已选版本明确反馈 more 或 less，空对象清除反馈，expected_version 对应 stage_style.version，不触碰设计系统栈。设计系统栈（有序，靠后的优先；可设每项用法、钉选单元或 Token 的来源、关闭 core）。expected_version 为读取时的 version（从未保存过为 0），不一致即拒绝。stack 为 null 时删除已保存的栈，回到旧的单选设计系统。保存后项目的 design_system_id 改为栈里最上面的上游设计系统（旧任务包段落照常读取）。互斥冲突只警告不阻止，结果在 warnings 和 conflicts 里返回；之后建的执行单会把栈的解析结果冻结进任务包，已有执行单的规划漂移比较会发现变化。",
    request: z.union([
      z.strictObject({ project_id: positive, expected_version: z.number().int().nonnegative(), stack: designStackInputSchema.nullable() }),
      z.strictObject({ project_id: positive, expected_version: z.number().int().nonnegative(), style_selection:stageStyleSelectionSchema, style_preferences:styleVotesSchema.optional(), style_digests:stageStyleDigestsSchema.default({}) }),
    ]),
    response: z.object({ version: z.number().int().nonnegative(), design_system_id: z.string(), warnings: z.array(z.string()), conflict_count: z.number().int() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "project", action: "设置设计系统栈", targetType: "project", targetId: args.project_id }, async () => {
        const { project, corpus } = await projectContext(ctx, args.project_id);
        const db = ctx.db<typeof schema>();
        if ("style_selection" in args) {
          const record = readStageSelection(project.stageStyleJson);
          if (record.version !== args.expected_version) throw new BusinessError("分阶段风格已被修改，请刷新后再操作");
          const choice=await readProjectStageStyle(ctx,args.style_selection,true,args.style_digests);
          const digests=Object.fromEntries(Object.values(choice.phases).flat().map(rule=>[rule.id,rule.digest]));
          if(Object.keys(args.style_preferences??{}).some(id=>!Object.hasOwn(digests,id)))
            throw new BusinessError("只能对已选且版本有效的风格规则反馈");
          const preferences=args.style_preferences ?? Object.fromEntries(
            Object.entries(record.preferences??{}).filter(([id])=>digests[id] && digests[id]===record.digests?.[id]));
          const version = record.version + 1;
          const changed = await db.update(schema.projects).set({
            stageStyleJson: JSON.stringify({version,stages:args.style_selection,digests,...(Object.keys(preferences).length && {preferences})}),updatedAt:new Date(),
          }).where(and(eq(schema.projects.id,args.project_id),eq(schema.projects.stageStyleJson,project.stageStyleJson)))
            .returning({id:schema.projects.id});
          if (!changed.length) throw new BusinessError("分阶段风格已被修改，请刷新后再操作");
          ctx.invalidateQueries();
          return {version,design_system_id:liveDesignSystemId(project.designSystemId),warnings:[],conflict_count:0};
        }
        const record = await readProjectStack(ctx, args.project_id);
        if ((record?.version ?? 0) !== args.expected_version) throw new BusinessError("项目的设计系统栈已被修改，请刷新后再操作");
        if (args.stack === null) {
          if (record) await db.delete(schema.projectDesignStacks).where(eq(schema.projectDesignStacks.projectId, args.project_id));
          ctx.invalidateQueries();
          return { version: 0, design_system_id: liveDesignSystemId(project.designSystemId), warnings: [], conflict_count: 0 };
        }
        const { resolution } = await resolveDesignStack(ctx, args.stack, corpus);
        const version = (record?.version ?? 0) + 1;
        const now = new Date().toISOString();
        const next = designStackRecordSchema.parse({ project_id: args.project_id, version, stack: args.stack, updated_at: now });
        const values = { version, updatedAt: now, recordJson: JSON.stringify(next) };
        if (record) {
          const done = await db.update(schema.projectDesignStacks).set(values)
            .where(eq(schema.projectDesignStacks.projectId, args.project_id)).returning({ id: schema.projectDesignStacks.projectId });
          if (!done.length) throw new BusinessError("项目的设计系统栈已被修改，请刷新后再操作");
        } else {
          await db.insert(schema.projectDesignStacks).values({ projectId: args.project_id, ...values });
        }
        await db.update(schema.projects).set({ designSystemId: resolution.legacy_design_system_id, updatedAt: new Date() }).where(eq(schema.projects.id, args.project_id));
        ctx.invalidateQueries();
        return { version, design_system_id: resolution.legacy_design_system_id, warnings: resolution.warnings, conflict_count: resolution.conflicts.length };
      }, result => ({ detail: "style_selection" in args ? `分阶段风格 v${result.version}，未修改设计系统栈` : args.stack === null ? "删除设计系统栈，回到单选设计系统" :
        `v${result.version} · ${["core", ...args.stack.entries.map(entry => entry.system_id)].filter(id => id !== "core" || args.stack!.include_core).join(" → ")}${result.warnings.length ? ` · 警告 ${result.warnings.length} 条` : ""}` }));
    },
  }),

  checkRunDesignStack: defineAction({
    readOnly: true,
    description: "核对执行单任务包里冻结的设计系统栈与现在是否一致：冻结的单元有没有改过内容、废弃、找不到或正被审查池复核（under_review），各层设计系统清单有没有变化，项目当前保存的栈是否已经换了，以及按冻结的栈重新解析的指纹是否相同。没有冻结栈（项目当时没设栈）的执行单 frozen 为 false。只读。",
    request: z.object({ run_id: positive }),
    response: z.object({
      frozen: z.boolean(),
      fingerprint_same: z.boolean().nullable(),
      project_stack_changed: z.boolean(),
      units: z.array(z.object({
        unit_id: z.string(), system_id: z.string(), kind: z.enum(["changed", "deprecated", "missing", "under_review"]),
        frozen_version: z.string(), current_version: z.string().nullable(), case_ids: z.array(positive),
      })),
      layers: z.array(z.object({ system_id: z.string(), kind: z.enum(["changed", "missing"]), frozen_version: z.string(), current_version: z.string().nullable() })),
    }),
    async handler(ctx, args) {
      const run = await getRunRow(ctx, args.run_id);
      let pack: Record<string, unknown> | null = null;
      try { pack = asRecord(JSON.parse(run.taskPackJson)); } catch { pack = null; }
      const frozen = asRecord(pack?.["designStack"]);
      if (!frozen) return { frozen: false, fingerprint_same: null, project_stack_changed: false, units: [], layers: [] };
      const stackParsed = designStackInputSchema.safeParse(frozen["stack"]);
      const { registry, units } = await loadDesignUnits(ctx);
      const unitOut: { unit_id: string; system_id: string; kind: "changed" | "deprecated" | "missing" | "under_review"; frozen_version: string; current_version: string | null; case_ids: number[] }[] = [];
      for (const raw of Array.isArray(frozen["selected_units"]) ? frozen["selected_units"] : []) {
        const item = asRecord(raw);
        if (!item || typeof item["id"] !== "string" || typeof item["system_id"] !== "string") continue;
        const base = { unit_id: item["id"], system_id: item["system_id"], frozen_version: String(item["version"] ?? "") };
        const now = units.find(unit => unit.id === base.unit_id && unit.system_id === base.system_id);
        if (!now) { unitOut.push({ ...base, kind: "missing", current_version: null, case_ids: [] }); continue; }
        if (now.status === "deprecated") unitOut.push({ ...base, kind: "deprecated", current_version: now.version, case_ids: [] });
        else if (now.content_hash !== item["content_hash"]) unitOut.push({ ...base, kind: "changed", current_version: now.version, case_ids: [] });
        if (now.open_case_ids.length) unitOut.push({ ...base, kind: "under_review", current_version: now.version, case_ids: now.open_case_ids });
      }
      const layerOut: { system_id: string; kind: "changed" | "missing"; frozen_version: string; current_version: string | null }[] = [];
      for (const raw of Array.isArray(frozen["layers"]) ? frozen["layers"] : []) {
        const item = asRecord(raw);
        if (!item || typeof item["system_id"] !== "string") continue;
        const now = registry.systems.find(system => system.id === item["system_id"]);
        if (!now) layerOut.push({ system_id: item["system_id"], kind: "missing", frozen_version: String(item["version"] ?? ""), current_version: null });
        else if (now.manifest_hash !== item["manifest_hash"]) layerOut.push({ system_id: now.id, kind: "changed", frozen_version: String(item["version"] ?? ""), current_version: now.version });
      }
      let fingerprintSame: boolean | null = null;
      if (stackParsed.success) {
        try { fingerprintSame = (await resolveDesignStack(ctx, stackParsed.data)).resolution.fingerprint === frozen["fingerprint"]; }
        catch { fingerprintSame = null; }
      }
      const current = await readProjectStack(ctx, run.projectId);
      const projectStackChanged = !stackParsed.success || !current || stableStringify(current.stack) !== stableStringify(stackParsed.data as DesignStackInput);
      return { frozen: true, fingerprint_same: fingerprintSame, project_stack_changed: projectStackChanged, units: unitOut, layers: layerOut };
    },
  }),
} satisfies ActionsModule;
