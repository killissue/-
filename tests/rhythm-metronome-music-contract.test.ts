import { expect, test } from "bun:test";
import { musicAnalysisSchema } from "../shared/music-timing";
import { planCues } from "../integrations/rhythm-metronome/engine.mjs";

test("卡点台读取现有音乐分析，不重复扣除已裁剪的源偏移，不凭空补重拍", () => {
  const analysis = musicAnalysisSchema.parse({
    key: "a".repeat(64), version: "1.0.1", bpm: 118, duration_ms: 4500,
    beats: [0, 520, 990, 1500, 2040], onsets: [125, 505, 960, 1480],
  });
  const plan = planCues({
    durationMs: 8000, fps: 24,
    music: [{ id: "reference", atMs: 1000, analysis }],
    cues: [
      { id: "transition", ms: 1511, snapTo: ["beat"] },
      { id: "no-accent", ms: 1511, snapTo: ["downbeat"] },
      { id: "fx", ms: 1511, type: "sync" },
    ],
  });
  expect(plan.cues.map((c: { ms: number; status: string }) => [c.ms, c.status])).toEqual([
    [1520, "snapped"], [1511, "outside-window"], [1511, "protected"],
  ]);
  expect(plan.points.filter(p => p.kind === "downbeat")).toHaveLength(0);
});
