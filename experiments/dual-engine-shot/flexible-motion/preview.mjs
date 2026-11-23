import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { appRoot, createSequence, encodePreview, frameName, probeVideo, shot } from "../render-tools.mjs";
import { chapters, keyPoses, readRibbonParameters } from "./recipe.mjs";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { settings: { type: "string" } } });
const [scene] = positionals;
if (positionals.length !== 1 || !Object.hasOwn(chapters, scene) || values.settings && scene !== "ribbon") throw new Error("Usage: preview.mjs <jelly|tentacle|ribbon> [--settings ribbon.json]");
const ribbon = await readRibbonParameters(values.settings);
const work = resolve(appRoot, "../../work");
await mkdir(work, { recursive: true });
const directory = await mkdtemp(resolve(work, `motion-preview-${scene}-`));
await mkdir(resolve(directory, "public"));
await mkdir(resolve(directory, "source"));
await copyFile(resolve(dirname(fileURLToPath(import.meta.url)), "scene.mjs"), resolve(directory, "source/scene.mjs"));
const start = chapters[scene];
const frames = Array.from({ length: 90 }, (_, i) => start + i);
const samples = keyPoses[scene];
await createSequence(directory, { timing: { ...shot, width: 960, height: 540 }, frameNumbers: frames,
  samples, sceneFile: "scene.mjs", drawFunction: "drawFlexibleFrame", sceneProps: { ribbon } });
const clip = resolve(directory, "preview-loop.mp4");
await encodePreview(directory, start, frames.length, clip);
const stream = await probeVideo(clip);
if (stream.width !== 960 || stream.height !== 540 || Number(stream.nb_read_frames) !== 90 || Number(stream.duration) !== 3) throw new Error("预览媒体规格不符");
console.log(JSON.stringify({ scene, clip, keyframes: samples.map(frame => ({ frame, path: resolve(directory, "public", frameName(frame)) })), ribbon }));
