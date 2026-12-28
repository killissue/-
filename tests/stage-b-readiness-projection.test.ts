import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import { clearReadinessCache, probeLocalReadiness } from "../runtime/readiness-probe";
import { adviseRoute } from "../server/src/route-advisor";
import type { RouteBrief } from "../shared/route-decision";

const root = resolve(import.meta.dir, "..");

test("readiness-probe and route_brief i2v-anchored automatically switch from unconfigured -> ready -> disabled", async () => {
  const dir = testDir("stage-b-readiness-projection");
  clearReadinessCache();
  const app = await createApplication(root, dir);
  try {
    const dataDir = dir;
    const libraryDir = resolve(root, "library");
    // 1. Fresh state: unconfigured
    const snapBefore = probeLocalReadiness({ root, library: libraryDir, data: dataDir }, { refresh: true });
    expect(snapBefore.dependencies.external_video_provider.status).toBe("unconfigured");

    const briefBefore = adviseRoute({
      goal: "高动态卡通角色流畅表演短片，电影感复杂动作",
      readiness: snapBefore,
    });
    expect(briefBefore.recommended_route).toBe("cel-layered-2d");
    expect(briefBefore.routes.find((r) => r.id === "i2v-anchored")?.readiness.status).toBe("unconfigured");

    // 2. Enable external video model with valid preset & API key via action
    await app.call("updateExternalVideoSettings", {
      enabled: true,
      preset: "kling",
      api_key: "sk-kling-test-key-4321",
    });

    const snapReady = probeLocalReadiness({ root, library: libraryDir, data: dataDir }, { refresh: true });
    expect(snapReady.dependencies.external_video_provider.status).toBe("ready");
    expect(snapReady.dependencies.external_video_provider.detail).toContain("Kling");

    const created = await app.call("createProject", {
      name: "高动态角色表演测试",
      goal: "高动态卡通角色流畅表演短片，电影感复杂动作",
      script: "",
      keyword_hints: false,
      include_route_brief: true,
    });
    const routeBrief = (created.data as { route_brief?: RouteBrief }).route_brief;
    expect(routeBrief).toBeDefined();
    expect(routeBrief!.recommended_route).toBe("i2v-anchored");
    expect(routeBrief!.routes.find((r) => r.id === "i2v-anchored")?.readiness.status).toBe("ready");

    // 3. Disable external video model -> switches to disabled and falls back to cel-layered-2d
    await app.call("updateExternalVideoSettings", { enabled: false });

    const snapDisabled = probeLocalReadiness({ root, library: libraryDir, data: dataDir }, { refresh: true });
    expect(snapDisabled.dependencies.external_video_provider.status).toBe("disabled");

    const briefDisabled = adviseRoute({
      goal: "高动态卡通角色流畅表演短片，电影感复杂动作",
      readiness: snapDisabled,
    });
    expect(briefDisabled.recommended_route).toBe("cel-layered-2d");
    expect(briefDisabled.routes.find((r) => r.id === "i2v-anchored")?.readiness.status).toBe("disabled");
  } finally {
    app.raw.close();
  }
});
