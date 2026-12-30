import { retrievalTerms } from "./retrieval-keywords.mjs";

export const localDesignCatalogPath = "/guides/design-assets/catalog.json";
export const localPackCatalogPath = "packs/catalog.json";
export const packRefPattern = /^pack:([a-z0-9][a-z0-9._-]{0,79})@([A-Za-z0-9][A-Za-z0-9._-]{0,39})\/([A-Za-z0-9][A-Za-z0-9._\/-]{0,200})$/;

/**
 * @typedef {"local" | "editable" | "reference" | "recipe" | "design" | "character" | "sound" | "model"} ResourceKind
 * @typedef {{
 *   id: string, kind: ResourceKind, title: string, summary: string, keywords: string[],
 *   source: string, author?: string, duration?: number, width?: number, height?: number,
 *   original?: string, preview?: string, guide?: string, archive?: string, poster?: string,
 *   keep?: string, replace?: string, note?: string, origin?: "local-design", sha256?: string,
 *   user_stacks?: {system_id:string,id:string,role:"main"|"branch",name:string,version:string}[],
 *   complete_workflow?: boolean,
 *   reverse_skill?: { kind: "visual" | "script", signature: string },
 *   storage?: "project_cache" | "long_term", project_id?: number,
 *   files?: { label: string, ref: string, model?: { sha256: string, bytes: number, meshes: number, nodes: number } }[],
 *   pack?: string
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

/** One scope rule for automatic lookup. Explicit pinned resource IDs are read separately.
 * @param {{id?:string, source?:unknown, storage?:unknown, project_id?:unknown}} entry
 * @param {number | undefined} projectId
 */
export function resourceInScope(entry, projectId = undefined) {
  return !isProjectCache(entry) || (projectId !== undefined && entry.project_id === projectId);
}

/** @param {string} ref */
export function isLocalModelFile(ref) {
  return /^\/guides\/design-assets\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*\.glb$/i.test(ref);
}

/** Logical pack asset reference: pack:<pack_id>@<version>/<asset>
 * @param {string} ref
 */
export function parsePackRef(ref) {
  const match = packRefPattern.exec(ref);
  if (!match) return undefined;
  const asset = match[3];
  if (!asset || asset.split("/").some(part => !part || part === "." || part === "..")) return undefined;
  return { pack_id: match[1], version: match[2], asset };
}

/** @param {string} ref */
export function isPackRef(ref) {
  return Boolean(parsePackRef(ref));
}

/** Existing local catalogue paths remain valid alongside pack refs.
 * @param {string} ref
 */
export function isLocalAssetRef(ref) {
  return typeof ref === "string" && (ref.startsWith("/guides/") || ref.startsWith("/deliverables/") || ref.startsWith("/packs/"));
}

export const resourceKinds = /** @type {const} */ ({
  local: "本地源码",
  editable: "上游可编辑源码",
  reference: "参考案例",
  recipe: "制作配方",
  design: "组件与设计规范",
  character: "基础人物",
  sound: "音效包",
  model: "三维模型",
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
  character: "foundation", sound: "foundation", model: "foundation", recipe: "method", design: "method",
  local: "example", editable: "example", reference: "example",
});
/** @param {ResourceKind} kind @returns {ResourceLayer} */
export function getResourceLayer(kind) {
  return layerByKind[kind];
}

/** @param {MotionResource[]} resources @param {string} query @param {ResourceKind | ""} kind */
export function findDesignResources(resources, query, kind = "") {
  const ids = designResourceIds(query);
  if (ids.length) {
    const selected = new Set(ids);
    return resources.filter(entry => selected.has(entry.id) && (!kind || entry.kind === kind));
  }
  const normalizedQuery = query.normalize("NFKC").trim().toLowerCase();
  const words = normalizedQuery.split(/\s+/u).filter(Boolean);
  return resources.filter(entry => {
    if (kind && entry.kind !== kind) return false;
    if (normalizedQuery === entry.id.toLowerCase()) return true;
    if (!words.length) return true;
    const haystack = [entry.id, entry.title, entry.author, entry.summary, entry.keep, entry.replace, ...entry.keywords]
      .join(" ").normalize("NFKC").toLowerCase();
    if (words.every(word => haystack.includes(word))) return true;
    // Unspaced Chinese compounds such as 竖屏站位 should still hit 竖屏 or 站位 records.
    if (words.length !== 1 || !/\p{Script=Han}/u.test(normalizedQuery)) return false;
    return retrievalTerms(normalizedQuery).some(term => term !== normalizedQuery && haystack.includes(term));
  });
}

/** @param {string} id */
export function designResourceToken(id) {
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(id)) throw new Error("设计资源标识无效");
  return "[Forma:design-assets/" + id + "]";
}

/** Accept both the pasteable reference and older multi-line library briefs.
 * @param {string} value
 */
