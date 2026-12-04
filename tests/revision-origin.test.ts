import { expect, test } from "bun:test";
import { revisionOriginFrame, revisionOriginSchema } from "../shared/revision-origin";

test("an inserted passage holds the original at the cut, then aligns the following action", () => {
  const origin = { insert_at: 180, insert_frames: 72 };
  expect(revisionOriginFrame(179, origin)).toEqual({ frame: 179, held: false });
  expect(revisionOriginFrame(180, origin)).toEqual({ frame: 179, held: true });
  expect(revisionOriginFrame(251, origin)).toEqual({ frame: 179, held: true });
  expect(revisionOriginFrame(252, origin)).toEqual({ frame: 180, held: false });
  expect(revisionOriginFrame(371, origin)).toEqual({ frame: 299, held: false });
});

test("an original source record requires a distinct earlier run and a valid edit frame", () => {
  const origin = { run_id: 20, source_run_id: 17, source_batch_id: "batch-1", annotation_id: 7, req_version: 1,
    source_ref: "deliverables/source.mp4", source_sha256: "a".repeat(64), output_sha256: "b".repeat(64),
    fps: 30, source_frames: 300, insert_at: 180, insert_frames: 72 };
  expect(revisionOriginSchema.safeParse(origin).success).toBe(true);
  expect(revisionOriginSchema.safeParse({ ...origin, source_run_id: 20 }).success).toBe(false);
  expect(revisionOriginSchema.safeParse({ ...origin, insert_at: 300 }).success).toBe(false);
});
