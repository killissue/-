import { useQuery } from "@tanstack/react-query";
import { localDesignCatalogPath, type MotionCatalog } from "../../shared/design-resources.mjs";
import { apiFetch } from "./control-auth";

export function useDesignResourceCatalog(enabled: boolean) {
  return useQuery({
    queryKey: ["design-resource-catalog"],
    enabled,
    queryFn: async ({ signal }) => {
      const load = async (path: string) => {
        const response = await apiFetch(path, { signal, cache: "no-cache" });
        if (!response.ok) throw new Error("无法读取设计资料目录。");
        const catalog: MotionCatalog = await response.json();
        if (!Array.isArray(catalog.resources)) throw new Error("设计资料目录格式无效。");
        return catalog;
      };
      return load(localDesignCatalogPath);
    },
  });
}

// One request per visible page, shared across renders. Never modify the catalog
// entries sent back to optimistic update/delete checks.
export function useResourceSync(ids: string[]) {
  const status = useQuery({
    queryKey: ["design-resource-catalog", "sync", ids],
    enabled: ids.length > 0,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams();
      for (const id of ids) query.append("id", id);
      const response = await apiFetch("/api/resource-sync?" + query.toString(), { signal, cache: "no-store" });
      if (!response.ok) throw new Error("无法核对本地文件");
      return await response.json() as {
        missing: string[]; unknown: string[];
        missing_packs?: Record<string, { pack_id: string; version: string; bytes: number; state: "available" | "downloading" | "installed" | "broken"; download: { action: "ensurePack"; pack_id: string; version: string } }>;
      };
    },
  });
  const label = (id: string) => status.isError ? "状态未知"
    : status.data?.missing_packs?.[id] ? "资源包未下载"
    : status.data?.missing.includes(id) ? "未同步"
    : status.data?.unknown.includes(id) ? "状态未知" : "";
  return Object.assign(label, { missingPack: (id: string) => status.data?.missing_packs?.[id] });
}
