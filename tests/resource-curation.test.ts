import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { findDesignResources, getResourceLayer, type MotionCatalog } from "../shared/design-resources.mjs";

const root = resolve(import.meta.dir, "..");
const load = (path: string): MotionCatalog => JSON.parse(readFileSync(resolve(root, "library/guides", path), "utf8"));
const local = load("design-assets/catalog.json").resources;

test("下线的外部目录不再随库分发或参加搜索", () => {
  expect(existsSync(resolve(root, "library/guides/openmotion/catalog.json"))).toBe(false);
  for (const id of ["openmotion-bilingual-captions", "openmotion-ring-mask-reveal", "title-reveal", "brand-kit-apple"])
    expect(findDesignResources(local, id)).toEqual([]);
});

test("颜色分组复用现有资源类型，没有第二套分类", () => {
  expect(getResourceLayer("character")).toBe("foundation");
  expect(getResourceLayer("recipe")).toBe("method");
  expect(getResourceLayer("design")).toBe("method");
  expect(getResourceLayer("reference")).toBe("example");
  expect(getResourceLayer("local")).toBe("example");
  expect(getResourceLayer("editable")).toBe("example");
});
