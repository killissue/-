import { expect, test } from "bun:test";
import { buildStudioRecipe, initialStudioSettings, studioPreviewSchema } from "../shared/studio3d";

test("旧影棚请求仍有效，默认配方不增加贴图", () => {
  const { surface: _unused, ...oldSettings } = initialStudioSettings;
  const old = studioPreviewSchema.parse({ source: "template", settings: oldSettings, time: 0 });
  if (old.source !== "template") throw new Error("expected template");
  expect(buildStudioRecipe(old.settings)).toEqual(buildStudioRecipe(initialStudioSettings));
  expect(buildStudioRecipe(old.settings).materials.every(material => !("pattern" in material))).toBe(true);
  expect(studioPreviewSchema.safeParse({ source: "template", settings: { ...oldSettings, surface: "unknown" }, time: 0 }).success).toBe(false);
});

test("拉丝只应用于选定金属材质，与节点、相机和动画无关", () => {
  for (const subject of ["module", "vessel"] as const) {
    const settings = { ...initialStudioSettings, subject, move: "orbit" as const };
    const { materials, ...original } = buildStudioRecipe(settings);
    const { materials: brushed, ...rest } = buildStudioRecipe({ ...settings, surface: "brushed" });
    expect(rest).toEqual(original);
    expect(brushed.filter(material => "pattern" in material).map(material => material.id))
      .toEqual(subject === "module" ? ["brass", "sand"] : ["brass"]);
    for (const [index, material] of brushed.entries()) {
      expect(material.id).toBe(materials[index]!.id);
      expect(material.color).toEqual(materials[index]!.color);
      expect(material.metallic).toBe(materials[index]!.metallic);
      if (!("pattern" in material)) expect(material).toEqual(materials[index]!);
      else {
        expect(material.roughness).toBe(1);
        expect(material.pattern.type).toBe("graph");
        expect(material.pattern.resolution).toBe(256);
      }
    }
    expect(buildStudioRecipe(settings).materials).toEqual(materials);
    expect(JSON.parse(JSON.stringify(buildStudioRecipe({ ...settings, surface: "brushed" }))).materials).toEqual(brushed);
  }
});
