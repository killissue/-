import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { catalogStatePath, readMergedDesignCatalog } from "../runtime/catalog-state";
import { capabilityDependencyStatus, clearReadinessCache, probeLocalReadiness } from "../runtime/readiness-probe";
import { routeBriefSchema } from "../shared/route-decision";
import { testDir } from "../scripts/lib/test-work.mjs";

const root = resolve(import.meta.dir, "..");

describe("Stage A integration", () => {
  test("runtime catalog mutations write to data/catalog-state.json without dirtying static catalog.json", async () => {
    const library = testDir("stage-a-cat-lib");
    const data = testDir("stage-a-cat-data");
    mkdirSync(resolve(library, "guides/design-assets"), { recursive: true });
    const staticFile = resolve(library, "guides/design-assets/catalog.json");
    const staticContent = JSON.stringify({
      resources: [
        { id: "code-animation-v14", kind: "design", title: "V14 液态流动", summary: "WebGL2 2D SDF 假 3D 液态高光与粘滞融合。", keywords: ["液态", "流动", "webgl"] },
        { id: "code-animation-m3", kind: "design", title: "M3 文字建筑", summary: "口播专用动态文字排版与字幕构图。", keywords: ["文字", "字幕", "排版"] },
      ],
    }, null, 2) + "\n";
    writeFileSync(staticFile, staticContent);

    const app = await createApplication(root, data, false, { libraryDir: library });
    try {
      await app.call("saveDesignResource", {
        catalog: "design-assets",
        id: "runtime-cache-item",
        expected: null,
        entry: {
          kind: "design",
          storage: "project_cache",
          project_id: 1,
          title: "运行时缓存项",
          summary: "应写入 catalog-state.json 而非污染静态目录",
          keywords: ["测试"],
          source: "deliverables/test.mp4",
        },
      });

      // Static catalog.json must remain byte-for-byte untouched
      expect(readFileSync(staticFile, "utf8")).toBe(staticContent);
      expect(existsSync(catalogStatePath(data))).toBe(true);
      const merged = readMergedDesignCatalog(library, data).data.resources;
      expect(merged.some(r => r.id === "runtime-cache-item")).toBe(true);
      expect(merged.some(r => r.id === "code-animation-v14")).toBe(true);
    } finally {
      app.reader.raw.close();
      app.raw.close();
    }
  });

  test("guide_ids unifies static guides and design resources across upsertScene, attachSceneGuide, taskPack, and importAll", async () => {
    const library = testDir("stage-a-guide-lib");
    const data = testDir("stage-a-guide-data");
    mkdirSync(resolve(library, "guides/design-assets"), { recursive: true });
    writeFileSync(resolve(library, "guides/design-assets/catalog.json"), JSON.stringify({
      resources: [
        { id: "code-animation-v14", kind: "design", title: "V14 液态流动", summary: "WebGL2 2D SDF 假 3D 液态高光与粘滞融合。", keywords: ["液态", "流动"] },
      ],
    }));

    const app = await createApplication(root, data, false, { libraryDir: library });
    try {
      const p = (await app.call("createProject", {
        name: "液态测试",
        goal: "12秒 WebGL 液态流动动效",
        include_route_brief: true,
      })).data as { id: number; route_brief?: unknown };
      const parsedCreateBrief = routeBriefSchema.parse(p.route_brief);
      expect(parsedCreateBrief.recommended_route).toBe("pure-code-mg");

      // upsertScene accepts both bare ID and resource:<id> and deduplicates to resource:<id>
      await app.call("upsertScene", {
        project_id: p.id,
        title: "液态开场",
        slug: "s1",
        dur_frames: 90,
        intent: "液态球融合",
        style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "",
        layers: [], marks: [], cues: [],
        guide_ids: ["code-animation-v14", "resource:code-animation-v14"],
      });

      await expect(app.call("upsertScene", {
        project_id: p.id,
        title: "非法引用",
        slug: "s2",
        dur_frames: 60,
        intent: "测试非法引用", style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "",
        layers: [], marks: [], cues: [],
        guide_ids: ["nonexistent-resource-999"],
      })).rejects.toThrow("resources --id");

      const listed = (await app.call("listScenes", { project_id: p.id })).data as { scenes: { guides: { id: string; title: string; category: string; kind?: string; path?: string }[] }[] };
      expect(listed.scenes[0]?.guides).toEqual([
        {
          id: "resource:code-animation-v14",
          title: "V14 液态流动",
          category: "design-resource",
          kind: "resource",
          path: "guides/design-assets/code-animation-v14/prompt.md",
        },
      ]);

      const packRes = (await app.call("buildTaskPack", { project_id: p.id })).data as { json: string };
      const pack = JSON.parse(packRes.json) as {
        scenes: { guides: { id: string; title: string; path: string; kind?: string }[] }[];
      };
      expect(pack.scenes[0]?.guides).toEqual([
        {
          id: "resource:code-animation-v14",
          title: "V14 液态流动",
          path: "guides/design-assets/code-animation-v14/prompt.md",
          kind: "resource",
        },
      ]);

      // Export and re-import preserves resource:<id>
      const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
      await app.call("importAll", { json: exported.json });
      const reListed = (await app.call("listScenes", { project_id: p.id })).data as { scenes: { guides: { id: string }[] }[] };
      expect(reListed.scenes[0]?.guides.map(g => g.id)).toEqual(["resource:code-animation-v14"]);

      // getProject and getRunBrief both expose full route_brief
      const detail = (await app.call("getProject", { id: p.id })).data as { route_brief?: unknown };
      expect(routeBriefSchema.parse(detail.route_brief).recommended_route).toBe("pure-code-mg");

      const run = (await app.call("createRun", { project_id: p.id })).data as { id: number };
      const brief = (await app.call("getRunBrief", { run_id: run.id })).data as { route_brief?: unknown };
      expect(routeBriefSchema.parse(brief.route_brief).routes).toHaveLength(4);
    } finally {
      app.reader.raw.close();
      app.raw.close();
    }
  });

  test("resource_push filters negated creative_intent, adds concise summary, and demotes missing local dependencies", async () => {
    const library = testDir("stage-a-push-lib");
    const data = testDir("stage-a-push-data");
    mkdirSync(resolve(library, "guides/design-assets"), { recursive: true });
    writeFileSync(resolve(library, "guides/design-assets/catalog.json"), JSON.stringify({
      resources: [
        { id: "code-animation-v14", kind: "design", title: "V14 液态流动", summary: "WebGL2 2D SDF 假 3D 液态高光与粘滞融合，适合纯动效短片。", keywords: ["液态", "流动", "webgl"] },
        { id: "code-animation-m3", kind: "design", title: "M3 文字建筑", summary: "口播专用动态文字排版与字幕构图。", keywords: ["文字", "字幕", "排版"] },
      ],
    }));

    const app = await createApplication(root, data, false, { libraryDir: library });
    try {
      const p = (await app.call("createProject", {
        name: "纯液态流动",
        goal: "12秒液态流动动效，不出现文字",
        creative_intent: "纯视觉液态流动，绝对不出现文字和字幕",
      })).data as { id: number; candidate_keywords?: { term: string; relation: string }[] };

      // Negated terms in keyword-bridge are demoted to relation="negated", never boosted as "literal"
      const textCandidates = (p.candidate_keywords ?? []).filter(c => c.term.includes("文字") || c.term.includes("字幕"));
      for (const cand of textCandidates) {
        expect(cand.relation).not.toBe("literal");
      }

      const run = (await app.call("createRun", { project_id: p.id, scene_skip_reason: "测试推送过滤与摘要" })).data as {
        id: number;
        resource_push?: { ref: string; title: string; summary?: string; reason: string }[];
      };
      const pushed = run.resource_push ?? [];
      expect(pushed.some(item => item.ref === "resource:code-animation-m3")).toBe(false);
      const v14 = pushed.find(item => item.ref === "resource:code-animation-v14");
      expect(v14).toBeDefined();
      expect(v14?.summary && v14.summary.length > 0 && v14.summary.length <= 25).toBe(true);
    } finally {
      app.reader.raw.close();
      app.raw.close();
    }
  });

  test("readiness probe caches within TTL, refreshes on demand, and maps capability dependencies safely", () => {
    clearReadinessCache();
    const first = probeLocalReadiness({ root });
    const second = probeLocalReadiness({ root });
    expect(second.checked_at).toBe(first.checked_at);
    expect(first.dependencies.external_video_provider.status).toBe("unconfigured");

    const unknownDep = capabilityDependencyStatus({ root }, "some-unknown-custom-cap");
    expect(unknownDep.status).toBe("unknown");
  });
});
