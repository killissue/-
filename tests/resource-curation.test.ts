import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findOpenMotionResources, getResourceLayer, isArchivedOpenMotionResource, type MotionCatalog } from "../shared/openmotion-resources.mjs";

const root = resolve(import.meta.dir, "..");
const load = (path: string): MotionCatalog => JSON.parse(readFileSync(resolve(root, "library/guides", path), "utf8"));
const upstream = load("openmotion/catalog.json").resources;
const local = load("design-assets/catalog.json").resources;
const entries = [...local, ...upstream];

test("常用搜索不召回归档项，归档视图和旧 ID 仍可读取", () => {
  const archivedIds = ["brand-kit-apple", "motion-c70c9db2-6726-4aa0-81a2-bcef85c19402"];
  const normal = findOpenMotionResources(entries, "");
  expect(normal.every(entry => !isArchivedOpenMotionResource(entry))).toBe(true);
  expect(normal.some(entry => entry.id === "decision-tree")).toBe(true);
  expect(findOpenMotionResources(entries, "", "", true)).toEqual(entries);
  for (const id of archivedIds) {
    const record = upstream.find(entry => entry.id === id)!;
    expect(isArchivedOpenMotionResource(record)).toBe(true);
    expect(findOpenMotionResources(entries, record.title)).not.toContain(record);
    expect(findOpenMotionResources(entries, record.title, "", true)).toContain(record);
    expect(findOpenMotionResources(entries, id.toUpperCase())).toContain(record);
  }
  const localSameId = { ...upstream.find(entry => entry.id === "brand-kit-apple")!, origin: "local-design" as const };
  expect(isArchivedOpenMotionResource(localSameId)).toBe(false);
  expect(isArchivedOpenMotionResource({ ...upstream.find(entry => entry.id === "brand-kit-apple")!, id: "brand-kit-future" })).toBe(false);
});

test("两张练习卡可用常用词检索并能打开随仓库提供的指南", () => {
  for (const [query, id] of [["缓动", "fold-mark-settle-ab"], ["字幕 切点", "subtitle-shot-cut-check"]]) {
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
