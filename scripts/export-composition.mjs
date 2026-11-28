// Render an editable, timebase-aware Remotion composition from a frozen run, not from an old MP4.
import { constants } from "node:fs";
import { copyFile, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { directorCall } from "./67js.mjs";
import { artifactStat, verifyVideoOutput } from "./lib/video-output.mjs";
import { planVideoExport } from "../shared/export-timing.mjs";

const options = z.object({
  run_id: z.number().int().positive(), fps: z.union([z.literal(30), z.literal(60)]).default(30),
  orientation: z.enum(["wide", "vertical"]).default("wide"),
  entry: z.string().min(1), composition: z.string().min(1), output: z.string().regex(/\.mp4$/i),
  public_dir: z.string().min(1).optional(), input_props: z.record(z.string(), z.unknown()).default({}),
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
const pack = JSON.parse(run.task_pack_json);
const total = (pack.scenes ?? []).reduce((sum, scene) => sum + scene.dur, 0);
const plan = planVideoExport({ fps: pack.fps ?? 30, total }, spec);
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
  await renderMedia({ composition, serveUrl, inputProps, puppeteerInstance: browser,
    codec: "h264", crf: 17, imageFormat: "png", concurrency: 2, outputLocation: temporary });
  const media = await verifyVideoOutput(temporary, plan);
  await copyFile(temporary, output, constants.COPYFILE_EXCL);
  console.log(JSON.stringify({ run_id: spec.run_id, output: `deliverables/${relativeOutput.replaceAll(sep, "/")}`, plan, media }, null, 2));
} finally {
  try { await browser?.close({ silent: true }); }
  finally { await rm(scratch, { recursive: true, force: true }); }
}
