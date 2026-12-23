import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import type { Ctx } from "../../../../runtime/actions";
import { keywordPosition, normalizeKeywordText, retrievalTerms } from "../../../../shared/retrieval-keywords.mjs";
import {
  designAssetComponent, projectResourceWorkflow, sceneResourcePlan,
  type SceneResource, type SceneResourcePlan, type SceneResourceRole,
} from "../../../../shared/scene-resources";
import { registeredSkillKind, isBuiltInUnitKind } from "../../../../shared/skill-kind";
import * as schema from "../../schema";
import { parseMarks } from "./scene";
import { loadDesignUnits, type UnitDetail } from "./design-unit-lookup";
import { readProjectStack, resolveDesignStack } from "./design-stack";

type Scene = typeof schema.scenes.$inferSelect;
type Project = typeof schema.projects.$inferSelect;
type Selection = SceneResourcePlan["selected"][number];

const roleTerms: Record<SceneResourceRole, string[]> = {
  typography: ["排版", "版式", "字号", "字体", "字幕", "文字", "印刷", "typography", "text layout"],
  graphics: ["信息图", "图表", "图解", "条形图", "时间轴", "数据卡", "二维", "2d", "infographic", "chart", "svg"],
  motion: ["缓动", "补间", "滚动", "拖动", "转场", "入场", "逐帧", "弹簧", "动效", "动画", "gsap", "timeline", "tween", "motion"],
  spatial: ["三维", "立体", "镜头", "纸板", "3d", "2.5d", "three.js", "webgl", "glb", "camera"],
  character: ["人物", "面部", "四肢", "口型", "步态", "转身", "角色", "character", "rig"],
  effects: ["光泽", "辉光", "纹理", "材质", "阴影", "粒子", "喷溅", "烟花", "彩带", "shader", "particles"],
  sound: ["音乐", "配乐", "音效", "配音", "节拍", "乐句", "bpm", "music", "audio", "score"],
  visual: ["插画", "素材", "道具", "背景", "场景元素", "illustration", "props", "background"],
};
const kindTerms: Partial<Record<string, SceneResourceRole>> = {
  character: "character", typography: "typography", motion: "motion", effect: "effects", audio: "sound", icon: "graphics",
};
const broad = new Set(["动画", "动效", "三维", "立体", "二维", "文字", "画面", "镜头", "配乐", "连续", "场景", "设计", "标题",
  "声音", "使用", "时间", "视觉", "信息", "数据", "发布", "稳定", "范围", "出现", "标签", "独立", "现代",
  "支持", "实现", "世界", "开始", "计划", "同一", "建立", "采样", "示意", "开场",
  "visual", "animation", "motion", "graphics", "3d", "2d", "fps", "2.5d", "库", "three", "js"]);
const negativeClause = /^\s*(?:避免|禁止|不要|不用|无须|不使用|不加|不做|移除|去掉|without\b|avoid\b|no\b)\s*/iu;
const usageConstraint = /(?:挡住|遮挡|遮住|盖住|阻碍|干扰|取代|替代|盖过|混淆|写成|当作|过多|过快|过强|过度|重复|误导|超出)/u;
const splitClauses = /[\n；;。！？!?，,]/u;
const match = (text: string, term: string) => keywordPosition(text, normalizeKeywordText(term)) >= 0;
const joined = (values: string[]) => normalizeKeywordText(values.join("\n"));
const specificity = (term: string) => !broad.has(term) && !/^\d+$/u.test(term) &&
  (/\p{Script=Han}/u.test(term) ? term.length >= 2 : term.length >= 3);
const technologyOnly = /^(?:three\.js|gsap|webgl|canvas|webgpu|javascript|css|html|svg)$/iu;
const localPreview = (value: unknown) => typeof value === "string" &&
  /^\/guides\/[\p{L}\p{N}_.\-/]+$/u.test(value) && !value.split("/").includes("..") ? value : undefined;

function sceneCopy(scene: Scene) {
  return [scene.title, scene.intent, scene.style, scene.camera, scene.motion, scene.material, scene.sound, scene.keep];
}

export function sceneResourceBasis(scene: Scene) {
  return createHash("sha256").update(JSON.stringify([...sceneCopy(scene), scene.avoid, scene.marksJson])).digest("hex");
}

function prohibited(scene: Scene) {
  const clauses = [...sceneCopy(scene).flatMap(field => field.split(splitClauses).filter(part => negativeClause.test(part))),
    ...scene.avoid.split(splitClauses)];
  return clauses.filter(part => !usageConstraint.test(part)).flatMap(part => {
    const text = normalizeKeywordText(part.replace(negativeClause, "").trim());
    return text.length >= 2 ? [...new Set([text, ...retrievalTerms(text).filter(term => !broad.has(term))])] : [];
  });
}

