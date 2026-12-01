// 设计系统库 — 上游只读索引（官方与底座 6 套）
// 2026-11-23 起索引内容放在 library/design-systems/registry.json，由 ./design-registry 读取；
// 条目与顺序和原先写死的列表一致（tests/design-registry.test.ts 对照 tests/fixtures/design-systems-legacy.json）。
// 主体 152 套来源：nexu-io/open-design（Apache-2.0），版本锚定同仓库提交 59e4f2a；
// 官方组置顶：Google 官方 Material Design 3（material-3）、IBM Carbon 官方版（carbon）、
// GitHub Primer 官方版（primer）、Ant Design 官方 token（antd-official），各自独立来源口径；
// 底座组紧随：Radix Colors（radix-colors）、Open Props（open-props），为 Token 底座而非完整系统。
// 契约文件已搬入工作区 ~/workspace/creative-harness/design-systems/<id>/
// （DESIGN.md + token 文件）；本索引为外部库快照，用户不可在导演台内编辑。
// 主色取自各包 DESIGN.md 第 2 节 Primary，主字体取自第 3 节 Families 的 primary；
// 原包未给出时留空字符串，界面留空显示。
// tokensFile：多数为 design-tokens.json；cloudflare-kumo 与 tom-modern 原包只有
// tokens.css，按实存文件引用，不指向不存在的文件。
// badge：标记字段 —— "official" = 官方原版（界面显示「官方」），
// "base" = Token 底座（界面显示「底座」），"" = 无标记；official 布尔与 badge==="official" 同步保留。


import { loadVendoredIndex } from "./design-registry";

export interface DesignSystemEntry {
  id: string;
  name: string;
  category: string;
  color: string;
  font: string;
  tokensFile: string;
  source: string;
  official: boolean;
  badge: "official" | "base" | "";
}

export const DESIGN_SYSTEMS: DesignSystemEntry[] = loadVendoredIndex();

export function findDesignSystem(id: string): DesignSystemEntry | undefined {
  return DESIGN_SYSTEMS.find((d) => d.id === id);
}
