import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findOpenMotionResources, getResourceLayer, type MotionCatalog } from "../shared/openmotion-resources.mjs";

const root = resolve(import.meta.dir, "..");
const load = (path: string): MotionCatalog => JSON.parse(readFileSync(resolve(root, "library/guides", path), "utf8"));
const upstream = load("openmotion/catalog.json").resources;
const local = load("design-assets/catalog.json").resources;
const entries = [...local, ...upstream];

test("已删除的资源不在实际目录，也不能通过旧 ID 读取", () => {
  const excluded: string[] = JSON.parse(readFileSync(resolve(root, "scripts/openmotion-excluded-ids.json"), "utf8"));
  const ids = new Set(excluded);
  expect(ids.size).toBe(156);
  expect(upstream.some(entry => ids.has(entry.id))).toBe(false);
  for (const id of excluded) expect(findOpenMotionResources(entries, id)).toEqual([]);
  expect(upstream.some(entry => entry.id === "decision-tree")).toBe(true);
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
