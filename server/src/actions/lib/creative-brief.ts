// 按项目类型推荐单元（由 film-types.ts 迁出，供推荐动作与创作简报共用）与创作简报的组装。
// 创作简报（借鉴 nextlevelbuilder/ui-ux-pro-max-skill 的「一次给出整套方案 + 交付前清单」）：
// 类型、推荐段落结构与现有场景、风格、特效分寸、要避免的做法、交付前清单合成一张，AI 开工前先读。
import type {SemanticSnapshot} from "../../../../shared/semantic-categories";
import { directionFor, directionSchema, terms, type Direction, type DirectionScene } from "./visual-intent";
import { z } from "../../../../runtime/actions";
import { briefStyleCardSchema, filmTypeLabels, findFilmType, type FilmTypeDef } from "../../../../shared/film-types";
import { standardBodySchema } from "../../../../shared/design-unit";
import type { Continuity } from "./continuity";
import type { UnitDetail } from "./design-unit-lookup";

export const itemSchema = z.object({
  id: z.string(), system_id: z.string(), kind: z.string(), name: z.string(), version: z.string(), status: z.string(),
  // explicit：单元声明适合该类型；keyword：名称、说明、标签、触发词或影片风格的适用场景命中类型关键词
  reason: z.enum(["explicit", "keyword"]), matched_by: z.array(z.string()), favorite: z.literal(true).optional(), favorite_resource_id: z.string().optional(), measure_targets:z.array(z.string()).max(4).optional(),
});
export const notForSchema = z.object({ id: z.string(), system_id: z.string(), kind: z.string(), name: z.string(), reason: z.string() });
export const LIMIT = 20;

function text(unit: UnitDetail): string {
  const suits = unit.kind === "style" && Array.isArray(unit.body["suits"]) ? (unit.body["suits"] as unknown[]).join(" ") : "";
  return [unit.id, unit.name, unit.description, ...unit.tags, ...unit.triggers, suits].join(" ").toLowerCase();
}

export function classify(units: UnitDetail[], type: FilmTypeDef | undefined, direction?: Direction) {
  const relevance = new Map<string, number>();
  const picked: z.infer<typeof itemSchema>[] = [];
  const notFor: z.infer<typeof notForSchema>[] = [];
  for (const unit of units) {
    if (unit.status === "deprecated") continue;
    const base = { id: unit.id, system_id: unit.system_id, kind: unit.kind, name: unit.name };
    const avoid = unit.kind === "style" && Array.isArray(unit.body["avoid_for"]) ? (unit.body["avoid_for"] as unknown[]).map(String) : [];
    // Without a selected type, stay within unrestricted assets and positive project cues.
    if (!type && (unit.film_types.length || avoid.length)) continue;
    const avoided = type ? avoid.filter(item => type.keywords.some(word => item.toLowerCase().includes(word.toLowerCase())) || item.includes(type.label)) : [];
    if (type && unit.film_types.length && !unit.film_types.includes(type.id)) {
      notFor.push({ ...base, reason: `声明只适合：${unit.film_types.map(id => filmTypeLabels[id as keyof typeof filmTypeLabels] ?? id).join("、")}` });
      continue;
    }
    if (avoided.length) { notFor.push({ ...base, reason: `风格写明不适合：${avoided.join("、")}` }); continue; }
    if ((unit.kind === "style" || !type) && direction) {
      const features = terms([unit.name, ...unit.tags, ...unit.triggers, unit.description].join(" "));
      const requested = direction.axes.flatMap(axis => axis.values);
      const values = features.flatMap(axis=>axis.values);
      const blocked = values.filter(word=>direction.exclude.includes(word) && !requested.includes(word));
      const conflict = features.find(f => ["材质", "色彩", "密度"].includes(f.axis) &&
        direction.axes.some(a=>a.axis===f.axis && !a.values.some(v=>f.values.includes(v))));
      if (blocked.length || conflict) {
        notFor.push({...base,reason:blocked.length ? "已排除 "+blocked.join("、") : "与指定"+conflict!.axis+"不同"});
        continue;
      }
      const matches = requested.filter(word=>values.includes(word));
      if (matches.length) {
        relevance.set(unit.system_id+"/"+unit.id, matches.length);
        picked.push({...base, version:unit.version,status:unit.status,reason:"keyword",matched_by:matches});
        continue;
      }
    }
    if (!type) continue;
    if (unit.film_types.includes(type.id)) { picked.push({ ...base, version: unit.version, status: unit.status, reason: "explicit", matched_by: [type.label] }); continue; }
    const haystack = text(unit);
    const matched = [...new Set([type.label, ...type.keywords].filter(word => word && haystack.includes(word.toLowerCase())))];
    if (matched.length) picked.push({ ...base, version: unit.version, status: unit.status, reason: "keyword", matched_by: matched });
  }
  picked.sort((a, b) => (relevance.get(b.system_id+"/"+b.id) ?? 0) - (relevance.get(a.system_id+"/"+a.id) ?? 0) || Number(b.reason === "explicit") - Number(a.reason === "explicit") || Number(b.status === "verified") - Number(a.status === "verified") ||
    b.matched_by.length - a.matched_by.length || a.id.localeCompare(b.id));
  return { picked, notFor };
}