function candidate(unit: UnitDetail, values: Pick<SceneResource, "role" | "kind" | "scope" | "reason"> & Partial<Pick<SceneResource, "component">>): SceneResource {
  const status = unit.open_case_ids.length || unit.status !== "verified" ? "candidate" : unit.origin === "capability" ? "connected" : "verified";
  const thumbnail = localPreview(unit.body["poster"]);
  const guide = localPreview(unit.body["guide"]);
  return {
    key: [unit.system_id, unit.id, values.component?.id].filter(Boolean).join(":"),
    unit_id: unit.id, system_id: unit.system_id, version: unit.version, content_hash: unit.content_hash,
    title: values.component?.title ?? unit.name, ref: unit.ref, status,
    source: String(unit.body["catalog_source"] ?? (unit.source.url || unit.source.origin)),
    ...(thumbnail && { thumbnail }), ...(guide && { guide }),
    ...values,
  };
}

function kindOf(unit: UnitDetail): SceneResource["kind"] | undefined {
  if (unit.kind === "skill") return "skill";
  if (unit.origin === "capability") {
    if (isBuiltInUnitKind(String(unit.body["capability_kind"]))) return undefined; // 已从原单元收录
    return registeredSkillKind(String(unit.body["capability_kind"])) ? "skill" : "capability";
  }
  if (unit.resource_kind) return "asset";
  if (unit.kind === "tool") return "capability";
  if (unit.kind === "template" || unit.kind === "recipe") return "asset";
  return undefined;
}

function isWorkflow(unit: UnitDetail) {
  return String(unit.body["capability_kind"]).toLowerCase() === "skill-pack" || unit.body["complete_workflow"] === true;
}

export function workflowOptions(units: UnitDetail[]) {
  return units.filter(unit => unit.status !== "deprecated" && isWorkflow(unit)).map(unit =>
    candidate(unit, { role: "visual", kind: kindOf(unit) ?? "capability", scope: "package", reason: [] }));
}

async function visibleUnits(ctx: Ctx, project: Project) {
  const { units } = await loadDesignUnits(ctx);
  const saved = await readProjectStack(ctx, project.id);
  if (!saved) return units;
  const { resolution, active_units } = await resolveDesignStack(ctx, saved.stack);
  const systemsInStack = new Set(resolution.layers.map(layer => layer.system_id));
  const decisions = new Set([...active_units.map(unit => unit.id), ...resolution.conflicts.map(item => item.unit_id)]);
  return [...active_units, ...units.filter(unit => !systemsInStack.has(unit.system_id) && !decisions.has(unit.id) &&
    (saved.stack.include_core || unit.system_id !== "core"))];
}

function rankScene(scene: Scene, units: UnitDetail[], filmType: string): SceneResource[] {
  const positives = joined(sceneCopy(scene).flatMap(field => field.split(splitClauses).filter(part => !negativeClause.test(part))));
  const blocked = prohibited(scene);
  const terms = retrievalTerms(positives).filter(specificity).slice(0, 160);
  const roles = Object.keys(roleTerms) as SceneResourceRole[];
  const activeRoles = roles.filter(role => roleTerms[role].some(term => match(positives, term)));
  const manualSkills = new Set(parseMarks(scene.marksJson).map(mark => `db:capabilities/${mark.skillId}`));
  const ranked: { resource: SceneResource; score: number }[] = [];
  for (const unit of units) {
    const kind = kindOf(unit);
    if (!kind || unit.status === "deprecated" || isWorkflow(unit) || manualSkills.has(unit.ref) ||
      (filmType && unit.film_types.length && !unit.film_types.includes(filmType))) continue;
    const components = designAssetComponent.array().safeParse(unit.body["components"]).data ?? [];
    const parts = components.length ? components : [undefined];
    for (const component of parts) {
      const identity = joined(component
        ? [component.title, ...component.keywords]
        : [unit.name, ...unit.tags, ...unit.triggers, unit.id.split("/").at(-1) ?? ""]);
      const detail = component ? identity : joined([identity, unit.description]);
      if (blocked.some(term => match(detail, term))) continue;
      const literalTerms = (component?.keywords ?? [...unit.triggers, ...unit.tags])
        .filter(term => specificity(normalizeKeywordText(term)) && match(positives, term));
      const identityTerms = terms.filter(term => match(identity, term));
      const detailTerms = terms.filter(term => !identityTerms.includes(term) && match(detail, term));
      const hits = [...new Set([...literalTerms, ...identityTerms, ...detailTerms])];
      const anchored = [...literalTerms, ...identityTerms];
      if (kind === "asset" ? !anchored.some(term => !technologyOnly.test(term)) : !anchored.length && detailTerms.length < 2) continue;
      const choices = component ? [component.role] : activeRoles.filter(role =>
        roleTerms[role].some(term => match(identity, term)) || role === kindTerms[unit.resource_kind ?? ""]);
      const eligible = choices.filter(role => activeRoles.includes(role));
      const role = component?.role ?? eligible.sort((a, b) => Number(hits.some(term => roleTerms[b].includes(term))) -
        Number(hits.some(term => roleTerms[a].includes(term))))[0] ?? "visual";
      const resource = candidate(unit, {
        kind, role, reason: hits.slice(0, 5), ...(component && { component }),
        scope: component ? "component" : unit.resource_kind ? "package" : "unit",
      });
      ranked.push({ resource, score: 5 * literalTerms.length + 3 * identityTerms.length + Math.min(3, detailTerms.length)
        + (eligible.length ? 2 : 0) + (component && literalTerms.length ? 3 : 0) });
    }
  }
  return ranked.sort((a, b) => b.score - a.score || a.resource.key.localeCompare(b.resource.key))
    .map(item => item.resource);
}

