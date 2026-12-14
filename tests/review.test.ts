import { testDir } from "../scripts/lib/test-work.mjs";
import { beforeAll, afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { openHistoricalFixture } from "./fixtures/historical-backup";
import { byteRange } from "../runtime/file-response";
import {
  addressFrame,
  assetsFor,
  reviewExtent,
  frameAddress,
  parseTimeline,
  containedRect,
  pointOnMedia,
} from "../client/src/review/model";

const root = resolve(import.meta.dir, "..");
test("无场景的整片按各自媒体时长播放，不改动原计划、局部批次或静帧", () => {
  const empty = parseTimeline('{"fps":30,"scenes":[]}');
  const batch = {id:"b", note:"", covers:[], responds_to:[], full_timeline:true as const,
    outputs:[{label:"整片",ref:"deliverables/movie.mp4"}]};
  const video = assetsFor([batch], [], empty)[0]!;
  for (const value of [undefined, 0, NaN, Infinity]) {
    expect(reviewExtent(empty,video,batch,value).timeline.total).toBe(0);
  }
  const measured = reviewExtent(empty,video,batch,72);
  expect(measured.timeline.total).toBe(2160);
  expect(measured.asset?.end).toBe(2160);
  expect(reviewExtent(empty,video,undefined,1.01).timeline.total).toBe(31);
  expect(reviewExtent(empty,video,{...batch,full_timeline:undefined,covers:["part"]},72).timeline).toBe(empty);
  expect(reviewExtent(empty,{...video,type:"image"},batch,72).timeline).toBe(empty);
  const planned = parseTimeline('{"fps":30,"scenes":[{"dur":180}]}');
  expect(reviewExtent(planned,video,batch,72).timeline).toBe(planned);
  expect(empty.total).toBe(0);
  expect(video.end).toBe(0);
});
// 本地设计资料目录会随用户在界面里增删资料变化，写死一个具体资源 id 迟早会失效；
// 改为在运行时从真实目录里挑一个仍然存在、且不是 public-sign-figure 的资源。
function pickDesignResourceId(exclude: string[]): string {
  const catalogPath = resolve(root, "library/guides/design-assets/catalog.json");
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as { resources: { id: string }[] };
  const resource = catalog.resources.find(item => !exclude.includes(item.id));
  if (!resource) throw new Error("本地设计资料目录找不到可用于测试的资源");
  return resource.id;
}
const secondResourceId = pickDesignResourceId(["public-sign-figure"]);
let app: Awaited<ReturnType<typeof createApplication>>;
let restored: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => {
  app = await openHistoricalFixture(
    root,
    testDir("review-tests"),
  );
});
afterAll(() => {
  app.raw.close();
  restored?.raw.close();
});