export const briefSchema = z.object({
  film_type: z.string(),
  label: z.string(),
  description: z.string(),
  effects: z.enum(["restrained", "moderate", "rich"]),
  duration: z.object({ range: z.tuple([z.number(), z.number()]), total_seconds: z.number().nullable(), note: z.string() }),
  guidance: z.array(z.string()),
  structure: z.object({
    beats: z.array(z.object({ key: z.string(), title: z.string(), intent: z.string(), share: z.number(), target_seconds: z.number().nullable() })),
    current_scenes: z.array(z.object({ slug: z.string(), title: z.string(), seconds: z.number().nullable() })),
  }),
  // stack：项目设计系统栈冻结的影片风格；recommended：按类型推荐（没有栈里的风格时才给）
  type_style: briefStyleCardSchema.optional(),
  direction: directionSchema,
  styles: z.array(z.object({ id: z.string(), system_id: z.string(), name: z.string(), source: z.enum(["stack", "recommended"]) })),
  avoid: z.array(z.object({ item: z.string(), source: z.string() })),
  checklist: z.array(z.object({ item: z.string(), source: z.string() })),
  note: z.string(),
});
export type CreativeBrief = z.infer<typeof briefSchema>;

const EFFECTS_TEXT = { restrained: "保证关键信息可读，按叙事与氛围选择特效", moderate: "特效适中", rich: "特效可以放开，但要跟着一个统一的母题" } as const;

export function durationNote(type: FilmTypeDef, total: number | null): string {
  const [min, max] = type.duration;
  return total === null ? `还没设场景时长；${type.label}常见 ${min}–${max} 秒`
    : total < min ? `各场合计 ${total} 秒，比${type.label}常见的 ${min}–${max} 秒短` : total > max ? `各场合计 ${total} 秒，比${type.label}常见的 ${min}–${max} 秒长`
    : `各场合计 ${total} 秒，在${type.label}常见的 ${min}–${max} 秒之内`;
}

export function buildCreativeBrief(input: {
  filmType: string; fps: number; goal?: string; semantic?:SemanticSnapshot;
  scenes: (DirectionScene & { slug: string; title: string; durFrames: number })[];
  units: UnitDetail[];
  stackStyles: { id: string; system_id: string; name?: string }[];
  continuity: Continuity;
}): CreativeBrief | null {
  const type = findFilmType(input.filmType);
  if (!type) return null;
  const seconds = (frames: number) => (frames > 0 && input.fps > 0 ? Math.round((frames / input.fps) * 10) / 10 : null);
  const frames = input.scenes.reduce((sum, scene) => sum + Math.max(0, scene.durFrames), 0);
  const total = seconds(frames);
  const target = total ?? (type.duration[0] + type.duration[1]) / 2;
  const direction = directionFor(input.goal ?? "",input.scenes);
  const { picked } = classify(input.units, type, direction);
  const named = new Map(input.units.map(unit => [`${unit.system_id}/${unit.id}`, unit.name]));
  const styles = input.stackStyles.length
    ? input.stackStyles.map(item => ({ id: item.id, system_id: item.system_id, name: item.name ?? named.get(`${item.system_id}/${item.id}`) ?? item.id, source: "stack" as const }))
    : picked.filter(item => item.kind === "style").slice(0, 5).map(item => ({ id: item.id, system_id: item.system_id, name: item.name, source: "recommended" as const }));

  const standards = input.units.filter(unit => unit.kind === "standard" && unit.status !== "deprecated" && unit.system_id === "core")
    .flatMap(unit => { const body = standardBodySchema.safeParse(unit.body); return body.success ? [{ unit, body: body.data }] : []; })
    .sort((a, b) => a.unit.id.localeCompare(b.unit.id));
  const avoid = [
    ...type.avoid.map(item => ({ item, source: `${type.label}常见问题` })),
    ...direction.exclude.filter(v=>!direction.axes.some(a=>a.values.includes(v))).map(item=>({item,source:"明确排除"})),
  ].filter((entry, index, all) => all.findIndex(other => other.item === entry.item) === index);
  const typeStandards = new Set(type.standards);
  const checklist = [
    ...standards.filter(item => item.body.class === "baseline").map(item => ({ item: item.unit.name, source: "底线（不能省略）" })),
    ...standards.filter(item => typeStandards.has(item.unit.id) && item.body.class !== "baseline" && item.body.class !== "reflex").map(item => ({ item: item.unit.name, source: `${type.label}建议核对` })),
    ...input.continuity.issues.filter(issue => issue !== "还没有场景").map(item => ({ item, source: "连贯与节奏" })),
    ...input.continuity.tells.map(tell => ({ item: `${tell.title}：${tell.evidence}`, source: "分镜复核建议" })),
    ...standards.filter(item => item.body.class === "finish").map(item => ({ item: item.unit.name, source: "收尾检查（只提示）" })),
  ];
  return {
    film_type: type.id, label: input.semantic?.label??type.label, description: input.semantic?.description??type.description, effects: type.effects,
    duration: { range: type.duration, total_seconds: total, note: durationNote(type, total) },
    guidance: [...(input.semantic?input.semantic.general_prompt.split("\n").filter(Boolean):type.guidance), EFFECTS_TEXT[type.effects]],
    structure: {
      beats: type.structure.map(beat => ({ ...beat, target_seconds: Math.round(target * beat.share * 10) / 10 })),
      current_scenes: input.scenes.map(scene => ({ slug: scene.slug, title: scene.title, seconds: seconds(scene.durFrames) })),
    },
    ...(type.styleCard && { type_style:{...type.styleCard,status:input.stackStyles.length || direction.axes.length || direction.exclude.length?"reference-only":"default"} }),
    direction, styles, avoid, checklist,
    note: `创作简报（${filmTypeLabels[type.id]}）：开工前先读。建单前由 AI 自补可试看的观众目标，写入已有场景意图，用户明确要求优先；structure 是推荐的段落结构，可按项目调整；styles 优先用设计系统栈冻结的风格；type_style 是类型默认值，与明确参考冲突时让位，不改事实、绑定或其他底线；先看用户要求与本场保留项。direction 汇总各镜头的风格线索，试样可选；仅对命中的风格风险作对照，保留有信息、审美、情绪、空间或叙事作用的细节。`,
  };
}
