import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { localDesignCatalogPath, type MotionCatalog } from "../shared/design-resources.mjs";
import { auditResources } from "../shared/resource-audit.mjs";
import { missingPackInfo, type MissingPack } from "../shared/resource-pack";
import { packManagerFor, type PackManager } from "./pack-manager";

function inside(root: string, file: string) {
  const rel = relative(root, file);
  return rel !== "" && rel !== ".." && !isAbsolute(rel) && !rel.startsWith(".." + sep);
}

export type ResourceSyncStatus = {
  missing: string[];
  unknown: string[];
  missing_packs?: Record<string, MissingPack>;
};

export type ResourceSyncOptions = {
  dataDir?: string;
  packs?: PackManager;
};

// Only catalogued paths are probed. Do not read asset bodies or expose local paths.
export async function resourceSyncStatus(library: string, ids: string[], options: ResourceSyncOptions = {}): Promise<ResourceSyncStatus> {
  const catalog: MotionCatalog = JSON.parse(await readFile(resolve(library, localDesignCatalogPath.slice(1)), "utf8"));
  const selected = new Set(ids);
  const entries = catalog.resources.filter(entry => selected.has(entry.id));
  const root = await realpath(resolve(library, "guides"));
  const result = await auditResources(entries, async (path: string) => {
    const decoded = decodeURIComponent(path.slice("/guides/".length));
    const full = resolve(root, decoded);
    if (!inside(root, full)) return "unavailable";
    try {
      const canonical = await realpath(full);
      if (!inside(root, canonical)) return "unavailable";
      const info = await stat(canonical);
      return !info.isFile() ? "unavailable" : info.size ? "ok" : "empty";
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unavailable";
    }
  });
  const known = new Set(entries.map(entry => entry.id));
  const missing = new Set<string>(), unknown = new Set<string>();
  for (const issue of result.issues) {
    for (const id of issue.ids) {
      if (issue.status === "missing" || issue.status === "empty") missing.add(String(id));
      else unknown.add(String(id));
    }
  }
  const missingIds = [...missing];
  const unknownIds = [...selected].filter(id => !missing.has(id) && (!known.has(id) || unknown.has(id)));
  const missing_packs: Record<string, MissingPack> = {};
  if (missingIds.length) {
    const packs = options.packs ?? (options.dataDir ? packManagerFor(library, options.dataDir) : undefined);
    if (packs) {
      const packCatalog = await packs.catalog();
      for (const id of missingIds) {
        const pack = packs.packForResource(id, packCatalog);
        if (!pack) continue;
        const status = await packs.status(pack.pack_id, pack.version);
        if (status.state !== "installed") missing_packs[id] = status.missing_pack ?? missingPackInfo(pack, status.state);
      }
    }
  }
  return {
    missing: missingIds,
    unknown: unknownIds,
    ...(Object.keys(missing_packs).length ? { missing_packs } : {}),
  };
}
