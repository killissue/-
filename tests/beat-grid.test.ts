import { expect, test } from "bun:test";
import {
  DEFAULT_BEATS_PER_BAR,
  DEFAULT_MOTION_BPM,
  MAX_BPM,
  MAX_MOTION_BPM,
  MIN_BPM,
  MIN_MOTION_BPM,
  alignDurationToBars,
  assertMotionBpm,
  audioVisualErrorFrames,
  barDurationSec,
  beatDurationSec,
  beatGridTicks,
  beatToFrame,
  isMotionBpm,
  snapKeyEventToBeat,
} from "../shared/beat-grid.ts";
import { beatClock } from "../shared/motion-optics.ts";
import {
  applyStoryStageOperations,
  createEmptyStoryStage,
  storyStageSchema,
} from "../shared/story-stage.ts";
import {
  buildProductArtifacts,
  parseProductSpec,
  parseProductVideoPlan,
} from "../shared/product-spec/index.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sample = JSON.parse(readFileSync(resolve(import.meta.dir, "../docs/examples/cup-product-spec.json"), "utf8"));

test("120 BPM yields exact half-second beats, 2s bars, and integer frames at 24/30/60 fps", () => {
  expect(DEFAULT_MOTION_BPM).toBe(120);
  expect(MIN_BPM).toBe(40);
  expect(MAX_BPM).toBe(240);
  expect(MIN_MOTION_BPM).toBe(40);
  expect(MAX_MOTION_BPM).toBe(240);
  expect(DEFAULT_BEATS_PER_BAR).toBe(4);
  expect(beatDurationSec()).toBe(0.5);
  expect(barDurationSec()).toBe(2);
  expect(beatToFrame(1, 24)).toBe(12);
  expect(beatToFrame(1, 30)).toBe(15);
  expect(beatToFrame(1, 60)).toBe(30);
  expect(beatToFrame(4, 24)).toBe(48);
  expect(beatClock(24, 120).frameAt(1)).toBe(12);
  for (const fps of [24, 30, 60]) {
    for (const beat of [0, 1, 2, 4, 8]) {
      const frame = beatToFrame(beat, fps);
      expect(Number.isInteger(frame)).toBe(true);
      expect(audioVisualErrorFrames(beat * 0.5, fps)).toBeLessThan(1);
      expect(Math.abs(frame / fps - beat * 0.5) * fps).toBeLessThan(1);
    }
  }
});

test("motion BPM rejects non-finite, non-positive and out-of-range values", () => {
  for (const bad of [0, -1, -120, 39.9, 240.1, 10, 400, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    expect(isMotionBpm(bad)).toBe(false);
    expect(() => assertMotionBpm(bad)).toThrow();
    expect(() => beatDurationSec(bad)).toThrow();
    expect(() => beatToFrame(1, 24, bad)).toThrow();
  }
  expect(assertMotionBpm(40)).toBe(40);
  expect(assertMotionBpm(240)).toBe(240);
  expect(() => beatToFrame(1, 0)).toThrow();
  expect(() => beatToFrame(1, Number.NaN)).toThrow();
});

test("legacy story stages without bpm still parse and stay unchanged until enabled", () => {
  const legacy = createEmptyStoryStage();
  expect(legacy).not.toHaveProperty("bpm");
  const parsed = storyStageSchema.parse(legacy);
  expect(parsed).toEqual(legacy);
  expect(parsed.bpm).toBeUndefined();
  expect(storyStageSchema.parse(JSON.parse(JSON.stringify(legacy)))).toEqual(legacy);

  const enabled = applyStoryStageOperations(parsed, [{ kind: "update_scene", changes: { bpm: 120 } }]);
  expect(enabled.bpm).toBe(120);
  expect(enabled.duration).toBe(legacy.duration);
  expect(enabled.camera).toEqual(legacy.camera);
  const cleared = applyStoryStageOperations(enabled, [{ kind: "update_scene", changes: { bpm: null } }]);
  expect(cleared).not.toHaveProperty("bpm");
  expect(() => storyStageSchema.parse({ ...legacy, bpm: 0 })).toThrow();
  expect(() => storyStageSchema.parse({ ...legacy, bpm: 39 })).toThrow();
  expect(() => storyStageSchema.parse({ ...legacy, bpm: 241 })).toThrow();
  expect(() => storyStageSchema.parse({ ...legacy, bpm: Number.NaN })).toThrow();
});

test("product-spec video-plan defaults to 120 BPM and round-trips; legacy plans omit bpm", () => {
  const artifacts = buildProductArtifacts(parseProductSpec(sample));
  expect(artifacts.videoPlan.bpm).toBe(120);
  expect(artifacts.videoPlan.shots.map(shot => shot.duration_s)).toEqual([4, 6, 6, 4]);
  for (const shot of artifacts.videoPlan.shots) {
    expect(shot.duration_s % barDurationSec(120)).toBe(0);
  }
  const encoded = JSON.parse(JSON.stringify(artifacts.videoPlan));
  expect(parseProductVideoPlan(encoded)).toEqual(artifacts.videoPlan);

  const legacy = { ...encoded };
  delete legacy.bpm;
  const parsedLegacy = parseProductVideoPlan(legacy);
  expect(parsedLegacy.bpm).toBeUndefined();
  expect(parsedLegacy.shots.map(shot => shot.duration_s)).toEqual([4, 6, 6, 4]);

  expect(() => parseProductVideoPlan({ ...encoded, bpm: 0 })).toThrow();
  expect(() => parseProductVideoPlan({ ...encoded, bpm: 30 })).toThrow();
  expect(() => parseProductVideoPlan({ ...encoded, bpm: 300 })).toThrow();
});

test("key events snap to the nearest beat without changing already aligned times", () => {
  expect(snapKeyEventToBeat(0.5)).toBe(0.5);
  expect(snapKeyEventToBeat(0.74)).toBe(0.5);
  expect(snapKeyEventToBeat(0.76)).toBe(1);
  expect(alignDurationToBars(4)).toBe(4);
  expect(alignDurationToBars(6)).toBe(6);
  const ticks = beatGridTicks(2, 120);
  expect(ticks.map(tick => tick.time)).toEqual([0, 0.5, 1, 1.5, 2]);
  expect(ticks.filter(tick => tick.bar).map(tick => tick.time)).toEqual([0, 2]);
});
