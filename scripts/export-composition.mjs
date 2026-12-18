// Render an editable, timebase-aware Remotion composition from a frozen run, not from an old MP4.
import { constants } from "node:fs";
import { copyFile, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { directorCall } from "./lib/director-api.mjs";
import { artifactStat, verifyVideoOutput } from "./lib/video-output.mjs";
import { planVideoExport, videoQualities } from "../shared/export-timing.mjs";
import { assertIndependentSceneExport, sceneExportRanges } from "../shared/scene-export.mjs";
import { deliverVideo } from "./deliver-video.mjs";
import { sha256 } from "./review-revision.mjs";

const options = z.object({
  run_id: z.number().int().positive(), fps: z.number().int().min(1).max(120).optional(),
  quality: z.enum(Object.keys(videoQualities)).optional(),
  orientation: z.enum(["wide", "vertical"]).default("wide"),
  entry: z.string().min(1), composition: z.string().min(1), output: z.string().regex(/\.mp4$/i),
  public_dir: z.string().min(1).optional(), input_props: z.record(z.string(), z.unknown()).default({}),
  publish: z.boolean().default(false),
  preview_range:z.strictObject({start:z.number().int().nonnegative(),end:z.number().int().positive()}).optional(),
  scene_id:z.string().min(1).optional(),
});
if (process.argv.length !== 3) throw new Error("用法：node scripts/export-composition.mjs <导出规格 JSON>");
const spec = options.parse(JSON.parse(await readFile(process.argv[2], "utf8")));
const root = fileURLToPath(new URL("..", import.meta.url));
const deliveries = await realpath(resolve(root, process.env.DIRECTOR_DELIVERABLES_DIR || "deliverables"));
const output = resolve(deliveries, spec.output);
const relativeOutput = relative(deliveries, output);
if (!relativeOutput || relativeOutput === ".." || relativeOutput.startsWith(".." + sep) || isAbsolute(relativeOutput) ||
    isAbsolute(spec.output) || artifactStat(output)) throw new Error("输出必须是 deliverables 下未使用的新 MP4 路径");
const resolvedParent = await realpath(resolve(output, ".."));
const relativeParent = relative(deliveries, resolvedParent);
if (relativeParent === ".." || relativeParent.startsWith(".." + sep) || isAbsolute(relativeParent)) throw new Error("输出目录必须位于 deliverables 内");
const { runs } = await directorCall("listRuns", { run_id: spec.run_id }, process.env.DIRECTOR_URL);
const run = runs.find(item => item.id === spec.run_id);
if (!run) throw new Error("找不到执行单");
if (spec.publish && !["claimed", "running"].includes(run.status)) throw new Error("请先领取执行单再导出并交付");
const pack = JSON.parse(run.task_pack_json);
const total = (pack.scenes ?? []).reduce((sum, scene) => sum + scene.dur, 0);
const preview=spec.preview_range;
const clock=pack.fps??30;
if(preview) {
  if(spec.quality) throw new Error("局部试演使用原有规格，请在整片导出时指定品质");
  if(spec.publish||spec.scene_id) throw new Error("试演区间不可发布或同时指定单镜导出");
  if(spec.fps!==undefined && spec.fps!==clock) throw new Error("试演须使用原帧率");
  if(!Number.isSafeInteger(clock)||clock<1||clock>120||!Number.isSafeInteger(total)||
     !pack.scenes?.every(s=>Number.isSafeInteger(s.dur)&&s.dur>0)||
     preview.start>=preview.end||preview.end>total||preview.end-preview.start>clock*3)
    throw new Error("试演区间必须在冻结时间轴内，最长 3 秒");
}
// Render through the complete composition (including transition context). Keep
// its absolute clock, never retime keyframes to the start of the preview.
const vertical=spec.orientation==="vertical";
const plan = preview ? {timeline_fps:clock,timeline_frames:total,fps:clock,frames:total,duration_seconds:total/clock,
  width:vertical?1080:1920,height:vertical?1920:1080} :
  planVideoExport({fps:clock,total},{...spec,fps:spec.fps??30});
if (spec.scene_id && spec.publish) throw new Error("局部片段不能直接作为全片交付；请先拼接并验收");
const scene = spec.scene_id ? sceneExportRanges(pack.scenes ?? [], pack.fps ?? 30, plan.fps)
  .find(item => item.scene_id === spec.scene_id) : undefined;
if (spec.scene_id && !scene) throw new Error("冻结任务包里没有指定镜头");
if (scene) assertIndependentSceneExport(pack.scenes ?? [], scene.scene_id);
const fromFixture = createRequire(new URL("../experiments/dual-engine-shot/package.json", import.meta.url));
const { bundle } = fromFixture("@remotion/bundler");
const { openBrowser, renderMedia, selectComposition } = fromFixture("@remotion/renderer");
const inputProps = { ...spec.input_props, directorExport: plan };
const scratch = await mkdtemp(join(tmpdir(), "director-export-"));
let browser;
try {
  const serveUrl = await bundle({ entryPoint: resolve(spec.entry), outDir: join(scratch, "bundle"),
    ...(spec.public_dir ? { publicDir: resolve(spec.public_dir) } : {}) });
  browser = await openBrowser("chrome", { browserExecutable: process.env.DIRECTOR_RENDER_BROWSER || undefined });
  const composition = await selectComposition({ serveUrl, id: spec.composition, inputProps, puppeteerInstance: browser });
  // Require the composition to acknowledge the plan, rather than overriding its FPS and speeding up frame-driven motion.
  if (composition.props?.directorExportAcknowledged !== true ||
      composition.width !== plan.width || composition.height !== plan.height ||
      composition.fps !== plan.fps || composition.durationInFrames !== plan.frames) {
    throw new Error("此合成没有通过 calculateMetadata 适配冻结时间轴与导出规格；拒绝强制改帧率");
  }
  const temporary = join(scratch, "output.mp4");
  const clip=preview??(scene?{start:scene.first_frame,end:scene.end_frame}:null);
  await renderMedia({ composition, serveUrl, inputProps, puppeteerInstance: browser,
    ...(clip ? {frameRange:[clip.start,clip.end-1], muted:true} : {}),
    codec: "h264", crf: spec.quality ? videoQualities[spec.quality].crf : 17, imageFormat: "png", concurrency: 2, outputLocation: temporary });
  const media = await verifyVideoOutput(temporary, clip ? {...plan,frames:clip.end-clip.start} : plan);
  await copyFile(temporary, output, constants.COPYFILE_EXCL);
  const ref = `deliverables/${relativeOutput.replaceAll(sep, "/")}`;
  const batch = spec.publish ? await deliverVideo({ batch: {
    run_id: spec.run_id, expected_previous_batch_id: run.batches.at(-1)?.id ?? null, full_timeline: true,
    covers: (pack.scenes ?? []).map(scene => scene.id), note: "完成合成导出，已验证视频。",
    outputs: [{ label: "成片 · " + plan.width + "×" + plan.height + " · " + plan.fps + " fps", ref }],
  } }) : undefined;
  console.log(JSON.stringify({ run_id: spec.run_id, output: ref, plan, media, ...(preview ? {preview_range:preview,preview_only:true,sha256:await sha256(output)} : {}), ...(scene ? { scene, sha256:await sha256(output) } : {}), ...(batch ? { batch } : {}) }, null, 2));
} finally {
  try { await browser?.close({ silent: true }); }
  finally { await rm(scratch, { recursive: true, force: true }); }
}
