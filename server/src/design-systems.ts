// 上游底座和可选官方参考共用只读索引；设计说明和许可保存在各自目录。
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

export function findDesignSystem(id: string, libraryDir?: string): DesignSystemEntry | undefined {
  return loadVendoredIndex(libraryDir).find((d) => d.id === id);
}
