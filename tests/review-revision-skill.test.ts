import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compareUnchangedAudio } from "../scripts/review-revision.mjs";

test("revision verification distinguishes audio loss, sample changes, and timing shifts", () => {
  const a = { sha256: "same samples", offset_from_video_seconds: 0, sample_rate: 48000, channels: 2, layout: "stereo" };
  expect(compareUnchangedAudio([], []).result).toBe("pass");
  expect(compareUnchangedAudio([a], []).result).toBe("fail");
  expect(compareUnchangedAudio([a], [{ ...a, sha256: "other samples" }]).result).toBe("fail");
  expect(compareUnchangedAudio([a], [{ ...a, offset_from_video_seconds: .02 }]).result).toBe("fail");
  expect(compareUnchangedAudio([a], [{ ...a, offset_from_video_seconds: null }]).result).toBe("manual");
  expect(compareUnchangedAudio([a], [a]).result).toBe("pass");
});

test("the optional capability registration matches a project-local Skill and has no keyword triggers", () => {
  const root = resolve(import.meta.dir, "..");
  const slug = "director-revision-check";
  const skill = readFileSync(resolve(root, ".agents/skills", slug, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  const record = JSON.parse(readFileSync(resolve(root, "scripts/capabilities", slug + ".json"), "utf8"));
  expect(skill).toStartWith(`---\nname: ${slug}\ndescription:`);
  expect(record).toMatchObject({ slug, kind: "skill", triggers: [], status: "registered-manual" });
  expect(record.interfaces.map((face: { face: string }) => face.face)).toEqual(["skill", "cli"]);
});
