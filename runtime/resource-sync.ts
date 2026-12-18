import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { localDesignCatalogPath, type MotionCatalog } from "../shared/design-resources.mjs";
import { auditResources } from "../shared/resource-audit.mjs";

function inside(root: string, file: string) {
  const rel = relative(root, file);
  return rel !== "" && rel !== ".." && !isAbsolute(rel) && !rel.startsWith(".." + sep);
}

// Only catalogued paths are probed. Do not read asset bodies or expose local paths.
export async function resourceSyncStatus(library: string, ids: string[]) {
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
  return {
    missing: [...missing],
    unknown: [...selected].filter(id => !missing.has(id) && (!known.has(id) || unknown.has(id))),
  };
}
