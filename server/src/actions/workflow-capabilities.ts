import { capabilityMatchInput, capabilityMatchResult } from "../../../shared/capability-match";
import { capabilityPathInput, capabilityPathResult } from "../../../shared/capability-paths";
import { findRegisteredCapabilityPaths, matchRegisteredCapabilities } from "./lib/capability-match";
import { toolSlugs } from "../../../shared/capability-tools.mjs";
import { desc, eq, sql } from "drizzle-orm";
import { defineAction, type ActionsModule, type Ctx, z } from "../../../runtime/actions";
import { parseRunSteps, runStepsSchema, stepPlanSchema, stepUseInputSchema } from "../../../shared/execution";
import { favoriteFirst } from "../../../shared/library-ranking.mjs";
import { readLibraryFavorites } from "./library-favorites";
import { registeredSkillKind } from "../../../shared/skill-kind";
import { lciEventSchema } from "../../../shared/lci-event.mjs";
import { materializeLciTraces } from "../lci";
import * as schema from "../schema";
import { audited } from "./lib/audit";
import { isRetiredCatalogCapability, isCoreReviewSlug } from "./lib/capability";
import { asRecord, okResponse, parseStringArray } from "./lib/parse";
import { getRunRow } from "./lib/run";

const target = { run_id: z.number().int().positive(), key: stepPlanSchema.shape.key };
const slug = stepUseInputSchema.shape.slug;
const queries = ["runs", "run-mode", "step-capabilities", "logs"] as const;
const scenesSchema = z.object({ id: z.string(), title: z.string() });
const optionSchema = z.object({
  slug, name: z.string(), status: z.enum(["registered-manual", "wired", "removed"]), version: z.string(), chosen: z.boolean(),
  recent: z.object({ successful: z.number(), finished: z.number() }).optional(),
  used: z.boolean(), matched: z.array(z.string()),
});
const usageSchema = z.object({
  slug, finished: z.number().int().nonnegative(), successful: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(), goals: z.number().int().nonnegative(),
});

function parseObject(json: string) {
  try { return asRecord(JSON.parse(json)); }
  catch { return null; }
}

async function stepTarget(ctx: Ctx, runId: number, key: string) {
  const run = await getRunRow(ctx, runId);
  const steps = parseRunSteps(run.stepsJson);
  const step = steps.find(item => item.key === key);
  if (!step || steps.some(item => item.parent_key === key)) throw new Error("请选择一个具体小目标");
  return { run, steps, step };
}

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase();
}

function sceneText(scene: Record<string, unknown>) {
  const layerText = Array.isArray(scene.layers) ? scene.layers.flatMap(raw => {
    const layer = asRecord(raw);
    return [layer?.type, layer?.content];
  }) : [];
  return [scene.title, scene.id, scene.why, scene.intent, scene.style, scene.camera, scene.motion, scene.material, scene.sound, ...layerText]
    .filter(value => typeof value === "string").join("\n");
}

type History = { successful: number; finished: number };
function reliability(option: z.output<typeof optionSchema>) {
  const row = option.recent;
  // No evidence of creative quality. Only break equally relevant ties with operational reliability.
  return option.matched.length && row && row.finished >= 3 ? (row.successful + 2) / (row.finished + 4) : 0.5;
}

async function recentHistory(ctx: Ctx, catalogue: { slug: string; version: string }[]) {
  const lci = schema.lciEvents;
  const records = await ctx.db<typeof schema>().select({ payloadJson: lci.payloadJson }).from(lci)
    .orderBy(desc(lci.at), desc(lci.id)).limit(512);
  const versions = new Map(catalogue.map(c => [c.slug, c.version]));
  const history = new Map<string, History>();
  const observations = records.flatMap(record => {
    const event = lciEventSchema.safeParse(parseObject(record.payloadJson));
    return event.success ? [event.data] : [];
  });
  for (const { start, finish } of materializeLciTraces(observations)) {
    if (!finish || start.source !== "live") continue;
    const slug = toolSlugs(start.tool).find(key => versions.has(key));
    if (!slug || (start.version && versions.get(slug) && start.version !== versions.get(slug))) continue;
    const row = history.get(slug) ?? { successful: 0, finished: 0 };
    row.finished++;
    if (finish.result === "success") row.successful++;
    history.set(slug, row);
  }
  return history;
}

