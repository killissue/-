import { beforeAll, afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { openHistoricalFixture } from "./fixtures/historical-backup";
import { byteRange } from "../runtime/file-response";
import {
  addressFrame,
  frameAddress,
  parseTimeline,
  containedRect,
  pointOnMedia,
} from "../client/src/review/model";

const root = resolve(import.meta.dir, "..");
let app: Awaited<ReturnType<typeof createApplication>>;
let restored: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => {
  app = await openHistoricalFixture(
    root,
    mkdtempSync(resolve(root, "work/review-tests-")),
  );
});
afterAll(() => {
  app.raw.close();
  restored?.raw.close();
});

test("visual annotations keep media coordinates, discussion, version history and follow-up batches across export/import", async () => {
  const anchor = {
    frame: 30,
    x: 0.25,
    y: 0.75,
    output_ref: "viz3d-run/trial/render-hero4.png",
    media_time: null,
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
    text: "第二版要求",
    expected_req_version: 1,
  });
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
    mkdtempSync(resolve(root, "work/review-restored-")),
    false,
  );
  await restored.call("importAll", { json: exported.json });
  const output = (await restored.call("listAnnotations", { run_id: 2 }))
    .data as {
    annotations: {
      id: number;
      anchor: unknown;
      comments: { body: string; req_version: number }[];
      status: string;
      req_version: number;
    }[];
  };
  const annotation = output.annotations.find((item) => item.id === id)!;
  expect(annotation.anchor).toEqual(anchor);
  expect(annotation.status).toBe("resolved");
  expect(annotation.req_version).toBe(2);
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
    mkdtempSync(resolve(root, "work/review-invalid-")),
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
