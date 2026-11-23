export const openMotionCatalogPath = "/guides/openmotion/catalog.json";
export const localDesignCatalogPath = "/guides/design-assets/catalog.json";

/**
 * @typedef {"local" | "editable" | "reference" | "recipe" | "design" | "character"} ResourceKind
 * @typedef {{
 *   id: string, kind: ResourceKind, title: string, summary: string, keywords: string[],
 *   source: string, author?: string, duration?: number, width?: number, height?: number,
 *   original?: string, preview?: string, guide?: string, archive?: string, poster?: string,
 *   keep?: string, replace?: string, note?: string, origin?: "local-design", sha256?: string,
 *   files?: { label: string, ref: string }[]
 * }} MotionResource
 * @typedef {{ commit: string, resources: MotionResource[] }} MotionCatalog
 */

export const resourceKinds = /** @type {const} */ ({
  local: "本地源码",
  editable: "上游可编辑源码",
  reference: "参考案例",
  recipe: "制作配方",
  design: "组件与设计规范",
  character: "基础人物",
});

/** @param {MotionResource[]} resources @param {string} query @param {ResourceKind | ""} kind */
export function findOpenMotionResources(resources, query, kind = "") {
  const words = query.normalize("NFKC").trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return resources.filter(entry => {
    if (kind && entry.kind !== kind) return false;
    if (!words.length) return true;
    const haystack = [entry.id, entry.title, entry.author, entry.summary, entry.keep, entry.replace, ...entry.keywords]
      .join(" ").normalize("NFKC").toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

/** @param {MotionResource} entry @param {string} commit */
export function openMotionBrief(entry, commit) {
  const local = entry.origin === "local-design";
  const defaultKeep = entry.kind === "reference" ? "选取可迁移的镜头结构、时间关系和动效节奏。" : "按所选资源核对节奏、布局和可编辑项。";
  return [
    "## 创作来源",
    (local ? "导演台设计资料 · " : "OpenMotion · ") + entry.title + "（" + resourceKinds[entry.kind] + "）",
    "资源标识 " + entry.id + (local ? "" : " · 固定提交 " + commit),
    "来源 " + entry.source,
    ...(entry.guide ? ["制作资料 " + entry.guide] : []),
    ...(entry.archive ? ["导演台内本地源码 " + entry.archive] : []),
    ...(entry.files ?? []).map(file => file.label + " " + file.ref),
    ...(entry.original ? ["原作 " + entry.original] : []),
    "",
    "## 参考要点",
    entry.summary,
    "保留 " + (entry.keep || defaultKeep),
    "替换 " + (entry.replace || "使用本项目的文案、品牌和已授权素材。"),
    ...(entry.note ? ["状态 " + entry.note] : []),
    "",
    "## 待补充",
    "填写本项目的受众、成片时长、画幅和交付要求。",
  ].join("\n");
}
