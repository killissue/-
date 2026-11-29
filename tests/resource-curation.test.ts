import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findOpenMotionResources, getResourceLayer, type MotionCatalog } from "../shared/openmotion-resources.mjs";

const root = resolve(import.meta.dir, "..");
const load = (path: string): MotionCatalog => JSON.parse(readFileSync(resolve(root, "library/guides", path), "utf8"));
const upstream = load("openmotion/catalog.json").resources;
const local = load("design-assets/catalog.json").resources;
const entries = [...local, ...upstream];

test("OpenMotion 目录已清空，不再返回旧外链资源", () => {
  expect(upstream.map(entry => entry.id)).toEqual([]);
  for (const entry of upstream) {
    expect(entry.archive).toMatch(/^\/guides\/openmotion\/source\/.+\.zip$/u);
    expect(readFileSync(resolve(root, "library", "." + entry.archive)).subarray(0, 2).toString()).toBe("PK");
  }
  for (const id of ["openmotion-bilingual-captions", "openmotion-ring-mask-reveal", "title-reveal", "brand-kit-apple"])
    expect(findOpenMotionResources(entries, id)).toEqual([]);
});

test("颜色分组复用现有资源类型，没有第二套分类", () => {
  expect(getResourceLayer("character")).toBe("foundation");
  expect(getResourceLayer("recipe")).toBe("method");
  expect(getResourceLayer("design")).toBe("method");
  expect(getResourceLayer("reference")).toBe("example");
  expect(getResourceLayer("local")).toBe("example");
  expect(getResourceLayer("editable")).toBe("example");
});
