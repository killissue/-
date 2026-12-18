import { execFile } from "node:child_process";
import { constants, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { mediaTool, renderBrowser } from "../../scripts/lib/media-tools.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { chromium } from "playwright";

export const fixtureRoot = dirname(fileURLToPath(import.meta.url));
export const appRoot = resolve(fixtureRoot, "../..");
export const shot = { width: 1920, height: 1080, start_frame: 0, duration_frames: 150, timebase: { fps_num: 30, fps_den: 1 } };
export const keyFrames = [0, 45, 90, 149];
export const frameName = frame => `frames/frame-${String(frame).padStart(4, "0")}.png`;
export const versions = { three: "0.182.0", remotion: "4.0.543" };
const ffmpeg = mediaTool("ffmpeg",appRoot);
const ffprobe = mediaTool("ffprobe",appRoot);
const explicitBrowser=process.env.DIRECTOR_RENDER_BROWSER;
if(explicitBrowser&&!process.env.DIRECTOR_DEBUG_BROWSER)process.env.DIRECTOR_DEBUG_BROWSER=explicitBrowser;
const browserExecutable=renderBrowser([chromium.executablePath()]);
const exec = promisify(execFile);
const binary = (path, args) => exec(path, args, { windowsHide: true, timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });

export async function probeVideo(path) {
  const { stdout } = await binary(ffprobe, [
    "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_streams", "-of", "json", path,
  ]);
  const stream = JSON.parse(stdout).streams[0];
  if (!stream) throw new Error("No video stream found");
  return stream;
}

export async function decodeVideo(path) {
  await binary(ffmpeg, ["-v", "error", "-xerror", "-i", path, "-f", "null", "-"]);
}

// Match decoded pixels independently of PNG compression or metadata.
export async function pixelHash(path) {
  const { stdout } = await binary(ffmpeg, [
    "-v", "error", "-i", path,
    "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "hash", "-hash", "sha256", "-",
  ]);
  const hash = stdout.trim().match(/^SHA256=([a-f0-9]{64})$/)?.[1];
  if (!hash) throw new Error("Could not hash decoded pixels");
  return hash;
}

export async function verifyOpaqueSequence(directory, artifact) {
  if (artifact.kind !== "image_sequence" ||
      artifact.asset_refs.some(({ path, frame }) => path !== `public/${frameName(frame)}`)) {
    throw new Error("Expected the shot's ordered PNG input paths");
  }
  const { stdout } = await binary(ffmpeg, ["-v", "error", "-xerror",
    "-framerate", `${artifact.timebase.fps_num}/${artifact.timebase.fps_den}`, "-start_number", "0", "-i", resolve(directory, "public/frames/frame-%04d.png"),
    "-vf", "alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YMIN:file=-", "-f", "null", "-"]);
  const samples = [...stdout.matchAll(/^lavfi\.signalstats\.YMIN=(\d+)\r?$/gm)].map(match => Number(match[1]));
  if (samples.length !== artifact.duration_frames || samples.some(alpha => alpha !== 255)) {
    throw new Error(`Decoded PNG sequence must contain exactly ${artifact.duration_frames} fully opaque frames`);
  }
  return { frames: samples.length, minimum_alpha: 255 };
}

export async function extractFrame(path, frame, destination) {
  await binary(ffmpeg, ["-v", "error", "-n", "-i", path, "-vf", `select=eq(n\\,${frame})`,
    "-frames:v", "1", "-update", "1", destination]);
}

export async function encodePreview(directory, firstFrame, frameCount, destination) {
  await binary(ffmpeg, ["-v", "error", "-n", "-framerate", "30", "-start_number", String(firstFrame),
    "-i", resolve(directory, "public/frames/frame-%04d.png"), "-frames:v", String(frameCount),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", destination]);
  await decodeVideo(destination);
}

export async function createSequence(directory, {
  timing = shot, sceneFile = "orbit-scene.mjs", drawFunction = "drawOrbitFrame", samples = keyFrames,
  reuseFrames = new Map(), onFrameProgress, sceneProps, frameNumbers, reuseSamples = [],
} = {}) {
  const publicDir = resolve(directory, "public");
  await mkdir(resolve(publicDir, "frames"));
  await mkdir(resolve(directory, "repeat"));
  const browser = await chromium.launch({
    executablePath: browserExecutable,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    timeout: 25_000,
  });
  const origin = "http://127.0.0.1:49191";
  const threeBuild = resolve(fixtureRoot, "node_modules/three/build");
  const scriptErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: timing.width, height: timing.height }, serviceWorkers: "block" });
    if (sceneProps) await page.addInitScript(value => { globalThis.directorRender = value; }, { ...sceneProps, width: timing.width, height: timing.height });
    page.on("pageerror", error => scriptErrors.push(error.message));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>导演台产帧</title><canvas></canvas><script type="module" src="/scene.mjs"></script></html>',
      });
      if (url.pathname === "/scene.mjs") return route.fulfill({
        path: resolve(directory, "source", sceneFile), contentType: "text/javascript",
      });
      const module = url.pathname.match(/^\/three\/(three\.(?:module|core)\.js)$/)?.[1];
      if (module) return route.fulfill({ path: resolve(threeBuild, module), contentType: "text/javascript" });
      return route.abort();
    });
    await page.goto(origin);
    await page.waitForFunction(name => typeof globalThis[name] === "function", drawFunction, { timeout: 15_000 });
    const draw = async (frame, path) => {
      const png = await page.evaluate(({ name, frame }) => globalThis[name](frame), { name: drawFunction, frame });
      await writeFile(path, Buffer.from(png, "base64"), { flag: "wx" });
    };
    const frames = frameNumbers ?? Array.from({ length: timing.duration_frames }, (_, frame) => frame);
    const renderTotal = frames.length - reuseFrames.size;
    let rendered = 0;
    if (onFrameProgress) await onFrameProgress(0, renderTotal);
    for (const frame of frames) {
      const destination = resolve(publicDir, frameName(frame));
      const inherited = reuseFrames.get(frame);
      if (inherited) {
        await copyFile(inherited, destination, constants.COPYFILE_EXCL);
        continue;
      }
      await draw(frame, destination);
      rendered++;
      if (rendered % 15 === 0 || rendered === renderTotal) {
        console.log(`Three.js ${rendered}/${renderTotal}`);
        if (onFrameProgress) await onFrameProgress(rendered, renderTotal);
      }
    }
    // Seek in reverse after rendering the whole sequence to detect position-dependent state.
    const comparisons = [];
    for (const frame of [...samples].reverse()) {
      const output = resolve(directory, "repeat", `frame-${frame}.png`);
      await draw(frame, output);
      const original = await pixelHash(resolve(publicDir, frameName(frame)));
      const repeated = await pixelHash(output);
      if (original !== repeated) throw new Error(`Three.js frame ${frame} did not reproduce`);
      comparisons.push({ frame, original_rgb24_sha256: original, repeated_rgb24_sha256: repeated });
    }
    if (new Set(comparisons.map(row => row.original_rgb24_sha256)).size !== samples.length) {
      throw new Error("Key frames do not contain distinct three-dimensional states");
    }
    for (const frame of reuseSamples) {
      const original = reuseFrames.get(frame);
      if (!original) throw new Error(`No inherited frame ${frame}`);
      const sample = resolve(directory, "repeat", `inherited-${frame}.png`);
      await draw(frame, sample);
      if (await pixelHash(original) !== await pixelHash(sample)) throw new Error(`复用帧 ${frame} 与当前渲染不一致，请全量重渲`);
    }
    if (scriptErrors.length) throw new Error(scriptErrors.join("\n"));
    return { browser: browser.version(), backend: "ANGLE SwiftShader", comparisons, rendered_frames: rendered, reused_frames: reuseFrames.size,
      ...(reuseSamples.length ? { reused_pixel_checks: reuseSamples } : {}) };
  } catch (error) {
    throw new Error([...scriptErrors, error.message].join("\n"), { cause: error });
  } finally {
    await browser.close();
  }
}

