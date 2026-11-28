import { useQuery } from "@tanstack/react-query";
import { localDesignCatalogPath, openMotionCatalogPath, type MotionCatalog } from "../../shared/openmotion-resources.mjs";

export function useDesignResourceCatalog(enabled: boolean) {
  return useQuery({
    queryKey: ["design-resource-catalog"],
    enabled,
    queryFn: async ({ signal }) => {
      const load = async (path: string) => {
        const response = await fetch(path, { signal, cache: "no-cache" });
        if (!response.ok) throw new Error("无法读取设计资料目录。");
        const catalog: MotionCatalog = await response.json();
        if (!Array.isArray(catalog.resources)) throw new Error("设计资料目录格式无效。");
        return catalog;
      };
      const [local, upstream] = await Promise.all([load(localDesignCatalogPath), load(openMotionCatalogPath)]);
      return { commit: upstream.commit, resources: [...local.resources, ...upstream.resources] };
    },
  });
}
