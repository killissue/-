// 语义风格树（2026-12-24 用户定版）：浅树三层，渐进披露。
// 大类＝媒介质感（≤10，定渲染路线）；中类＝可选风格（style 单元本身）；小类＝可跨风格借用的手法标签。
// 台子沿树检测命中与算语义距离，语义判断交给 AI；不建向量库。
// 验证分级与单元 status 分开：grade 是风格供给可信度（candidate 试过一次 / verified 成片验证+量尺 /
// standard 多次复用稳定），status 仍走 candidate→verified 的批次证据门，不因 grade 自动升。
export const STYLE_FAMILIES = [
  "纸艺",
  "国风",
  "复古电子",
  "剪影",
  "粒子光效",
  "实拍质感",
  "插画图形",
  "三维场景",
] as const;
export type StyleFamily = (typeof STYLE_FAMILIES)[number];

export const STYLE_GRADES = ["candidate", "verified", "standard"] as const;
export type StyleGrade = (typeof STYLE_GRADES)[number];
export const styleGradeLabels: Record<StyleGrade, string> = {
  candidate: "试用（用过一次）",
  verified: "已验证（成片+量尺）",
  standard: "标准（多次复用稳定）",
};

// 大类同义入口词：AI 填「东方意境」这类上位词时，沿树推到大类再给中类候选。
// 只登记真实上位词，不发明近义词表；新增风格挂树时按需补。
export const STYLE_FAMILY_ALIASES: Record<StyleFamily, string[]> = {
  纸艺: ["纸艺", "纸面", "纸片", "剪纸", "拼贴", "手工纸"],
  国风: ["国风", "东方意境", "东方", "中国风", "水墨意境", "传统"],
  复古电子: ["复古电子", "复古游戏", "街机", "8bit", "16bit", "红白机"],
  剪影: ["剪影", "影戏", "逆光剪影"],
  粒子光效: ["粒子光效", "粒子", "光效", "发光粒子"],
  实拍质感: ["实拍质感", "摄影棚", "实拍", "产品摄影", "玻璃质感"],
  插画图形: ["插画图形", "插画", "平面图形", "矢量插画"],
  三维场景: ["三维场景", "3d场景", "立体场景"],
};

export type StyleSemantic = {
  family: StyleFamily;
  techniques: string[];
  grade: StyleGrade;
  measure_targets: string[];
  evidence_projects: number[];
  // 仅登记完整风格参考资源的稳定 ID；通用手法不在此挂位。
  resource_ids?: string[];
};

export type StyleNode = {
  ref: string; // styles/<slug>
  system_id: string;
  name: string;
  status: string;
  version?: string;
  triggers: string[];
  tags: string[];
  semantic: StyleSemantic;
  favorite?: boolean;
  favorite_resource_id?: string;
};

const norm = (s: string) => s.normalize("NFKC").toLowerCase().trim();

// 语义距离档：4 同中类（名/触发词命中）> 3 同大类（大类名/上位词命中）> 2 手法标签命中 > 1 字面沾边 > 0 无关。
export function styleSemanticScore(query: string, node: StyleNode): { score: number; via: string } {
  const q = norm(query);
  if (!q) return { score: 0, via: "" };
  const hit = (words: string[]) => words.find((w) => w && (q.includes(norm(w)) || norm(w).includes(q)));
  const mid = hit([node.name, ...node.triggers]);
  if (mid) return { score: 4, via: `同中类：${mid}` };
  const fam = hit([node.semantic.family, ...STYLE_FAMILY_ALIASES[node.semantic.family]]);
  if (fam) return { score: 3, via: `同大类 ${node.semantic.family}：${fam}` };
  const tech = hit(node.semantic.techniques);
  if (tech) return { score: 2, via: `手法标签：${tech}` };
  const literal = hit(node.tags);
  if (literal) return { score: 1, via: `字面标签：${literal}` };
  return { score: 0, via: "" };
}

export function rankStylesBySemantic(query: string, nodes: StyleNode[]) {
  return nodes
    .map((node) => ({ node, ...styleSemanticScore(query, node) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || Number(!!b.node.favorite) - Number(!!a.node.favorite) || a.node.ref.localeCompare(b.node.ref));
}

// 大类地图（渐进披露第一屏）：只给大类与中类名，手法/旋钮按需展开。
export function styleFamilyMap(nodes: StyleNode[]) {
  // 空大类也留在地图上并标注，消失会让选的人以为这条路线不存在（上货方向提示）。
  return STYLE_FAMILIES.map((family) => {
    const styles = nodes
      .filter((node) => node.semantic.family === family)
      .map((node) => ({ ref: node.ref, name: node.name, grade: node.semantic.grade }));
    return { family, styles, ...(styles.length ? {} : { note: "暂无登记风格" }) };
  });
}
