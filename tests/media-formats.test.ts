import { expect, test } from "bun:test";
import { mediaFormat } from "../shared/media";
import { mediaCollectionFormat } from "../shared/collection";

test("preview and collection support are explicit for original and proxy formats", () => {
  expect(mediaFormat("deliverables/alpha.MOV")).toEqual({ kind: "video", collection: "mov", preview: false });
  expect(mediaCollectionFormat("deliverables/alpha.MOV")).toEqual({ kind: "video", extension: "mov" });
  expect(mediaFormat("deliverables/alpha-preview.mp4")).toEqual({ kind: "video", collection: "mp4", preview: true });
  expect(mediaCollectionFormat("deliverables/evidence.JPEG")).toEqual({ kind: "image", extension: "jpg" });
  expect(mediaCollectionFormat("deliverables/source.svg")).toBeUndefined();
  expect(mediaFormat("deliverables/source.svg")?.kind).toBe("image");
  expect(mediaFormat("deliverables/no-preview.txt")).toBeUndefined();
  expect(mediaFormat("deliverables/file.constructor")).toBeUndefined();
});