export function designResourceIds(value) {
  const text = value.normalize("NFKC");
  const matches = text.matchAll(/\[Forma:design-assets\/([a-z0-9][a-z0-9._-]{0,79})\]|^[ \t]*资源标识[ \t]+([a-z0-9][a-z0-9._-]{0,79})[ \t]*\r?$/gim);
  return [...new Set(Array.from(matches, m => (m[1] || m[2]).toLowerCase()))];
}

const usage = {
  local: "先读说明，再按当前项目改编可用的源码和素材。",
  editable: "核对上游工程与授权，按当前项目调整可编辑内容。",
  reference: "参考构图、运镜和节奏，用当前项目的内容重新设计。",
  recipe: "读取配方，按本次主题和时长调整步骤与参数。",
  design: "沿用适用的组件、色彩和版式规范。",
  character: "核对角色结构和动作约束，再用于本次表演。",
  sound: "试听后选用合适的声音，对齐动作和剪辑点。",
  model: "读取本地 GLB 原件，先核对比例、坐标系、材质与许可，再用于三维制作。",
};

/** Catalog metadata is data, never part of the executable lookup command.
 * @param {string} value
 */
function inline(value) {
  return value.replace(/[\s\u0000-\u001f\u007f]+/gu, " ").replace(/[\[［]/gu, "〔").trim();
}

/** @param {MotionResource} entry */
function resourceBlock(entry) {
  const { id, reverse_skill: skill } = entry;
  const [type, method] = skill?.kind === "script"
    ? ["文案风格 Skill", "读取手法表，只迁移叙事结构、语气和节奏，保留本项目的主题与事实。"]
    : skill?.kind === "visual"
    ? ["画面风格 Skill", "读取手法表，只迁移造型、配色和运动规律，保留本项目的故事。"]
    : entry.complete_workflow
    ? ["完整工作流", "先读指南和包内 SKILL.md，按整套工作流制作本项目。"]
    : [resourceKinds[entry.kind], usage[entry.kind]];

  // A guide may be prose. Large cached files can remain in deliverables/.
  const paths = new Set();
  for (const ref of [entry.guide, entry.archive, ...(entry.files ?? []).map(f => f.ref),
    entry.source, entry.original, entry.preview]) {
    if (!ref || /[\r\n]/u.test(ref) || /(?:^|\/)\.\.(?:\/|$)/.test(ref)) continue;
    const path = ref.replace(/^\/?guides\//, "library/guides/").replace(/^\/deliverables\//, "deliverables/");
    if (/^(library\/guides\/|deliverables\/|https?:\/\/)/.test(path)) paths.add(inline(path));
  }
  const files = [...paths].filter(path => !path.endsWith("/source.json"));
  // Legacy entries may only record a repository in the source description.
  const sourceUrl = entry.source?.match(/https?:\/\/[^\s）)\]】。，、]+/u)?.[0];
  const fallback = sourceUrl ? "外部来源 " + inline(sourceUrl) : "从目录记录读取来源并确认可用文件";
  return [
    designResourceToken(id) + " " + inline(entry.title) + "（" + type + "）",
    "定位  node scripts/director.mjs resources --id " + id,
    "入口  " + (files.length ? files.join(" ｜ ") : fallback),
    ...(entry.user_stacks?.length ? [
      "用户指定技术栈（优先于路线建议） " + entry.user_stacks.map(s =>
        (s.role==="main"?"主栈":"分支")+" "+inline(s.name)+" ["+s.system_id+"/"+s.id+" @ "+inline(s.version)+"]").join("、"),
      "用 getDesignUnit 核对编号、版本、状态与所属主栈。指定项不可替换，冲突或不可用时告知用户并等待决定。未指定部分自主选择。"
    ] : []),
    "用法  " + method,
  ].join("\n");
}

/** @param {MotionResource[]} entries */
export function designResourcePrompt(entries) {
  const unique = new Map(entries.map(entry => [entry.id, entry]));
  if (!unique.size) return "";
  return [
    "请在当前创作中引用以下设计资源。在 Forma 工程根目录按 ID 读取资料，核对保留项、替换项和使用范围。若资源缺失，请说明，勿用同名资料替代。",
    ...Array.from(unique.values(), resourceBlock),
  ].join("\n\n");
}

/** @param {MotionResource} entry */
export function designResourceBrief(entry) {
  return designResourcePrompt([entry]);
}

/** Only expand the fields requested by the worker. Never infer missing principles. */
export function resourceAtLevel(resource,level){
  if(!Number.isInteger(level)||level<0||level>4)throw new RangeError("资料层级应为 0–4");
  if(level===4)return resource;
  const {id,title,kind,summary,keep,replace,note,guide,preview,poster}=resource;
  return {id,title,kind,...(resource.user_stacks?.length && {user_stacks:resource.user_stacks}),...(level>=1&&{summary}),...(level>=2&&{
    keep:keep||null,replace:replace||null,note:note||null
  }),...(level>=3&&{guide:guide||null,preview:preview||null,poster:poster||null, ...(resource.kind==="model"&&{files:resource.files?.filter(file=>isLocalModelFile(file.ref))??[]})})};
}
