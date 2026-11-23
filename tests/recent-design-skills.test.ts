import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadDesignRegistry } from "../server/src/design-registry";

const root = resolve(import.meta.dir, "..");

test("the recent.design skills are imported as candidate skill units with licence, source and entry file", () => {
  const registry = loadDesignRegistry();
  expect(registry.issues).toEqual([]);
  const system = registry.systems.find(item => item.id === "recent-design")!;
  expect(system).toMatchObject({ origin: "user", extends: ["core"] });
  const units = registry.units.filter(unit => unit.system_id === "recent-design");
  expect(units).toHaveLength(21);
  expect(system.unit_ids).toHaveLength(21);
  for (const unit of units) {
    const m = unit.manifest;
    expect(m.kind).toBe("skill");
    expect(m.status).toBe("candidate");
    expect(m.source.license).not.toBe("");
    expect(m.source.url).toStartWith("https://github.com/");
    expect(m.triggers.length).toBeGreaterThan(0);
    expect(m.runtime?.type).toBe("markdown");
    expect(existsSync(resolve(root, m.runtime!.entry!))).toBe(true);
  }
  expect(units.map(unit => unit.manifest.id)).not.toContain("skills/web-design-guidelines");
  expect(units.find(unit => unit.manifest.id === "skills/impeccable")?.manifest.version).toBe("4.10.0+snapshot.20261123");
});
