import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { directorCall } from "../../../scripts/lib/director-api.mjs";
import { artifactFile, fileRecord, validateArtifact } from "../../../shared/visual-artifact.mjs";
import {
  appRoot, createSequence, extractFrame, fixtureRoot, frameName, probeVideo, renderShot, shot,
  verifyOpaqueSequence, versions,
} from "../render-tools.mjs";
import { legacySceneHash, readRibbonParameters } from "./recipe.mjs";

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  requirements: { type: "string" }, settings: { type: "string" }, "scene-source": { type: "string" }, "full-render": { type: "boolean" },
} });
const runId = Number(positionals[0]);
const requirementList = values.requirements;
const revisedSource = values["scene-source"];
const isRevision = /^\d+:\d+(,\d+:\d+)*$/.test(requirementList ?? "");
if (!Number.isSafeInteger(runId) || runId < 1 || positionals.length !== 1 ||
    requirementList && !isRevision || (isRevision && !values.settings && !revisedSource) || revisedSource && values.settings || revisedSource && !isRevision) {
  throw new Error("Usage: render.mjs <run-id> [--settings ribbon.json] [--requirements <id:version[,id:version]>] [--full-render] [--scene-source <edited scene.mjs>]");
}
const call = (action, args) => directorCall(action, args, process.env.DIRECTOR_URL);
const deliveries = resolve(appRoot, process.env.DIRECTOR_DELIVERABLES_DIR ?? "deliverables");
const { runs } = await call("listRuns", { run_id: runId });
const run = runs[0];
const pack = JSON.parse(run?.task_pack_json ?? "{}");
const sceneIds = ["jelly", "tentacle", "ribbon"];
if (run?.id !== runId || run.status !== "running" || pack.fps !== 30 || pack.scenes?.length !== 3 ||
    !sceneIds.every((id, index) => pack.scenes[index].id === id && pack.scenes[index].dur === 90)) {
  throw new Error("Expected a running flexible motion execution with three 90-frame scenes at 30 fps");
}
const timing = { ...shot, duration_frames: 270 };
const samples = [12, 29, 46, 104, 130, 165, 186, 206, 239, 264];
const requireVersions = isRevision ? Object.fromEntries(requirementList.split(",").map(item => {
  const [id, version] = item.split(":").map(Number);
  if (![id, version].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error("批注编号和要求版本必须为正整数");
  return [String(id), version];
})) : null;
const revision = isRevision ? await call("getRunRevisionPlan", { run_id: runId, annotation_ids: Object.keys(requireVersions).map(Number) }) : null;
if (revision && Object.entries(requireVersions).some(([id, version]) => revision.response_versions[id] !== version)) throw new Error("批注已改版，请阅读当前要求再修订源码");
if (revision?.unmapped_annotation_ids.length) throw new Error("部分批注无法定位到冻结场景，请先核对返工范围");
if (revision && (!revision.scenes.length || revision.fps !== 30 || revision.total_frames !== timing.duration_frames)) throw new Error("返工范围与样片时间轴不一致");
const previousBatch = revision?.source_batch;
const previousRef = previousBatch?.outputs.find(output => /^deliverables\/flexible-run-[0-9]+-[a-f0-9]{8}\/flexible-motion\.mp4$/.test(output.ref))?.ref;
if (revision && !previousRef) throw new Error("批注未指向同一个可复用的柔性动画原片，请恢复或分开处理");
if (revision && previousBatch.id !== run.batches.at(-1)?.id) throw new Error("批注原片不是最新批次；不能用旧版帧覆盖较新修改，请先核对并重新定底稿");
const previousDirectory = previousRef ? resolve(deliveries, previousRef.split("/")[1]) : null;
const previousFrames = previousDirectory ? await validateArtifact(previousDirectory,
  JSON.parse(await readFile(resolve(previousDirectory, "frames.json"), "utf8")), { expected: timing }) : null;
if (previousFrames && previousFrames.kind !== "image_sequence") throw new Error("上一批没有可复用的 PNG 帧序列");
const stockScene = resolve(fixtureRoot, "flexible-motion/scene.mjs");
const stockHash = (await fileRecord(fixtureRoot, "flexible-motion/scene.mjs")).sha256;
const previousHash = previousFrames?.dependencies.find(item => item.path === "source/scene.mjs")?.sha256;
if (revision && values.settings && previousHash !== stockHash && previousHash !== legacySceneHash) {
  throw new Error("上一版场景使用了其他源码。请以该批的场景源码为基础修改并全量重渲。");
}
if (revision && values.settings && (revision.scenes.length !== 1 || revision.scenes[0].id !== "ribbon")) {
  throw new Error("丝带参数仅能回应已定位到丝带的批注");
}
const previousRecipeRef = previousFrames?.dependencies.find(item => item.path === "source/ribbon.json");
const previousRibbon = previousRecipeRef ? await readRibbonParameters(await artifactFile(previousDirectory, previousRecipeRef.path)) : undefined;
const ribbon = await readRibbonParameters(values.settings, previousRibbon);
if (revision && values.settings && JSON.stringify(ribbon) === JSON.stringify(await readRibbonParameters(undefined, previousRibbon))) throw new Error("丝带的参数未变化");
const compatibleProducer = previousFrames?.producer.name === "Three.js" && previousFrames.producer.version === versions.three;
const scoped = !!revision && !!values.settings && compatibleProducer && !values["full-render"];
const selectedFrame = frame => !revision || revision.scenes.some(scene => frame >= scene.start_frame && frame < scene.end_frame);
const renderFrame = frame => !scoped || selectedFrame(frame);
const reuseFrames = new Map();
if (previousFrames) {
  for (const asset of previousFrames.asset_refs) {
    if (!renderFrame(asset.frame)) reuseFrames.set(asset.frame, await artifactFile(previousDirectory, asset.path));
  }
}
const revisionPrefix = revision ? `rev-${createHash("sha256").update(JSON.stringify(revision.response_versions)).digest("hex").slice(0, 12)}-` : "";
const stepKey = key => `${revisionPrefix}${key}`;
if (revision && !run.steps.some(step => step.key === stepKey("design"))) {
  await call("planRunSteps", { run_id: runId, append: true, steps: [
    { key: stepKey("design"), title: "核对场景返工范围", tool: "导演台 / Codex" },
    { key: stepKey("frames"), title: "重渲受影响场景", tool: "Three.js / FFmpeg" },
    { key: stepKey("compose"), title: "合成并验证修订成片", tool: "Remotion / FFprobe" },
    { key: stepKey("review"), title: "交付批注回应并核对审片", tool: "导演台 / Playwright" },
  ] });
}
const folder = `flexible-run-${runId}-${randomUUID().slice(0, 8)}`;
const ref = file => `deliverables/${folder}/${file}`;
const directory = resolve(deliveries, folder);
const writeJson = (file, data) => writeFile(resolve(directory, file), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
const designSource = ["source/scene.mjs", "source/composition.jsx", "source/package-lock.json", "source/ribbon.json"];
const update = (key, status, note, evidence, progress) => call("updateRunStep", {
  run_id: runId, key: stepKey(key), status, note, ...(evidence ? { evidence: ref(evidence) } : {}), ...(progress ? { progress } : {}),
});

async function goal(key, started, finished, evidence, perform) {
  await update(key, "running", started);
  try {
    await perform();
    await update(key, "completed", finished, evidence);
  } catch (error) {
    await update(key, "failed", error.message.slice(0, 1900)).catch(console.error);
    throw error;
  }
}

async function saveArtifact(id, kind, producer, assets, dependencies) {
  const artifact = await validateArtifact(directory, {
    ...timing, schema_version: "0.1", artifact_id: `${folder}-${id}`, revision: 1, kind, producer,
    entrypoint: assets[0].path, asset_refs: assets, alpha_mode: "opaque",
    color_space: kind === "video" ? "bt709" : "srgb", coordinate_space: "image-pixels-top-left",
    render_mode: "baked", validation_status: "pending",
    dependencies: await Promise.all(dependencies.map(file => fileRecord(directory, file))),
  }, { expected: timing, probeVideo });
  await writeJson(`${id}.json`, artifact);
  return artifact;
}

await mkdir(directory);
console.log(`Delivery directory: ${directory}`);
const revisionNames = revision?.scenes.map(scene => scene.title).join("、");
await goal("design", revision ? `按当前要求版本核对返工场景：${revisionNames}。` : "按经验 #9 固定三段各 90 帧的形变、机位和明暗，保存场景与合成源码。",
  revision ? `已冻结返工范围与修订源码，复用其余 ${reuseFrames.size} 帧。` : "已编排果冻的体积保持和阻尼回弹、固定根部的触手弯曲、丝带的波形传递与带面扭转。", "source/scene.mjs", async () => {
    await mkdir(resolve(directory, "source"));
    await mkdir(resolve(directory, "public"));
    await Promise.all([
      copyFile(revisedSource ? resolve(revisedSource) : stockScene, resolve(directory, "source/scene.mjs")),
      copyFile(previousDirectory ? resolve(previousDirectory, "source/composition.jsx") : resolve(fixtureRoot, "flexible-motion/composition.jsx"), resolve(directory, "source/composition.jsx")),
      copyFile(previousDirectory ? resolve(previousDirectory, "source/package-lock.json") : resolve(fixtureRoot, "package-lock.json"), resolve(directory, "source/package-lock.json")),
    ]);
    await writeJson("source/ribbon.json", ribbon);
    if (revision) await writeJson("revision.json", { previous_batch_id: previousBatch.id, scene_ranges: revision.scenes,
      render_scope: scoped ? "affected-scenes" : "full-timeline", reused_frames: reuseFrames.size,
      response_versions: revision.response_versions, review_key: stepKey("review"), compose_key: stepKey("compose") });
  });

const newSamples = samples.filter(renderFrame);
const frameNote = scoped ? `Three.js 重渲 ${revisionNames}，复用经核验的其他场景帧。` : "Three.js 在 Edge 中按整数帧输出 270 张 PNG，并反向复渲染代表帧。";
await goal("frames", frameNote,
  `270 张 PNG 已校验，其中新渲染 ${270 - reuseFrames.size} 帧、复用 ${reuseFrames.size} 帧。${newSamples.length} 张关键帧重复渲染的像素一致。`, "frame-verification.json", async () => {
    const began = performance.now();
    const repeatability = await createSequence(directory, { timing, reuseFrames, samples: newSamples, sceneFile: "scene.mjs", drawFunction: "drawFlexibleFrame",
      sceneProps: { ribbon }, reuseSamples: [29, 130].filter(frame => reuseFrames.has(frame)),
      onFrameProgress: (done, total) => update("frames", "running", frameNote, undefined, { done, total, unit: "帧" }),
    });
    const renderMs = Math.round(performance.now() - began);
    const assets = await Promise.all(Array.from({ length: timing.duration_frames }, async (_, frame) => ({
      ...await fileRecord(directory, `public/${frameName(frame)}`), frame,
    })));
    if (previousFrames) {
      for (const asset of assets) {
        if (!renderFrame(asset.frame) && asset.sha256 !== previousFrames.asset_refs[asset.frame]?.sha256) throw new Error(`复用帧 ${asset.frame} 内容发生变化`);
      }
      for (const scene of revision.scenes) {
        if (!assets.slice(scene.start_frame, scene.end_frame).some(asset => asset.sha256 !== previousFrames.asset_refs[asset.frame]?.sha256)) {
          throw new Error(`场景「${scene.title}」重渲后所有帧均无变化`);
        }
      }
    }
    const sequence = await saveArtifact("frames", "image_sequence", { name: "Three.js", version: versions.three }, assets, designSource);
    await writeJson("frame-verification.json", { ...repeatability, render_ms: renderMs, alpha: await verifyOpaqueSequence(directory, sequence),
      ...(previousFrames ? { source_artifact: previousFrames.artifact_id } : {}), ...(scoped ? { reused_frames_sha256_verified: true } : {}) });
  });

await goal("compose", "Remotion 在 0、3、6 秒切换三段画面和中文字幕，导出 9 秒 H.264 MP4。",
  "成片已完整解码，实测 1920×1080、30 fps、270 帧、9 秒，已提取各段成片画面供审阅核对。", "media-verification.json", async () => {
    const video = await renderShot(directory, "flexible-motion", { timing, compositionId: "FlexibleMotion" });
    const asset = await fileRecord(directory, "flexible-motion.mp4");
    const artifact = await saveArtifact("video", "video", { name: "Remotion", version: versions.remotion },
      [asset], [...designSource, "frames.json", "frame-verification.json"]);
    await mkdir(resolve(directory, "checks"));
    for (const frame of samples) await extractFrame(video, frame, resolve(directory, "checks", `frame-${frame}.png`));
    await writeJson("media-verification.json", {
      artifact: artifact.artifact_id, full_decode: "passed", video: asset, media: await probeVideo(video),
      samples: samples.map(frame => ({ frame, time: frame / 30, path: `checks/frame-${frame}.png` })),
    });
  });
console.log(JSON.stringify({ directory, runId, video: ref("flexible-motion.mp4") }));
