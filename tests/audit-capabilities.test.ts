import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

test("read-only capability audit reports maturity and rejects falsely wired manifests", () => {
  const result = spawnSync(process.execPath, [resolve(root, "scripts/audit-capabilities.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  const report = JSON.parse(result.stdout) as {
    ok: boolean;
    capabilities: { maturity: Record<string, number>; items: Array<{ slug: string; status: string; falsely_wired: boolean }> };
    catalog: { retrieval: number; stage_guidance: number };
  };
  expect(report.ok).toBe(true);
  expect((report.capabilities.maturity.chained ?? 0) + (report.capabilities.maturity["tool-only"] ?? 0) + (report.capabilities.maturity["skill-doc"] ?? 0)).toBeGreaterThan(0);
  expect(report.capabilities.items.find(item => item.slug === "vork")?.status).toBe("registered-manual");
  expect(report.capabilities.items.every(item => item.falsely_wired === false)).toBe(true);
  expect(report.catalog.retrieval).toBeGreaterThan(8);
  expect(report.catalog.stage_guidance).toBeGreaterThan(5);
});