test("visual annotations keep coordinates, design references and version history across export/import", async () => {
  const anchor = {
    frame: 30,
    x: 0.25,
    y: 0.75,
    output_ref: "viz3d-run/trial/render-hero4.png",
    media_time: null,
    geometry: { kind: "stroke", points: [{ x: 0.25, y: 0.75 }, { x: 0.48, y: 0.73 }] },
  };
  const { data } = await app.call("createAnnotation", {
    project_id: 2,
    run_id: 2,
    batch_id: "batch-3",
    output_label: "正式渲染静帧 render-hero4.png（1280×720，t=1.0s）",
    address: "comp.hero",
    kind: "change",
    text: "第一版要求",
    anchor,
    design_resource_ids: ["public-sign-figure", "public-sign-figure"],
  });
  const id = (data as { id: number }).id;
  await app.call("addAnnotationComment", {
    annotation_id: id,
    body: "这里需要跟进",
    author: "用户",
    req_version: 1,
  });
  await app.call("updateAnnotationRequirement", {
    id,
    design_resource_ids: [secondResourceId],
    expected_req_version: 1,
  });
  const plan = (await app.call("getRunRevisionPlan", { run_id: 2, annotation_ids: [id] })).data as {
    annotations: { design_resources: { id: string }[] }[];
  };
  expect(plan.annotations[0]?.design_resources.map(item => item.id)).toEqual([secondResourceId]);
  await expect(
    app.call("addAnnotationComment", {
      annotation_id: id,
      body: "旧版本跟进",
      req_version: 1,
    }),
  ).rejects.toThrow("已变为 v2");
  const batch = {
    run_id: 2,
    outputs: [{ label: "改版", ref: "deliverables/revised.png" }],
    covers: ["comp"],
    responds_to: [id],
  };
  await expect(
    app.call("addRunBatch", { ...batch, response_versions: { [id]: 1 } }),
  ).rejects.toThrow("当前 v2");
  await expect(app.call("addRunBatch", batch)).rejects.toThrow("未提供");
  await app.call("addRunBatch", { ...batch, response_versions: { [id]: 2 } });
  await expect(
    app.call("setAnnotationStatus", {
      id,
      action: "resolve",
      expected_req_version: 1,
    }),
  ).rejects.toThrow("旧版本确认无效");
  await app.call("setAnnotationStatus", {
    id,
    action: "resolve",
    expected_req_version: 2,
  });
  const exported = (await app.call("exportAll", { include_logs: false }))
    .data as { json: string };
  restored = await createApplication(
    root,
    testDir("review-restored"),
    false,
  );
  await restored.call("importAll", { json: exported.json });
  const output = (await restored.call("listAnnotations", { run_id: 2 }))
    .data as {
    annotations: {
      id: number;
      anchor: unknown;
      comments: { body: string; req_version: number; design_resources: { id: string; title: string }[] }[];
      design_resources: { id: string; title: string }[];
      status: string;
      req_version: number;
    }[];
  };
  const annotation = output.annotations.find((item) => item.id === id)!;
  expect(annotation.anchor).toEqual(anchor);
  expect(annotation.status).toBe("resolved");
  expect(annotation.req_version).toBe(2);
  expect(annotation.design_resources.map(item => item.id)).toEqual([secondResourceId]);
  expect(annotation.comments.map(item => item.design_resources.map(resource => resource.id))).toEqual([[], ["public-sign-figure"]]);
  expect(annotation.comments[1]?.design_resources[0]?.title).toBeTruthy();
  expect(annotation.comments.map((item) => item.body)).toEqual([
    "这里需要跟进",
    "第一版要求",
  ]);
  expect(annotation.comments.map((item) => item.req_version)).toEqual([1, 1]);
  await app.call("deleteRun", { id: 2 });
  expect(
    (
      app.raw.query("SELECT count(*) AS n FROM annotation_comments").get() as {
        n: number;
      }
    ).n,
  ).toBe(0);
});

test("rejects anchors on unrelated files and frames outside the snapshot", async () => {
  const fixture = await openHistoricalFixture(
    root,
    testDir("review-invalid"),
  );
  try {
    const request = {
      project_id: 2,
      run_id: 2,
      batch_id: "batch-3",
      output_label: "正式渲染静帧 render-hero4.png（1280×720，t=1.0s）",
      kind: "change",
      text: "invalid",
      anchor: { frame: 30, x: 0.2, y: 0.3, output_ref: "unrelated.png" },
    };
    await expect(fixture.call("createAnnotation", request)).rejects.toThrow(
      "真实产物",
    );
    await expect(fixture.call("createAnnotation", {
      ...request, anchor: null, design_resource_ids: ["missing-design-resource"],
    })).rejects.toThrow("设计资料「missing-design-resource」不存在");
    await expect(
      fixture.call("createAnnotation", {
        ...request,
        anchor: {
          ...request.anchor,
          frame: 9999,
          output_ref: "viz3d-run/trial/render-hero4.png",
        },
      }),
    ).rejects.toThrow("超出");
  } finally {
    fixture.raw.close();
  }
});

test("letterbox coordinates are measured in the image, not the viewport", () => {
  const rect = containedRect(400, 300, 1600, 900);
  expect(rect).toEqual({ left: 0, top: 37.5, width: 400, height: 225 });
  expect(pointOnMedia(200, 30, rect)).toBeNull();
  expect(pointOnMedia(200, 150, rect)).toEqual({ x: 0.5, y: 0.5 });
});

test("named events win over offsets and frame addresses round-trip", () => {
  const timeline = parseTimeline(
    JSON.stringify({
      fps: 30,
      scenes: [
        { id: "scene", dur: 240, moments: { event: 10, "event+4": 99 } },
      ],
    }),
  );
  expect(addressFrame("scene.event+4", timeline)).toBe(99);
  expect(addressFrame("f12", timeline)).toBe(12);
  expect(addressFrame("0.4s", timeline)).toBe(12);
  expect(addressFrame("f300", timeline)).toBeNull();
  for (const frame of [0, 10, 30, 99, 239])
    expect(addressFrame(frameAddress(frame, timeline), timeline)).toBe(frame);
});

test("media byte ranges support normal, open-ended and suffix seeking", () => {
  expect(byteRange("bytes=10-20", 100)).toEqual({ start: 10, end: 20 });
  expect(byteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
  expect(byteRange("bytes=-20", 100)).toEqual({ start: 80, end: 99 });
  expect(byteRange("bytes=200-300", 100)).toBe("invalid");
  expect(byteRange("bytes=0-5,10-20", 100)).toBe("invalid");
});
