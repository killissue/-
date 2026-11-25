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

export const resourceLayers = /** @type {const} */ ({
  foundation: "通用底材",
  method: "方法与规范",
  example: "案例与工程",
});
/** @typedef {keyof typeof resourceLayers} ResourceLayer */

// 视觉分组只投影已有 kind，不是可编辑的分类字段。
const layerByKind = /** @type {const} */ ({
  character: "foundation", recipe: "method", design: "method",
  local: "example", editable: "example", reference: "example",
});
/** @param {ResourceKind} kind @returns {ResourceLayer} */
export function getResourceLayer(kind) {
  return layerByKind[kind];
}

// 固定到本次确认的归档范围；不修改同步生成的上游目录，也不自动归档将来新增的 ID。
const archivedBrandSlugs = new Set(`
agentic airbnb airtable ant apple application arc artistic atelier-zero bento binance bmw bmw-m
bold brutalism bugatti cafe cal canva cisco claude clay claymorphism clean clickhouse
cloudflare-kumo cohere coinbase colorful composio contemporary corporate cosmic creative cursor
dashboard default discord dithered doodle dramatic duolingo editorial elegant elevenlabs
energetic enterprise expo expressive fantasy ferrari figma flat framer friendly futuristic
github glassmorphism gradient hashicorp hud huggingface ibm intercom kami kraken lamborghini
levels linear-app lingo loom lovable luxury mastercard material meta minimal minimax mintlify
miro mission-control mistral-ai modern mongodb mono neobrutalism neon neumorphism nike notion
nvidia ollama openai opencode-ai pacman paper perplexity perspective pinterest playstation
posthog premium professional publication raycast refined renault replicate resend retro revolut
runwayml sanity sentry shadcn shopify simple skeumorphism slack sleek spacex spacious spotify
starbucks storytelling stripe supabase superhuman tesla tetris theverge together-ai tom-modern
totality-festival trading-terminal uber urdu vercel vibrant vintage vodafone voltagent
warm-editorial warp webex webflow wechat wired wise x-ai xiaohongshu zapier
`.trim().split(/\s+/u));
const archivedReferenceIds = new Set([
  "motion-c70c9db2-6726-4aa0-81a2-bcef85c19402", // Branch｜分支会话
  "motion-1aaf35f0-86c4-4c56-be32-7951f4bfc797", // 把重复工作设成自动任务
  "motion-eb5e7505-5597-469a-81d0-af00335f029f", // Cloud Computer：部署与使用云电脑
  "motion-94ac058e-ba55-4cc7-b8fd-64cb6dabc909", // Grok Bot · 对话内填表与登录
]);

/** @param {MotionResource} entry */
export function isArchivedOpenMotionResource(entry) {
  if (entry.origin === "local-design") return false;
  if (entry.kind === "reference") return archivedReferenceIds.has(entry.id);
  return entry.kind === "design" && entry.id.startsWith("brand-kit-") && archivedBrandSlugs.has(entry.id.slice("brand-kit-".length));
}

/** @param {MotionResource[]} resources @param {string} query @param {ResourceKind | ""} kind @param {boolean} includeArchived */
export function findOpenMotionResources(resources, query, kind = "", includeArchived = false) {
  const normalizedQuery = query.normalize("NFKC").trim().toLowerCase();
  const words = normalizedQuery.split(/\s+/u).filter(Boolean);
  return resources.filter(entry => {
    if (kind && entry.kind !== kind) return false;
    if (normalizedQuery === entry.id.toLowerCase()) return true;
    if (!includeArchived && isArchivedOpenMotionResource(entry)) return false;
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
