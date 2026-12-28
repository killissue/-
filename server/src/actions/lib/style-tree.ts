// 语义风格树服务端入口：从设计注册表读 style 单元的 semantic 挂位，
// 给扩散选风格、recommend、词表检索共用同一棵树（shared/style-tree.ts 定分级与距离）。
import { resolve } from "node:path";
import { z } from "../../../../runtime/actions";
import { filmStyleBodySchema } from "../../../../shared/design-unit";
import {
  STYLE_FAMILIES, STYLE_GRADES, rankStylesBySemantic, styleFamilyMap,
  type StyleNode,
} from "../../../../shared/style-tree";
import { readFavoriteIds } from "../library-favorites";
import { availableDesignResources } from "../design-library";
import { favoriteFirst } from "../../../../shared/library-ranking.mjs";
import { loadDesignRegistry, type DesignRegistry } from "../../design-registry";
import type { Ctx } from "../../../../runtime/actions";

export function loadStyleNodes(ctx: Ctx, registry?: DesignRegistry): StyleNode[] {
  const reg = registry ?? loadDesignRegistry(resolve(ctx.paths.library, "design-systems"), true);
  const nodes: StyleNode[] = [];
  const favorites = new Set(readFavoriteIds(ctx).resource_ids);
  // A deleted or project-only resource cannot promote a global style.
  let available = new Set<string>();
  if (favorites.size) try { available = new Set(availableDesignResources(ctx.paths.library, {}, ctx.paths.data).keys()); } catch { /* advisory only */ }
  for (const unit of reg.units) {
    const m = unit.manifest;
    if (unit.origin !== "manifest" || m.kind !== "style" || m.status === "deprecated") continue;
    const body = filmStyleBodySchema.safeParse(m.body ?? {});
    const semantic = body.success ? body.data.semantic : undefined;
    if (!semantic) continue; // 未挂树的旧风格不进语义层，仍可字面检索
    const preferred = semantic.resource_ids?.find(id => favorites.has(id) && available.has(id));
    nodes.push({
      ref: m.id, system_id: unit.system_id, name: m.name, status: m.status, version:m.version,
      triggers: m.triggers, tags: m.tags, semantic,
      ...(preferred && { favorite: true, favorite_resource_id: preferred }),
    });
  }
  return nodes.sort((a, b) => a.ref.localeCompare(b.ref));
}

export const styleOptionSchema = z.object({
  ref: z.string(), system_id: z.string(), name: z.string(),
  family: z.enum(STYLE_FAMILIES), grade: z.enum(STYLE_GRADES),
  techniques: z.array(z.string()), measure_targets: z.array(z.string()),
  evidence_projects: z.array(z.number()),
  favorite: z.literal(true).optional(),
  favorite_resource_id: z.string().optional(),
});
export type StyleOption = z.infer<typeof styleOptionSchema>;

export const toStyleOption = (node: StyleNode): StyleOption => ({
  ref: node.ref, system_id: node.system_id, name: node.name,
  family: node.semantic.family, grade: node.semantic.grade,
  techniques: node.semantic.techniques, measure_targets: node.semantic.measure_targets,
  evidence_projects: node.semantic.evidence_projects,
  ...(node.favorite && { favorite: true as const, favorite_resource_id: node.favorite_resource_id }),
});

export const selectedStyleSchema = z.object({
  ref: z.string(), name: z.string(), family: z.enum(STYLE_FAMILIES), grade: z.enum(STYLE_GRADES),
  techniques: z.array(z.string()), measure_targets: z.array(z.string()),
});
export type SelectedStyle = z.infer<typeof selectedStyleSchema>;

// 把扩散/场景选的 ref 解析成执行方直接能用的结构化风格（量尺目标随行）；解析不到返回 undefined 不拦工。
export function resolveSelectedStyle(ctx: Ctx, ref: string | undefined | null): SelectedStyle | undefined {
  if (!ref) return undefined;
  try {
    const node = loadStyleNodes(ctx).find((n) => n.ref === ref);
    if (!node) return undefined;
    return { ref: node.ref, name: node.name, family: node.semantic.family, grade: node.semantic.grade,
      techniques: node.semantic.techniques, measure_targets: node.semantic.measure_targets };
  } catch { return undefined; }
}

// 扩散 style 格候选：先大类地图（渐进披露），再按当前格文字/关键词给语义排序候选；
// recent 是最近用过的风格 ref（调用方从执行单任务包读），repeated 为重复提醒。
export const styleOptionsSchema = z.object({
  families: z.array(z.object({
    family: z.enum(STYLE_FAMILIES),
    styles: z.array(z.object({ ref: z.string(), name: z.string(), grade: z.enum(STYLE_GRADES) })),
    note: z.string().optional(),
  })),
  candidates: z.array(styleOptionSchema.extend({ via: z.string() })),
  recent: z.array(z.object({ ref: z.string(), name: z.string(), project_id: z.number() })),
  repeated_style: z.object({ ref: z.string(), name: z.string(), count: z.number(), note: z.string() }).optional(),
  note: z.string(),
});

export function buildStyleOptions(
  nodes: StyleNode[],
  queryText: string,
  recent: { ref: string; project_id: number }[],
  selectedRef?: string,
): z.infer<typeof styleOptionsSchema> {
  const byRef = new Map(nodes.map((node) => [node.ref, node]));
  const ranked = rankStylesBySemantic(queryText, nodes);
  // 同大类优先：命中风格的同大类兄弟补进候选（排在直接命中之后）。
  const hitFamilies = new Set(ranked.map((row) => row.node.semantic.family));
  const siblings = nodes
    .filter((node) => hitFamilies.has(node.semantic.family) && !ranked.some((row) => row.node.ref === node.ref))
    .map((node) => ({ node, score: 3, via: `同大类 ${node.semantic.family} 备选` }));
  const selected = selectedRef ? byRef.get(selectedRef) : undefined;
  const other = [...ranked, ...favoriteFirst(siblings, row => !!row.node.favorite)].filter(row => row.node.ref !== selectedRef);
  const candidates = [...(selected ? [{ node: selected, via: "已选风格" }] : []), ...other].slice(0, 8)
    .map((row) => ({ ...toStyleOption(row.node), via: row.via }));
  const recentNamed = recent
    .filter((row) => byRef.has(row.ref))
    .slice(0, 3)
    .map((row) => ({ ref: row.ref, name: byRef.get(row.ref)!.name, project_id: row.project_id }));
  const repeatCount = selectedRef ? recent.filter((row) => row.ref === selectedRef).length : 0;
  return {
    families: styleFamilyMap(nodes),
    candidates,
    recent: recentNamed,
    ...(selectedRef && repeatCount >= 2 && byRef.has(selectedRef)
      ? { repeated_style: { ref: selectedRef, name: byRef.get(selectedRef)!.name, count: repeatCount + 1,
          note: "与最近作品风格相同。只提示复核是否有意延续，未指定风格时应轮换。" } }
      : {}),
    note: "选风格时把 ref 存进扩散 style 格（fields.style.ref）；candidates 按语义距离排（同中类>同大类>手法标签；同级收藏参考优先），手法与量尺目标随候选给出，essence/旋钮用 getDesignUnit 展开。",
  };
}
