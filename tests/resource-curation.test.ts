import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findOpenMotionResources, getResourceLayer, type MotionCatalog } from "../shared/openmotion-resources.mjs";

const root = resolve(import.meta.dir, "..");
const load = (path: string): MotionCatalog => JSON.parse(readFileSync(resolve(root, "library/guides", path), "utf8"));
const upstream = load("openmotion/catalog.json").resources;
const local = load("design-assets/catalog.json").resources;
const entries = [...local, ...upstream];

test("OpenMotion 目录只收录随库提供的三个本地包，不再返回旧外链资源", () => {
  expect(upstream.map(entry => entry.id)).toEqual(["decision-tree", "nyt-graph", "product-story-package"]);
  for (const entry of upstream) {
    expect(entry.archive).toMatch(/^\/guides\/openmotion\/source\/.+\.zip$/u);
    expect(readFileSync(resolve(root, "library", "." + entry.archive)).subarray(0, 2).toString()).toBe("PK");
  }
  for (const id of ["openmotion-bilingual-captions", "openmotion-ring-mask-reveal", "title-reveal", "brand-kit-apple"])
    expect(findOpenMotionResources(entries, id)).toEqual([]);
});

test("两张练习卡可用常用词检索并能打开随仓库提供的指南", () => {
  for (const [query, id] of [
    ["缓动", "fold-mark-settle-ab"],
    ["字幕 切点", "subtitle-shot-cut-check"],
  ] as const) {
    const card = findOpenMotionResources(entries, query).find(entry => entry.id === id)!;
    expect(card.origin).toBe("local-design");
    expect(card.guide).toBe(`/guides/design-assets/${id}/guide.md`);
    expect(readFileSync(resolve(root, "library", "." + card.guide), "utf8")).toContain("## 验收");
  }
});

test("颜色分组复用现有资源类型，没有第二套分类", () => {
  expect(getResourceLayer("character")).toBe("foundation");
  expect(getResourceLayer("recipe")).toBe("method");
  expect(getResourceLayer("design")).toBe("method");
  expect(getResourceLayer("reference")).toBe("example");
  expect(getResourceLayer("local")).toBe("example");
  expect(getResourceLayer("editable")).toBe("example");
});
