// 上游只读索引由本地 registry.json 管理；品牌原始契约及许可保存在各自目录。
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
