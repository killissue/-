import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadDesignRegistry } from "../server/src/design-registry";

const root = resolve(import.meta.dir, "..");

test("the two removed upstream batches are absent, while local and adapted units still resolve", () => {
  const legacy = JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/design-systems-legacy.json"), "utf8")) as { id: string; badge: string }[];
  const removed = legacy.filter(item => !item.badge).map(item => item.id);
  expect(removed).toHaveLength(152);
  const registry = loadDesignRegistry();
  expect(registry.issues).toEqual([]);
  for (const id of [...removed, "recent-design"]) {
    expect(existsSync(resolve(root, "library/design-systems", id))).toBe(false);
    expect(registry.systems.some(system => system.id === id)).toBe(false);
  }
  expect(registry.units.some(unit => unit.system_id === "core" && unit.manifest.id === "styles/paper-layers")).toBe(true);
  const vfx = registry.units.find(unit => unit.system_id === "video-vfx" && unit.manifest.id === "skills/video-vfx-builder");
  expect(vfx?.manifest.status).toBe("candidate");
  expect(existsSync(resolve(root, vfx!.manifest.runtime!.entry!))).toBe(true);
});
