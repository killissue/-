// DKC-002 只读审计。只看 manifest 原字段，不补默认值，也不启用 DKC-003。
import { getDesignRegistry, type DesignRegistry } from "../server/src/design-registry";

const fields = ["level", "constraint", "semantic", "parameters", "evidence", "preferred_for"] as const;

export function auditDesignMetadata(registry: DesignRegistry) {
  const units = registry.units.filter(unit => unit.origin === "manifest" && unit.manifest.status !== "deprecated");
  const systems = new Map<string, number>();
  const coverage = { level: 0, constraint: 0, semantic: 0, parameters: 0, evidence: 0, preferred_for: 0 };
  const backlog = units.flatMap(({ system_id: system, manifest }) => {
    systems.set(system, (systems.get(system) ?? 0) + 1);
    const missing: (typeof fields)[number][] = [], declared_empty: typeof missing = [];
    for (const field of fields) {
      const value = manifest[field];
      if (value === undefined) missing.push(field);
      else if (Array.isArray(value) && value.length === 0) declared_empty.push(field);
      else coverage[field]++;
    }
    return missing.length || declared_empty.length ? [{ system, id: manifest.id, version: manifest.version, missing, declared_empty }] : [];
  });
  return { total: units.length, systems: Object.fromEntries(systems), coverage, backlog, registry_issues: registry.issues };
}

if (import.meta.main) console.log(JSON.stringify(auditDesignMetadata(getDesignRegistry(true)), null, 2));
