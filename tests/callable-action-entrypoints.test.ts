import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { describeActions, readActionCatalog } from "../runtime/action-catalog";
import { Actions, actionGroups } from "../server/src/actions/index";
import { testDir } from "../scripts/lib/test-work.mjs";
import { inspectSvg } from "../shared/vector-design-unit/sanitize";
import { createDemoStoryStage, applyStoryStageOperations } from "../shared/story-stage";
import { facePreset, neutralFace, faceTrackSchema } from "../shared/skeletal-motion/facial-expression";
import { mapToonToFace, toonPreset } from "../shared/skeletal-motion/toon-exaggerated";
import renderDirectionManifest from "../shared/capabilities/forma-render-direction.json";

const root = resolve(import.meta.dir, "..");
const layoutArgs = {
  width: 1280,
  height: 720,
  aspect: "16:9" as const,
  seed: 42,
  bpm: 120,
  textSlots: [
    { id: "title", role: "headline" as const, minWidth: 280, minHeight: 80, minFontPx: 28, preferAccent: true },
    { id: "note", role: "caption" as const, minWidth: 160, minHeight: 40, minFontPx: 14 },
  ],
  cellFills: { "field-0": "#1B263B" },
  allowAccent: true,
};

test("composeGraphicLayout is a pure callable action that returns sanitized slots and svg", async () => {
  const catalog = describeActions(Actions, true, "composeGraphicLayout")[0]!;
  expect(String(catalog.description)).toContain("sanitizeSvg");
  const request = catalog.request as { required: string[]; properties: Record<string, unknown> };
  expect(request.required).toEqual(expect.arrayContaining(["width", "height", "seed", "textSlots"]));
  expect(request.properties).toHaveProperty("cellFills");
  expect(request.properties).toHaveProperty("bpm");

  const app = await createApplication(root, testDir("compose-graphic-layout"), false);
  try {
    const first = (await app.call("composeGraphicLayout", layoutArgs)).data as {
      slots: Array<{ id: string; order: number; ink?: string }>;
      svg: string;
      seed: number;
    };
    const second = (await app.call("composeGraphicLayout", layoutArgs)).data as typeof first;
    expect(first.seed).toBe(42);
    expect(first.slots.map(slot => slot.order)).toEqual([1, 2]);
    expect(first.svg).toBe(second.svg);
    expect(inspectSvg(first.svg).ok).toBe(true);
    expect(first.svg.replace(/\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/, "")).not.toMatch(/https?:|javascript:|<script/i);
    expect(first.svg.startsWith("<svg")).toBe(true);

    await expect(app.call("composeGraphicLayout", {
      ...layoutArgs,
      cellFills: { "field-0": "navy" },
    })).rejects.toThrow();
    await expect(app.call("composeGraphicLayout", {
      ...layoutArgs,
      cellFills: { "field-0": "#fff\" onload=\"alert(1)" },
    })).rejects.toThrow();
    await expect(app.call("composeGraphicLayout", {
      ...layoutArgs,
      textSlots: Array.from({ length: 7 }, (_, i) => ({
        id: `slot${i}`, role: "caption" as const, minWidth: 40, minHeight: 24, minFontPx: 14,
      })),
    })).rejects.toThrow();
    await expect(app.call("composeGraphicLayout", {
      ...layoutArgs,
      textSlots: [{ id: "<script>alert(1)</script>", role: "headline" as const, minWidth: 80, minHeight: 40, minFontPx: 14 }],
    })).rejects.toThrow();
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});

test("set_face_key accepts toon-exaggerated writes and keeps standard keys unchanged", async () => {
  const happy = facePreset("happy");
  const stage = createDemoStoryStage();
  const withTrack = applyStoryStageOperations(stage, [
    { kind: "update_object", id: "actor", changes: { face: faceTrackSchema.parse({ base: neutralFace(), keys: [] }) } },
  ]);
  const standard = applyStoryStageOperations(withTrack, [
    { kind: "set_face_key", id: "actor", key: { time: 1, values: happy, ease: "linear" } },
  ]);
  expect(standard.objects.find(o => o.id === "actor")!.face!.keys[0]).toEqual({
    time: 1, values: happy, ease: "linear",
  });

  const wild = toonPreset("wild-take-eyepop");
  const toon = applyStoryStageOperations(standard, [
    { kind: "set_face_key", id: "actor", key: { time: 2, branch: "toon-exaggerated", toon_preset: "wild-take-eyepop", toon_strength: 1, ease: "smooth" } },
  ]);
  const key = toon.objects.find(o => o.id === "actor")!.face!.keys.find(item => item.time === 2)!;
  expect(key.branch).toBe("toon-exaggerated");
  expect(key.toon_preset).toBe("wild-take-eyepop");
  expect(key.toon).toMatchObject({ eyePop: 1 });
  expect(key.values.eyeWide).toBe(mapToonToFace(wild).eyeWide);
  expect(key.values.jawOpen).toBe(mapToonToFace(wild).jawOpen);

  const partial = applyStoryStageOperations(toon, [
    { kind: "set_face_key", id: "actor", key: { time: 3, branch: "toon-exaggerated", toon: { gazeX: 0.8, lidHalf: 0.4 }, ease: "hold" } },
  ]);
  const partialKey = partial.objects.find(o => o.id === "actor")!.face!.keys.find(item => item.time === 3)!;
  expect(partialKey.toon?.gazeX).toBeCloseTo(0.8);
  expect(partialKey.values.lookRight).toBeCloseTo(0.8);

  const app = await createApplication(root, testDir("toon-face-key"), false);
  try {
    const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
    const project = await call("createProject", { name: "夸张表情", goal: "调用 toon 分支", script: "" });
    const saved = await call("saveStoryStage", {
      project_id: project.id,
      expected_revision: 0,
      stage: withTrack,
    });
    const patched = await call("patchStoryStage", {
      project_id: project.id,
      expected_revision: saved.revision,
      operations: [{ kind: "set_face_key", id: "actor", key: { time: 1.5, branch: "toon-exaggerated", toon_preset: "annoyed-glare" } }],
    });
    const stored = patched.stage.objects.find((o: { id: string }) => o.id === "actor").face.keys[0];
    expect(stored.branch).toBe("toon-exaggerated");
    expect(stored.toon).toBeTruthy();
    expect(stored.values.browFurrow).toBeGreaterThan(0);
    const catalog = readActionCatalog(Actions, actionGroups, new URLSearchParams("schema=1&name=patchStoryStage&part=full")) as any;
    const schemaText = JSON.stringify(catalog);
    expect(schemaText).toContain("toon-exaggerated");
    expect(schemaText).toContain("toon_preset");
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});

test("set_render_direction surface fields are advertised, clamped and persisted", async () => {
  const folded = readActionCatalog(Actions, actionGroups, new URLSearchParams("schema=1&name=patchStoryStage")) as any;
  expect(folded.actions[0].description).toContain("floor_reflection");
  expect(folded.actions[0].description).toContain("reflection_ripple");
  expect(folded.actions[0].description).toContain("world_grain");
  expect(folded.actions[0].description).toContain("slope_shadows");
  expect(folded.actions[0].description).toContain("0..0.85");
  expect(renderDirectionManifest.interfaces.some(item => item.note.includes("floor_reflection") && item.note.includes("slope_shadows"))).toBe(true);

  const full = JSON.stringify(readActionCatalog(Actions, actionGroups, new URLSearchParams("schema=1&name=patchStoryStage&part=full")));
  for (const field of ["floor_reflection", "reflection_ripple", "world_grain", "slope_shadows"]) {
    expect(full).toContain(field);
  }

  const app = await createApplication(root, testDir("surface-direction-action"), false);
  try {
    const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
    const project = await call("createProject", { name: "表面能力", goal: "暴露反射颗粒", script: "" });
    const saved = await call("saveStoryStage", {
      project_id: project.id,
      expected_revision: 0,
      stage: createDemoStoryStage(),
    });
    const patched = await call("patchStoryStage", {
      project_id: project.id,
      expected_revision: saved.revision,
      operations: [{
        kind: "set_render_direction",
        changes: { floor_reflection: 0.71, reflection_ripple: 0.32, world_grain: 0.45, slope_shadows: true },
      }],
    });
    expect(patched.stage.render_direction).toMatchObject({
      floor_reflection: 0.71, reflection_ripple: 0.32, world_grain: 0.45, slope_shadows: true,
    });
    const read = await call("getStoryStage", { project_id: project.id });
    expect(read.stage.render_direction).toMatchObject({
      floor_reflection: 0.71, reflection_ripple: 0.32, world_grain: 0.45, slope_shadows: true,
    });
    await expect(call("patchStoryStage", {
      project_id: project.id,
      expected_revision: patched.revision,
      operations: [{ kind: "set_render_direction", changes: { floor_reflection: 0.9 } }],
    })).rejects.toThrow();
    await expect(call("patchStoryStage", {
      project_id: project.id,
      expected_revision: patched.revision,
      operations: [{ kind: "set_render_direction", changes: { world_grain: Number.POSITIVE_INFINITY } }],
    })).rejects.toThrow();
    const legacy = await call("getStoryStage", { project_id: project.id, director: true });
    expect(legacy.guide.join(" ")).toContain("floor_reflection");
    const cleared = await call("patchStoryStage", {
      project_id: project.id,
      expected_revision: patched.revision,
      operations: [{ kind: "set_render_direction", changes: { quality: "balanced" } }],
    });
    expect(cleared.stage.render_direction.floor_reflection).toBe(0.71);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