const slot = (item: Pick<SceneResource, "role" | "kind">) => `${item.role}:${item.kind}`;

function matchesCurrentScene(plan: SceneResourcePlan, scene: Scene) {
  return plan.basis === sceneResourceBasis(scene);
}

export function frozenSceneResources(plan: SceneResourcePlan | undefined, scene: Scene) {
  if (!plan) return [];
  const denied = prohibited(scene);
  const current = matchesCurrentScene(plan, scene);
  return plan.selected.filter(item => (current || item.selection !== "auto") &&
    !denied.some(term => match(joined([item.title, ...item.reason, ...(item.component?.keywords ?? [])]), term)));
}

export async function currentSceneResourceUnits(ctx: Ctx, project: Project) {
  return new Map((await visibleUnits(ctx, project)).map(unit => [`${unit.system_id}:${unit.id}`, unit]));
}

export function isCurrentSceneResource(item: Selection, units: Map<string, UnitDetail>) {
  const unit = units.get(`${item.system_id}:${item.unit_id}`);
  return Boolean(unit && unit.content_hash === item.content_hash && unit.version === item.version && unit.status !== "deprecated" &&
    (item.selection === "reference" || (unit.status === "verified" && !unit.open_case_ids.length)));
}

export async function scanSceneResources(ctx: Ctx, project: Project, scenes: Scene[], previous: Map<number, SceneResourcePlan>) {
  const units = await visibleUnits(ctx, project);
  const unitByRef = new Map(units.map(unit => [`${unit.system_id}:${unit.id}`, unit]));
  return scenes.map(scene => {
    const prior = previous.get(scene.id);
    const dismissed = prior?.dismissed ?? [];
    const excluded = new Set(dismissed.map(item => item.key));
    const selected: Selection[] = frozenSceneResources(prior, scene).filter(item =>
      item.selection !== "auto" && isCurrentSceneResource(item, unitByRef));
    const occupied = new Set(selected.filter(item => item.selection !== "reference").map(slot));
    const keys = new Set(selected.map(item => item.key));
    const manual = parseMarks(scene.marksJson).some(mark => mark.skillId);
    const candidates: SceneResource[] = [];
    const counts = new Map<string, number>();
    for (const item of rankScene(scene, units, project.filmType)) {
      if (keys.has(item.key) || excluded.has(item.key)) continue;
      const roleSlot = slot(item);
      const canAutoSelect = item.status !== "candidate" && item.role !== "visual" &&
        !(manual && item.kind === "skill") && !occupied.has(roleSlot);
      if (canAutoSelect) {
        selected.push({ ...item, selection: "auto" });
        occupied.add(roleSlot);
        keys.add(item.key);
      } else if ((counts.get(roleSlot) ?? 0) < 2) {
        candidates.push(item);
        counts.set(roleSlot, (counts.get(roleSlot) ?? 0) + 1);
      }
    }
    return { scene_id: scene.id, basis: sceneResourceBasis(scene), selected, candidates, dismissed };
  });
}

export async function readSceneResourcePlans(ctx: Ctx, scenes: readonly Scene[]) {
  const result = new Map<number, SceneResourcePlan>();
  const db = ctx.db<typeof schema>();
  for (let offset = 0; offset < scenes.length; offset += 400) {
    const ids = scenes.slice(offset, offset + 400).map(scene => scene.id);
    const rows = await db.select().from(schema.sceneResourcePlans).where(inArray(schema.sceneResourcePlans.sceneId, ids));
    for (const row of rows) result.set(row.sceneId, sceneResourcePlan.parse(JSON.parse(row.recordJson)));
  }
  return result;
}

export async function readResourceWorkflow(ctx: Ctx, projectId: number) {
  const [row] = await ctx.db<typeof schema>().select().from(schema.projectResourceWorkflows)
    .where(eq(schema.projectResourceWorkflows.projectId, projectId)).limit(1);
  return row ? projectResourceWorkflow.parse(JSON.parse(row.recordJson)).resource ?? null : null;
}

export function presentResourcePlan(plan: SceneResourcePlan, scene: Scene) {
  return { ...plan, stale: !matchesCurrentScene(plan, scene) };
}
