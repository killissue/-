import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { activateDesignPool } from "../server/src/design-pools";
import { loadDesignRegistry } from "../server/src/design-registry";
import { poolStandards } from "../server/src/design-standards";
import { unitManifestSchema } from "../shared/design-unit";

type Legacy = Record<"imagination" | "review", { id: string; title: string; signals: string[]; question: string }[]>;
const root = resolve(import.meta.dir, "..");
const legacy = JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/design-pools-legacy.json"), "utf8")) as Legacy;

test("the dual pools read from standard units equal the former hard-coded registry in content and order", () => {
  const registry = loadDesignRegistry();
  expect(registry.issues).toEqual([]);
  const pools = poolStandards(registry);
  expect(pools.issues).toEqual([]);
  for (const pool of ["imagination", "review"] as const) {
    // 迁移来的 6 + 6 条内容与顺序不变；审查池之后追加了 AI 痕迹审查组（order 7 起）
    expect(pools[pool].slice(0, legacy[pool].length).map(item => item.element)).toEqual(legacy[pool]);
    for (const item of pools[pool]) {
      expect(item.unit_id).toBe(`standards/${pool}.${item.element.id}`);
      expect(item.content_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  }
  expect(pools.imagination.every(item => item.body.class === "exploration")).toBe(true);
  const classes = Object.fromEntries(pools.review.slice(0, legacy.review.length).map(item => [item.element.id, [item.body.class, item.body.baseline_type ?? ""]]));
  expect(classes).toEqual({
    constraints: ["baseline", "engineering"], legibility: ["baseline", "design-default"], continuity: ["baseline", "design-default"],
    "motion-quality": ["goal", ""], audio: ["goal", ""], deliverable: ["baseline", "engineering"],
  });
  for (const item of [...pools.imagination, ...pools.review]) expect(item.body.applies_when.length).toBeGreaterThan(0);
  const added = Object.fromEntries(pools.review.slice(legacy.review.length).map(item => [item.element.id, item.body.class]));
  expect(added).toEqual({
    "tell-fade-all": "reflex", "tell-slow-push": "reflex", "tell-text-pop": "reflex", "tell-end-card": "reflex", "tell-glow-fill": "reflex",
    "tell-one-word": "reflex", "no-invented-facts": "baseline", "finish-detail": "finish",
  });
});

test("activations keep registry_version 2, explain why each element applies and skip deprecated standards", () => {
  const input = { at: new Date().toISOString(), prompt_budget_chars: 700 };
  const review = activateDesignPool({ ...input, pool: "review", task: "核对字幕可读 与导出 mp4" }, ["保留同机位回切"]);
  expect(review.registry_version).toBe(2);
  expect(review.elements.map(item => item.id)).toEqual(["legibility", "deliverable", "constraints", "continuity"]);
  expect(review.elements[0]!.matches).toEqual(["字幕", "可读"]);
  expect(review.elements[2]!.matches).toEqual(["导出", "保留"]);
  expect(review.elements[3]!.matches).toEqual(["同机位", "回切"]);

  const registry = loadDesignRegistry();
  const target = registry.units.find(unit => unit.manifest.id === "standards/review.legibility")!;
  const edited = { ...registry, units: registry.units.map(unit => unit === target ? { ...unit, manifest: { ...unit.manifest, status: "deprecated" as const } } : unit) };
  const without = activateDesignPool({ ...input, pool: "review", task: "核对字幕可读 与导出 mp4" }, [], poolStandards(edited));
  expect(without.elements.map(item => item.id)).toEqual(["deliverable", "constraints"]);
});

test("standard manifests validate class, baseline type, override policy and triggers", () => {
  const base = {
    schema: "director-unit/v1", id: "standards/review.demo", kind: "standard", name: "示例", version: "1.0.0", source: {}, triggers: ["示例"],
    body: { class: "baseline", baseline_type: "engineering", question: "构建能否运行？", applies_when: ["需要交付"], evidence: ["build"],
      failure: "构建失败", severity: "high", override_policy: "none", pool: { kind: "review", element_id: "demo", order: 1 } },
  };
  expect(unitManifestSchema.safeParse(base).success).toBe(true);
  const broken = (body: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    unitManifestSchema.safeParse({ ...base, ...extra, body: { ...base.body, ...body } }).error?.issues.map(issue => issue.message).join("；") ?? "";
  expect(broken({ baseline_type: undefined })).toContain("engineering 或 design-default");
  expect(broken({ class: "goal" })).toContain("只有底线标准");
  expect(broken({ override_policy: "explainable" })).toContain("工程硬约束不允许例外");
  expect(broken({}, { triggers: [] })).toContain("需要触发词");
  expect(broken({ class: "reflex", baseline_type: undefined, override_policy: "none" })).toContain("惯性标准有理由就可以推翻");
  expect(broken({ class: "finish", baseline_type: undefined, override_policy: "explainable", severity: "medium" })).toContain("收尾检查只提示不拦截");
  expect(unitManifestSchema.safeParse({ ...base, body: { ...base.body, class: "reflex", baseline_type: undefined, override_policy: "explainable", severity: "medium" } }).success).toBe(true);
  expect(unitManifestSchema.safeParse({ ...base, body: undefined }).success).toBe(false);
});

test("standards are listed and described through the design unit actions", async () => {
  const app = await createApplication(root, testDir("standards"), false);
  try {
    const list = (await app.call("listDesignUnits", { kind: "standard", limit: 50 })).data as { total: number; units: { id: string; kind: string }[] };
    expect(list.total).toBe(20);
    expect(list.units.every(unit => unit.kind === "standard")).toBe(true);
    const unit = (await app.call("getDesignUnit", { id: "standards/review.constraints" })).data as { unit: { body: Record<string, unknown>; triggers: string[] } };
    expect(unit.unit.body).toMatchObject({ class: "baseline", baseline_type: "engineering", override_policy: "none", pool: { kind: "review", element_id: "constraints" } });
    expect(unit.unit.triggers).toContain("约束");
  } finally { app.reader.raw.close(); app.raw.close(); }
});
