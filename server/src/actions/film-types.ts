// 项目类型与按类型推荐（借鉴 Leonxlnx/taste-skill：先判断是哪一类片子，再决定风格、标准和特效分寸）。
import { asc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { FILM_TYPES, filmTypeLabels, filmTypeSchema, findFilmType, type FilmTypeDef } from "../../../shared/film-types";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { loadDesignUnits, type UnitDetail } from "./lib/design-unit-lookup";

const positive = z.number().int().positive();
const itemSchema = z.object({
  id: z.string(), system_id: z.string(), kind: z.string(), name: z.string(), version: z.string(), status: z.string(),
  // explicit：单元声明适合该类型；keyword：名称、说明、标签、触发词或影片风格的适用场景命中类型关键词
  reason: z.enum(["explicit", "keyword"]), matched_by: z.array(z.string()),
});
const notForSchema = z.object({ id: z.string(), system_id: z.string(), kind: z.string(), name: z.string(), reason: z.string() });
const LIMIT = 20;

function text(unit: UnitDetail): string {
  const suits = unit.kind === "style" && Array.isArray(unit.body["suits"]) ? (unit.body["suits"] as unknown[]).join(" ") : "";
  return [unit.id, unit.name, unit.description, ...unit.tags, ...unit.triggers, suits].join(" ").toLowerCase();
}

function classify(units: UnitDetail[], type: FilmTypeDef) {
  const picked: z.infer<typeof itemSchema>[] = [];
  const notFor: z.infer<typeof notForSchema>[] = [];
  for (const unit of units) {
    if (unit.status === "deprecated") continue;
    const base = { id: unit.id, system_id: unit.system_id, kind: unit.kind, name: unit.name };
    const avoid = unit.kind === "style" && Array.isArray(unit.body["avoid_for"]) ? (unit.body["avoid_for"] as unknown[]).map(String) : [];
    const avoided = avoid.filter(item => type.keywords.some(word => item.toLowerCase().includes(word.toLowerCase())) || item.includes(type.label));
    if (unit.film_types.length && !unit.film_types.includes(type.id)) {
      notFor.push({ ...base, reason: `声明只适合：${unit.film_types.map(id => filmTypeLabels[id as keyof typeof filmTypeLabels] ?? id).join("、")}` });
      continue;
    }
    if (avoided.length) { notFor.push({ ...base, reason: `风格写明不适合：${avoided.join("、")}` }); continue; }
    if (unit.film_types.includes(type.id)) { picked.push({ ...base, version: unit.version, status: unit.status, reason: "explicit", matched_by: [type.label] }); continue; }
    const haystack = text(unit);
    const matched = [...new Set([type.label, ...type.keywords].filter(word => word && haystack.includes(word.toLowerCase())))];
    if (matched.length) picked.push({ ...base, version: unit.version, status: unit.status, reason: "keyword", matched_by: matched });
  }
  picked.sort((a, b) => Number(b.reason === "explicit") - Number(a.reason === "explicit") || Number(b.status === "verified") - Number(a.status === "verified") ||
    b.matched_by.length - a.matched_by.length || a.id.localeCompare(b.id));
  return { picked, notFor };
}

export const filmTypeActions = {
  listFilmTypes: defineAction({
    description: "列出可选的项目类型（发布片、预告片、功能演示、讲解片、品牌片、数据故事、MV、社媒短视频、其他）：说明、常见总时长、特效分寸（restrained 克制 / moderate 适中 / rich 可以放开）、匹配关键词、建议优先核对的判断标准和制作要点。只读。",
    request: z.object({}),
    response: z.object({ types: z.array(z.object({
      id: filmTypeSchema, label: z.string(), description: z.string(), duration: z.tuple([z.number(), z.number()]),
      effects: z.enum(["restrained", "moderate", "rich"]), keywords: z.array(z.string()), standards: z.array(z.string()), guidance: z.array(z.string()),
    })) }),
    async handler() {
      return { types: FILM_TYPES };
    },
  }),

  setProjectFilmType: defineAction({
    description: "设置项目类型（listFilmTypes 里的 id），传空字符串清空。类型写进任务包的 project.film_type，用于按类型推荐风格、标准和特效分寸；只是推荐，不限制使用其他单元。",
    request: z.object({ project_id: positive, film_type: z.union([filmTypeSchema, z.literal("")]) }),
    response: z.object({ film_type: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "project", action: "设置项目类型", targetType: "project", targetId: args.project_id }, async () => {
        const db = ctx.db<typeof schema>();
        const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
        if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
        await db.update(schema.projects).set({ filmType: args.film_type, updatedAt: new Date() }).where(eq(schema.projects.id, args.project_id));
        ctx.invalidateQueries();
        return { film_type: args.film_type };
      }, result => ({ detail: result.film_type ? `类型：${filmTypeLabels[result.film_type as keyof typeof filmTypeLabels]}` : "清空类型" }));
    },
  }),

  recommendForProject: defineAction({
    description: "按项目类型推荐：类型说明、制作要点和特效分寸；建议优先核对的判断标准（只列资料库里存在的）；按类型挑出的影片风格和其他单元（先列声明适合该类型的，再列关键词命中的，各最多 20 个），以及声明不适合该类型的单元；项目各场总时长与该类型常见时长的对照。项目没设类型时 film_type 为空，只返回类型清单提示。只读。",
    request: z.object({ project_id: positive }),
    response: z.object({
      film_type: z.string(),
      type: z.object({ label: z.string(), description: z.string(), duration: z.tuple([z.number(), z.number()]), effects: z.string(), guidance: z.array(z.string()) }).nullable(),
      standards: z.array(z.object({ id: z.string(), name: z.string(), class: z.string() })),
      styles: z.array(itemSchema),
      units: z.array(itemSchema),
      not_for: z.array(notForSchema),
      duration: z.object({ total_seconds: z.number().nullable(), note: z.string() }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
      if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
      const type = findFilmType(project.filmType);
      const scenes = await db.select({ dur: schema.scenes.durFrames }).from(schema.scenes).where(eq(schema.scenes.projectId, args.project_id)).orderBy(asc(schema.scenes.sortOrder));
      const frames = scenes.reduce((sum, scene) => sum + Math.max(0, scene.dur), 0);
      const total = frames > 0 && project.fps > 0 ? Math.round((frames / project.fps) * 10) / 10 : null;
      if (!type) {
        return { film_type: "", type: null, standards: [], styles: [], units: [], not_for: [],
          duration: { total_seconds: total, note: "还没设项目类型：先选类型，再看推荐" } };
      }
      const { units } = await loadDesignUnits(ctx);
      const { picked, notFor } = classify(units, type);
      const standards = type.standards.flatMap(id => {
        const unit = units.find(item => item.id === id && item.status !== "deprecated");
        return unit ? [{ id: unit.id, name: unit.name, class: String(unit.body["class"] ?? "") }] : [];
      });
      const [min, max] = type.duration;
      const note = total === null ? `还没设场景时长；${type.label}常见 ${min}–${max} 秒`
        : total < min ? `各场合计 ${total} 秒，比${type.label}常见的 ${min}–${max} 秒短` : total > max ? `各场合计 ${total} 秒，比${type.label}常见的 ${min}–${max} 秒长`
        : `各场合计 ${total} 秒，在${type.label}常见的 ${min}–${max} 秒之内`;
      return {
        film_type: type.id,
        type: { label: type.label, description: type.description, duration: type.duration, effects: type.effects, guidance: type.guidance },
        standards,
        styles: picked.filter(item => item.kind === "style").slice(0, LIMIT),
        units: picked.filter(item => item.kind !== "style" && item.kind !== "standard").slice(0, LIMIT),
        not_for: notFor.slice(0, LIMIT),
        duration: { total_seconds: total, note },
      };
    },
  }),
} satisfies ActionsModule;
