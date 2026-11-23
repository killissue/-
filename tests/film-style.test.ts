import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadDesignRegistry } from "../server/src/design-registry";
import { activateDesignPool } from "../server/src/design-pools";
import { unitManifestSchema } from "../shared/design-unit";

const root = resolve(import.meta.dir, "..");
const body = {
  category: "传统工艺",
  look: { palette: "米白底纸加三种纸色", rendering: "平涂色块分层" },
  sound: "纸张拟音",
  signature_moves: ["纸片弹出落位"],
  suits: ["讲解短片"],
  essence: ["一切都是纸"],
  adjustable: [{ key: "palette", label: "纸色" }],
  character: [{ key: "material", label: "纸张材质" }],
};
const manifest = (extra: Record<string, unknown> = {}, bodyExtra: Record<string, unknown> = {}) => ({
  schema: "director-unit/v1", id: "styles/demo", kind: "style", name: "示例风格", version: "1.0.0",
  source: { origin: "自制", license: "自制" }, triggers: ["示例"], body: { ...body, ...bodyExtra }, ...extra,
});
const messages = (value: unknown) => unitManifestSchema.safeParse(value).error?.issues.map(issue => issue.message).join("；") ?? "";

test("film style units need look, sound, signature moves, essence and adjustable knobs, and keep knob keys apart", () => {
  expect(unitManifestSchema.safeParse(manifest()).success).toBe(true);
  expect(messages(manifest({ id: "templates/demo" }))).toContain("styles/");
  expect(messages(manifest({}, { essence: [] }))).not.toBe("");
  expect(messages(manifest({}, { sound: "" }))).not.toBe("");
  expect(messages(manifest({}, { character: [{ key: "palette", label: "纸色" }] }))).toContain("既可放心改又会改变性格");
  expect(messages(manifest({}, { adjustable: [{ key: "Bad Key", label: "x" }] }))).toContain("小写字母");
  expect(messages(manifest({}, { demo: { film: "../escape.mp4" } }))).toContain("相对路径");
});

test("the bundled example style loads, and demo files are checked and hashed", () => {
  const registry = loadDesignRegistry();
  expect(registry.issues).toEqual([]);
  const unit = registry.units.find(item => item.manifest.id === "styles/paper-layers")!;
  expect(unit).toMatchObject({ system_id: "core", origin: "manifest" });
  expect(unit.manifest.kind).toBe("style");

  const lib = resolve(mkdtempSync(resolve(root, "work/film-style-")), "design-systems");
  const put = (path: string, content: unknown) => {
    mkdirSync(dirname(resolve(lib, path)), { recursive: true });
    writeFileSync(resolve(lib, path), typeof content === "string" ? content : JSON.stringify(content));
  };
  put("registry.json", { schema: "director-design-system-index/v1", systems: [] });
  put("core/system.json", { schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "0.1.0", source: {}, units: ["units/styles/demo"] });
  put("core/units/styles/demo/unit.json", manifest({}, { demo: { film: "demo.mp4", stills: ["still-1.png"] } }));
  expect(loadDesignRegistry(lib).issues.join("；")).toContain("demo.film 指向的文件不存在");
  put("core/units/styles/demo/demo.mp4", "film");
  put("core/units/styles/demo/still-1.png", "still");
  const first = loadDesignRegistry(lib);
  expect(first.issues).toEqual([]);
  put("core/units/styles/demo/still-1.png", "changed still");
  const second = loadDesignRegistry(lib);
  expect(second.units[0]!.content_hash).not.toBe(first.units[0]!.content_hash);
});

test("style units do not leak into the review pool", () => {
  const review = activateDesignPool({ at: new Date().toISOString(), prompt_budget_chars: 1600, pool: "review", task: "剪纸风格的讲解短片" }, []);
  expect(review.elements.every(item => !item.id.startsWith("styles/"))).toBe(true);
});
