// DKC-002 迁移检查。只读当前资料；不填默认值，不开启 DKC-003。
import { getDesignRegistry, type DesignRegistry } from "../server/src/design-registry";

export function auditDesignMetadata(registry: DesignRegistry) {
  const units = registry.units.filter(unit => unit.origin === "manifest" &&
    (unit.system_id === "core" || unit.system_id === "recent-design") && unit.manifest.status !== "deprecated");
  const fields = ["level", "constraint", "semantic", "parameters", "evidence", "preferred_for"] as const;
  const populated = (value: unknown) => Array.isArray(value) ? value.length > 0 : value !== undefined;
  return {
    total: units.length,
    systems: Object.fromEntries(["core", "recent-design"].map(id => [id, units.filter(unit => unit.system_id === id).length])),
    coverage: Object.fromEntries(fields.map(key => [key, units.filter(unit => populated(unit.manifest[key])).length])),
    backlog: units.flatMap(unit => {
      const missing = fields.filter(field => !populated(unit.manifest[field]));
      return missing.length ? [{ system: unit.system_id, id: unit.manifest.id, version: unit.manifest.version,
        pool: unit.manifest.kind === "standard" ? (unit.manifest.body as { pool?: { kind: string } })?.pool?.kind ?? null : null, missing }] : [];
    }),
    registry_issues: registry.issues,
  };
}

if (import.meta.main) console.log(JSON.stringify(auditDesignMetadata(getDesignRegistry(true)), null, 2));
