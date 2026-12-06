import { expect, test } from "bun:test";
import { compareReferenceMeasurements, referenceMeasurementSchema, validateReferenceSamples } from "../shared/reference-measurement";
const samples = {
  opening: { start_ms: 400, settled_ms: 720 },
  expanded: { at_ms: 760, width_px: 482, canvas_width_px: 1440 },
  playback: { before: { at_ms: 2000, position_ms: 500 }, after: { at_ms: 2500, position_ms: 990 } },
};
const reference = referenceMeasurementSchema.parse({ version: 1, ref: "deliverables/reference.mp4", sha256: "a".repeat(64), samples,
  tolerances: { opening_ms: 40, width_pp: 1.5, playback_ms: 60 } });
test("compare a timed opening, normalized width and uninterrupted forward playback", () => {
  expect(compareReferenceMeasurements(reference, samples).map(item => item.result)).toEqual(["pass", "pass", "pass"]);
  expect(compareReferenceMeasurements(reference, { ...samples, expanded: { ...samples.expanded, width_px: 241, canvas_width_px: 720 } })[1]?.result).toBe("pass");
  expect(compareReferenceMeasurements(reference, { ...samples, opening: { ...samples.opening, settled_ms: 800 } })[0]?.result).toBe("fail");
  expect(compareReferenceMeasurements(reference, { ...samples, playback: { before: samples.playback.before, after: { at_ms: 2500, position_ms: 500 } } })[2]?.result).toBe("fail");
});
test("missing measurements stay manual and out-of-bounds marks cannot be verified", () => {
  expect(compareReferenceMeasurements(reference, { opening: samples.opening }).map(item => item.result)).toEqual(["pass", "manual", "manual"]);
  expect(() => validateReferenceSamples(samples, { width: 1440, duration_seconds: 2.5 })).toThrow("超出");
  expect(() => validateReferenceSamples(samples, { width: 720, duration_seconds: 3 })).toThrow("宽度");
  expect(referenceMeasurementSchema.safeParse({ ...reference, ref: "deliverables/../reference.mp4" }).success).toBe(false);
});