export async function renderShot(directory, mode, {
  stills = false, timing = shot,
  compositionId = mode === "baseline" ? "OrbitBaseline" : "OrbitDual",
} = {}) {
  const serveUrl = await bundle({
    entryPoint: resolve(directory, "source/composition.jsx"),
    outDir: resolve(fixtureRoot, "node_modules/.director-cache", directory.split(/[\\/]/).at(-1), mode),
    publicDir: resolve(directory, "public"),
    symlinkPublicDir: false,
    enableCaching: false,
    webpackOverride: config => {
      // The immutable source snapshot is outside the experiment's dependency directory.
      config.resolve.modules = [resolve(fixtureRoot, "node_modules"), ...(config.resolve.modules ?? ["node_modules"])];
      return config;
    },
  });
  const browser = await openBrowser("chrome", { browserExecutable });
  const id = compositionId;
  const output = resolve(directory, `${mode}.mp4`);
  try {
    const composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser, timeoutInMilliseconds: 30_000 });
    if (composition.width !== timing.width || composition.height !== timing.height ||
        composition.fps !== timing.timebase.fps_num / timing.timebase.fps_den || composition.durationInFrames !== timing.duration_frames) {
      throw new Error("Composition metadata does not match the frozen shot");
    }
    await renderMedia({
      serveUrl, composition, puppeteerInstance: browser, outputLocation: output, overwrite: false,
      codec: "h264", pixelFormat: "yuv420p", colorSpace: "bt709", muted: true,
      concurrency: 2, timeoutInMilliseconds: 30_000, logLevel: "warn",
      onProgress: ({ renderedFrames }) => {
        if (renderedFrames === timing.duration_frames) console.log(`Remotion ${id}: ${renderedFrames} frames rendered`);
      },
    });
    if (stills) {
      await mkdir(resolve(directory, "checks"));
      for (const frame of keyFrames) {
        await renderStill({
          serveUrl, composition, puppeteerInstance: browser, frame, imageFormat: "png",
          output: resolve(directory, "checks", `composition-${frame}.png`), overwrite: false,
        });
      }
      await renderStill({
        serveUrl, composition, puppeteerInstance: browser, frame: 90, imageFormat: "png",
        output: resolve(directory, "checks", "composition-90-repeat.png"), overwrite: false,
      });
    }
    await decodeVideo(output);
    return output;
  } finally {
    await browser.close({ silent: true });
  }
}