export const workflowCapabilityActions = {
  matchCapabilityNeeds: defineAction({
    readOnly: true,
    description: "只读按能力契约匹配：AI 从创作意图拆为逐对象的可验收结果（角色 effect、维度、模式、产物与当前输入）。二维字幕单列，不把整镜切成二维。未声明的特效可选，未知能力用 custom 报缺口。不会执行、选中工具或写使用记录。",
    request: capabilityMatchInput,
    response: capabilityMatchResult,
    handler: matchRegisteredCapabilities,
  }),

  findCapabilityPaths: defineAction({
    readOnly: true,
    description: "只读反向能力寻路：按同一对象的目标效果和已有输入查找最多三条类型契约连通方案，自动生成拓扑 inputs_from 与可选 choices。只查询当前登记能力，缺口、循环、预算和环境待核对显式返回；由 AI 选择，不会自动安装、执行或写记录。",
    request: capabilityPathInput, response: capabilityPathResult,
    handler:findRegisteredCapabilityPaths,
  }),

  getRunStepCapabilities: defineAction({
    readOnly: true,
    description: "有结构化能力规划时按冻结契约显示候选，无规划的旧单才按触发词显示候选。返回候选、选用和实际使用；只读。可限制到单个冻结场景。",
    request: z.object({ ...target, scene_id: z.string().trim().min(1).optional() }),
    response: z.object({ scenes: z.array(scenesSchema), options: z.array(optionSchema) }),
    async handler(ctx, args) {
      const { run, step } = await stepTarget(ctx, args.run_id, args.key);
      const pack = parseObject(run.taskPackJson);
      const scenes = (Array.isArray(pack?.scenes) ? pack.scenes : []).flatMap(raw => {
        const scene = asRecord(raw);
        return scene && typeof scene.id === "string" && scene.id
          ? [{ id: scene.id, title: typeof scene.title === "string" ? scene.title : scene.id, text: sceneText(scene) }]
          : [];
      });
      if (args.scene_id && !scenes.some(scene => scene.id === args.scene_id)) throw new Error("此场景不在当前执行单的冻结计划里");
      const corpus = normalize([step.title, ...scenes.filter(scene => !args.scene_id || scene.id === args.scene_id).map(scene => scene.text)].join("\n"));
      const catalogue = (await ctx.db<typeof schema>().select().from(schema.capabilities)).filter(row => !isRetiredCatalogCapability(row));
      const history = step.capability_match ? new Map() : await recentHistory(ctx, catalogue);
      const choices = new Set(step.capability_choices ?? []);
      const used = new Set((step.usage ?? []).map(item => item.slug));
      const typed = step.capability_match && new Map(catalogue.map(row => [row.slug,
        step.capability_plan?.scene_id && args.scene_id && step.capability_plan.scene_id !== args.scene_id ? []
          : step.capability_match!.results.filter(item => item.candidates.some(candidate =>
            candidate.slug === row.slug && candidate.version === row.version)).map(item => item.need.outcome),
      ]));
      const options: z.output<typeof optionSchema>[] = catalogue
        .filter(row => !typed || typed.get(row.slug)?.length || choices.has(row.slug) || used.has(row.slug))
        .map(capability => ({
        slug: capability.slug, name: capability.name, status: capability.status, version: capability.version,
        recent: history.get(capability.slug),
        chosen: choices.has(capability.slug), used: used.has(capability.slug),
        matched: typed?.get(capability.slug) ?? [...new Set(parseStringArray(capability.triggersJson).map(text => text.trim()))]
          .filter(text => text && corpus.includes(normalize(text))),
      }));
      const available = new Set(options.map(item => item.slug));
      for (const slug of choices) if (!available.has(slug)) {
        options.push({ slug, name: slug, status: "removed", version: "", chosen: true, used: used.has(slug), matched: [] });
      }
      const favoriteIds = new Set((await readLibraryFavorites(ctx)).capability_ids);
      const favorites = new Set(catalogue.filter(capability => favoriteIds.has(capability.id)).map(capability => capability.slug));
      return {
        scenes: scenes.map(({ id, title }) => ({ id, title })),
        options: favoriteFirst(options, item => favorites.has(item.slug),
          (a, b) => Number(b.chosen) - Number(a.chosen) || b.matched.length - a.matched.length ||
            reliability(b) - reliability(a) || a.slug.localeCompare(b.slug)),
      };
    },
  }),

  recordRunStepCapability: defineAction({
    description: "给具体小目标添加或移除选用能力，或在实际运行、采用后登记证据。选用不产生使用记录，登记不改变小目标进度。",
    request: z.object({ ...target, slug, change: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("choose"), selected: z.boolean() }),
      z.object({ kind: z.literal("use"), evidence: z.string().trim().min(1).max(2000) }),
    ]) }),
    response: okResponse,
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "登记小目标能力", targetType: "run", targetId: args.run_id }, async () => {
        const { run, steps, step } = await stepTarget(ctx, args.run_id, args.key);
        if (run.status === "done" || run.status === "failed") throw new Error("终态执行单的能力记录只读");
        const db = ctx.db<typeof schema>();
        const [capability] = await db.select().from(schema.capabilities).where(eq(schema.capabilities.slug, args.slug));
        const now = new Date();
        const beforeUses = new Set(step.usage?.map(item => item.slug));
        if (args.change.kind === "choose") {
          const choices = new Set(step.capability_choices ?? []);
          if (args.change.selected) {
            if (!capability || isRetiredCatalogCapability(capability)) throw new Error("此能力已从当前登记表移除");
            if (choices.has(args.slug)) return { ok: true as const };
            if (choices.size >= 30) throw new Error("每个小目标最多选用 30 项能力");
            choices.add(args.slug);
          } else if (!choices.delete(args.slug)) return { ok: true as const };
          step.capability_choices = [...choices];
        } else {
          if (!capability || isRetiredCatalogCapability(capability)) throw new Error("此能力已从当前登记表移除");
          if (step.status === "pending") throw new Error("小目标尚未开始，请在实际执行或采用后登记证据");
          const records = [...(step.usage ?? [])];
          const existing = records.find(item => item.slug === capability.slug && item.version === capability.version);
          if (existing?.evidence) return { ok: true as const };
          if (existing) existing.evidence = args.change.evidence;
          else records.push({ slug: capability.slug, kind: registeredSkillKind(capability.kind) ? "skill" : "capability",
            name: capability.name, version: capability.version, at: now.toISOString(), evidence: args.change.evidence });
          step.usage = records.slice(-30);
        }
        await db.update(schema.runs).set({ stepsJson: JSON.stringify(runStepsSchema.parse(steps)), updatedAt: now }).where(eq(schema.runs.id, run.id));
        const nextUses = new Set(step.usage?.map(item => item.slug));
        const usageChanged = beforeUses.size !== nextUses.size || [...nextUses].some(slug => !beforeUses.has(slug));
        ctx.invalidateQueries([...queries, ...(usageChanged ? ["capability-usage"] : [])]);
        return { ok: true as const };
      }, () => ({ detail: args.key + " · " + args.slug + " · " + args.change.kind }));
    },
  }),

  getCapabilityUsage: defineAction({
    readOnly: true,
    description: "按当前登记能力统计已结束的工具调用及记录实际使用的小目标数，两种计数各自去重。只读。",
    request: z.object({}),
    response: z.object({ rows: z.array(usageSchema) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const lci = schema.lciEvents;
      const [caps, runs, events] = await Promise.all([
        db.select({ slug: schema.capabilities.slug }).from(schema.capabilities),
        db.select({ stepsJson: schema.runs.stepsJson }).from(schema.runs).where(sql`instr(${schema.runs.stepsJson}, '"usage"') > 0`),
        db.select({ payloadJson: lci.payloadJson }).from(lci).where(sql`EXISTS (
          SELECT 1 FROM lci_events AS paired
          WHERE paired.id = substr(${lci.id}, 1, length(${lci.id}) - length(${lci.kind})) ||
            CASE ${lci.kind} WHEN 'tool_started' THEN 'tool_finished' ELSE 'tool_started' END
        )`),
      ]);
      const rows = new Map(caps.filter(capability=>!isCoreReviewSlug(capability.slug)).map(capability => [capability.slug,
        { slug: capability.slug, finished: 0, successful: 0, failed: 0, goals: 0 }]));
      for (const run of runs) {
        for (const step of parseRunSteps(run.stepsJson)) {
          for (const used of new Set((step.usage ?? []).map(item => item.slug))) {
            const row = rows.get(used);
            if (row) row.goals++;
          }
        }
      }
      const observations = events.flatMap(record => {
        const event = lciEventSchema.safeParse(parseObject(record.payloadJson));
        return event.success ? [event.data] : [];
      });
      for (const { start, finish } of materializeLciTraces(observations)) {
        if (!finish) continue;
        const row = toolSlugs(start.tool).map(key => rows.get(key)).find(Boolean);
        if (!row) continue;
        row.finished++;
        if (finish.result === "success") row.successful++;
        else row.failed++;
      }
      return { rows: [...rows.values()] };
    },
  }),
} satisfies ActionsModule;
