import { describe, expect, test } from "bun:test";
import { parseAssetRef, routeBriefSchema } from "../shared/route-decision";
import { adviseRoute } from "../server/src/route-advisor";
import type { LocalReadinessSnapshot } from "../runtime/readiness-probe";

function mockReadiness(overrides?: Partial<LocalReadinessSnapshot["dependencies"]>): LocalReadinessSnapshot {
  return {
    checked_at: "2026-12-28T00:00:00.000Z",
    ttl_ms: 60_000,
    dependencies: {
      ffmpeg: { id: "ffmpeg", status: "ready", detail: "ok" },
      chromium: { id: "chromium", status: "ready", detail: "ok" },
      cv2: { id: "cv2", status: "missing", detail: "missing cv2" },
      effectcraft_cli: { id: "effectcraft_cli", status: "missing", detail: "missing effectcraft-cli" },
      finn_archive: { id: "finn_archive", status: "ready", detail: "ok" },
      external_video_provider: { id: "external_video_provider", status: "unconfigured", detail: "尚未配置外部视频模型" },
      ...overrides,
    },
  };
}

describe("parseAssetRef", () => {
  test("parses guide, resource, bare, and pack references", () => {
    expect(parseAssetRef("motion/timing-curves")).toEqual({
      kind: "guide",
      raw: "motion/timing-curves",
      id: "motion/timing-curves",
      canonical: "motion/timing-curves",
    });
    expect(parseAssetRef("resource:code-animation-v14")).toEqual({
      kind: "resource",
      raw: "resource:code-animation-v14",
      id: "code-animation-v14",
      canonical: "resource:code-animation-v14",
    });
    expect(parseAssetRef("code-animation-v14")).toEqual({
      kind: "bare",
      raw: "code-animation-v14",
      id: "code-animation-v14",
    });
    expect(parseAssetRef("pack:sound-essentials@1.0.0/click.wav")).toEqual({
      kind: "pack",
      raw: "pack:sound-essentials@1.0.0/click.wav",
      id: "sound-essentials@1.0.0/click.wav",
      pack_id: "sound-essentials",
      version: "1.0.0",
      asset: "click.wav",
      canonical: "pack:sound-essentials@1.0.0/click.wav",
    });
  });
});

describe("adviseRoute", () => {
  test("recommends pure-code-mg for shader/motion-graphics briefs", () => {
    const brief = routeBriefSchema.parse(adviseRoute({
      goal: "12秒 WebGL 液态流动纯动效，不出现文字",
      readiness: mockReadiness(),
    }));
    expect(brief.recommended_route).toBe("pure-code-mg");
    expect(brief.routes).toHaveLength(4);
    expect(brief.routes.find(r => r.id === "i2v-anchored")?.readiness.status).toBe("unconfigured");
    expect(brief.advisory_note).toContain("不锁定");
  });

  test("recommends cel-layered-2d for cartoon character sitcoms and degrades when i2v is unconfigured", () => {
    const sitcom = adviseRoute({
      goal: "做一个辛普森风格的卡通角色表演动画",
      readiness: mockReadiness(),
    });
    expect(sitcom.recommended_route).toBe("cel-layered-2d");

    const highMotionUnconfigured = adviseRoute({
      goal: "辛普森卡通角色高动态流畅表演",
      readiness: mockReadiness(),
    });
    expect(highMotionUnconfigured.recommended_route).toBe("cel-layered-2d");
    expect(highMotionUnconfigured.recommendation_reason).toContain("unconfigured");

    const highMotionReady = adviseRoute({
      goal: "辛普森卡通角色高动态流畅表演",
      readiness: mockReadiness({
        external_video_provider: { id: "external_video_provider", status: "ready", detail: "已就绪" },
      }),
    });
    expect(highMotionReady.recommended_route).toBe("i2v-anchored");
  });

  test("respects 3D requests and negated 3D exclusions", () => {
    const storybook = adviseRoute({
      goal: "原生三渲二 3D 绘本角色故事片",
      readiness: mockReadiness(),
    });
    expect(storybook.recommended_route).toBe("3d-storybook");

    const no3d = adviseRoute({
      goal: "卡通角色故事片，不要3D",
      readiness: mockReadiness(),
    });
    expect(no3d.recommended_route).toBe("cel-layered-2d");
  });
});
