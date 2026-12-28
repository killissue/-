import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { retrieveResourceCandidates } from "../shared/resource-retrieval";
import { loadResourceGuide, retrieveCatalogCandidates } from "../runtime/resource-retriever";
import { resourceRetrievalSchema, resourceStages } from "../shared/resource-stage-guidance";
import { FILM_TYPES, filmStyleCardSchema } from "../shared/film-types";

const root = resolve(import.meta.dir, "..");
const catalog = JSON.parse(readFileSync(resolve(root, "library/guides/design-assets/catalog.json"), "utf8")) as {
  resources: Array<Record<string, unknown> & { id: string; title: string }>;
};
const golden = JSON.parse(readFileSync(resolve(root, "tests/fixtures/retrieval-golden.json"), "utf8")) as {
  cases: Array<{
    id: string;
    query: string;
    stage: typeof resourceStages[number];
    film_type?: string;
    require_batch_review?: boolean;
    must_include_any?: string[];
    must_include_groups?: Record<string, string[]>;
    must_not_include?: string[];
  }>;
};

describe("progressive resource retrieval", () => {
  test("reuses the existing five-stage enum and keeps retrieval metadata backward compatible", () => {
    expect([...resourceStages]).toEqual(["direction", "script", "visual", "production", "review"]);
    const withRetrieval = catalog.resources.filter(item => item.retrieval);
    expect(withRetrieval.length).toBeGreaterThan(8);
    for (const item of withRetrieval) {
      expect(resourceRetrievalSchema.safeParse(item.retrieval).success).toBe(true);
    }
    expect(resourceRetrievalSchema.safeParse({}).success).toBe(true);
  });

  test("owner-approved category guidance stays on strengths and weaknesses without a new data-story styleCard", () => {
    const byId = Object.fromEntries(FILM_TYPES.map(item => [item.id, item]));
    expect(byId.explainer?.guidance).toContain("各视觉、文字和声音元素应遵循自身合理的时间尺度，仅在具有语义关联的关键事件处协调，避免为了相互配合而人为加速、减速或等待。");
    expect(byId["data-story"]?.guidance).toContain("数据与图表服务于关系论证而非指标罗列，应通过比例对照、局部聚焦、连线归因或形态演化等表达技法让因果与转折一目了然；色彩严格承担语义层级——背景与基线保持低饱和克制，仅在核心对比、异常或结论转折处使用高对比强调色，避免平铺均色削弱说服力。");
    expect(byId.social?.guidance).toContain("画面变化本身承担前半秒抓人任务，文字只提炼锚点而非复读口播，节奏紧凑但不牺牲单帧信息的可扫读时间。");
    expect(byId.teaser?.guidance).toContain("镜头与声响在蓄势段刻意错位或留白，仅在关键揭示的一瞥处合拍，避免持续高频堆叠消解悬念。");
    expect(byId["data-story"]?.styleCard).toBeUndefined();
    expect(filmStyleCardSchema.safeParse(byId.launch?.styleCard).success).toBe(true);
    expect(filmStyleCardSchema.safeParse(byId["engineering-process"]?.styleCard).success).toBe(true);
  });

  for (const fixture of golden.cases) {
    test(`golden retrieval: ${fixture.id}`, () => {
      const hits = retrieveCatalogCandidates(catalog.resources, {
        query: fixture.query,
        stage: fixture.stage,
        film_type: fixture.film_type,
        require_batch_review: fixture.require_batch_review,
        limit: 12,
      }, { root, library: resolve(root, "library") });
      const ids = hits.map(item => item.id);
      if (fixture.must_include_any?.length) {
        expect(ids.some(id => fixture.must_include_any!.includes(id))).toBe(true);
      }
      for (const group of Object.values(fixture.must_include_groups ?? {})) {
        expect(ids.some(id => group.includes(id))).toBe(true);
      }
      for (const id of fixture.must_not_include ?? []) {
        expect(ids).not.toContain(id);
      }
      expect(hits.every(item => item.summary.length <= 48)).toBe(true);
      expect(JSON.stringify(hits)).not.toContain("风格提示词");
    });
  }

  test("step 2 loads a full guide only after a compact candidate is chosen", () => {
    const hits = retrieveResourceCandidates(catalog.resources, {
      query: "数据叙事 比例对照",
      stage: "visual",
      film_type: "data-story",
      limit: 4,
    });
    expect(hits[0]?.id).toBeTruthy();
    const record = catalog.resources.find(item => item.id === hits[0]!.id)!;
    const loaded = loadResourceGuide(resolve(root, "library"), record);
    expect(loaded.id).toBe(record.id);
    expect(loaded.excerpt.length).toBeGreaterThan(hits[0]!.summary.length);
  });
});
