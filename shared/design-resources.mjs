export const localDesignCatalogPath = "/guides/design-assets/catalog.json";

/**
 * @typedef {"local" | "editable" | "reference" | "recipe" | "design" | "character" | "sound"} ResourceKind
 * @typedef {{
 *   id: string, kind: ResourceKind, title: string, summary: string, keywords: string[],
 *   source: string, author?: string, duration?: number, width?: number, height?: number,
 *   original?: string, preview?: string, guide?: string, archive?: string, poster?: string,
 *   keep?: string, replace?: string, note?: string, origin?: "local-design", sha256?: string,
 *   reverse_skill?: { kind: "visual" | "script", signature: string },
 *   storage?: "project_cache" | "long_term", project_id?: number,
 *   files?: { label: string, ref: string }[]
 * }} MotionResource
 * @typedef {{ resources: MotionResource[] }} MotionCatalog
 */

/** 老资料只根据明确的工程来源归类，手动选择的保存分类优先。
 * @param {{id?:string, source?:unknown, storage?:unknown, project_id?:unknown}} entry
 */
export function isProjectCache(entry) {
  if (entry.storage) return entry.storage === "project_cache";
  if (typeof entry.project_id === "number") return true;
  const source = String(entry.source ?? "").trim();
  return !/^(用户提供|GitHub|https?:)/i.test(source)
    && /工作台项目|(?:导演台|Forma\s*)(?:样片|原创|制作)|原创试制|执行单\s*#?\d|(?:项目|工程|制作任务)\s*#\d|(?:项目|工程)(?:中)?(?:保存|导出|提取|沉淀)|《[^》]+》.*(?:制作|修订|首镜)/.test(source);
}

export const resourceKinds = /** @type {const} */ ({
  local: "本地源码",
  editable: "上游可编辑源码",
  reference: "参考案例",
  recipe: "制作配方",
  design: "组件与设计规范",
  character: "基础人物",
  sound: "音效包",
});

/** @param {string} ref */
export function isLocalSoundFile(ref) {
  return /^\/guides\/design-assets\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*\.(wav|mp3|m4a|ogg|opus|flac)$/i.test(ref);
}

export const resourceLayers = /** @type {const} */ ({
  foundation: "通用底材",
  method: "方法与规范",
  example: "案例与工程",
});
/** @typedef {keyof typeof resourceLayers} ResourceLayer */

// 视觉分组只投影已有 kind，不是可编辑的分类字段。
const layerByKind = /** @type {const} */ ({
  character: "foundation", sound: "foundation", recipe: "method", design: "method",
  local: "example", editable: "example", reference: "example",
});
/** @param {ResourceKind} kind @returns {ResourceLayer} */
export function getResourceLayer(kind) {
  return layerByKind[kind];
}

/** @param {MotionResource[]} resources @param {string} query @param {ResourceKind | ""} kind */
export function findDesignResources(resources, query, kind = "") {
  const normalizedQuery = query.normalize("NFKC").trim().toLowerCase();
  const words = normalizedQuery.split(/\s+/u).filter(Boolean);
  return resources.filter(entry => {
    if (kind && entry.kind !== kind) return false;
    if (normalizedQuery === entry.id.toLowerCase()) return true;
    if (!words.length) return true;
    const haystack = [entry.id, entry.title, entry.author, entry.summary, entry.keep, entry.replace, ...entry.keywords]
      .join(" ").normalize("NFKC").toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

/** @param {MotionResource} entry */
export function designResourceBrief(entry) {
  const defaultKeep = entry.kind === "sound" ? "按独立声音选用素材，保留来源与对齐点。" : entry.kind === "reference" ? "选取可迁移的镜头结构、时间关系和动效节奏。" : "按所选资源核对节奏、布局和可编辑项。";
  return [
    "## 创作来源",
    "Forma 设计资料 · " + entry.title + "（" + resourceKinds[entry.kind] + "）",
    "资源标识 " + entry.id,
    "来源 " + entry.source,
    ...(entry.guide ? ["制作资料 " + entry.guide] : []),
    ...(entry.archive ? ["Forma 内本地源码 " + entry.archive] : []),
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
