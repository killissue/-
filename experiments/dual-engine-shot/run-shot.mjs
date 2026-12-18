import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { directorCall } from "../../scripts/lib/director-api.mjs";
import { artifactFile, fileRecord, validateArtifact } from "../../shared/visual-artifact.mjs";
import {
  appRoot, createSequence, decodeVideo, extractFrame, fixtureRoot, frameName, keyFrames,
  pixelHash, probeVideo, renderShot, shot, verifyOpaqueSequence, versions,
} from "./render-tools.mjs";

const sourceFiles = ["composition.jsx", "orbit-scene.mjs", "package.json", "package-lock.json"];
const sourceRefs = sourceFiles.map(file => `source/${file}`);
const writeJson = (directory, file, value) =>
  writeFile(resolve(directory, file), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const readJson = async (directory, file) => JSON.parse(await readFile(await artifactFile(directory, file), "utf8"));
const rootDeliveries = resolve(appRoot, "deliverables");

async function makeArtifact(directory, id, producer, kind, assets, dependencies) {
  const isVideo = kind === "video";
  const declaration = {
    schema_version: "0.1", artifact_id: `${basename(directory)}-${id}`, revision: 1, kind, producer,
    entrypoint: assets[0].path, asset_refs: assets, dependencies: await Promise.all(dependencies.map(ref => fileRecord(directory, ref))),
    ...shot, alpha_mode: "opaque", color_space: isVideo ? "bt709" : "srgb",
    coordinate_space: "image-pixels-top-left", render_mode: "baked", validation_status: "pending",
  };
  const artifact = await validateArtifact(directory, declaration, { expected: shot, probeVideo });
  await writeJson(directory, `${id}.json`, artifact);
  return artifact;
}

async function chooseRoute(directory, sequenceManifest = "orbit-frames.json") {
  const baseline = await validateArtifact(directory, await readJson(directory, "orbit-baseline.json"), { expected: shot, probeVideo });
  try {
    const sequence = await validateArtifact(directory, await readJson(directory, sequenceManifest), { expected: shot });
    const alpha_check = await verifyOpaqueSequence(directory, sequence);
    return {
      selected_plan: "three-plus-remotion", selection_reason: "Validated 150-frame Three.js input meets the requested 3D and timing constraints.",
      sequence_artifact: sequence.artifact_id, fallback_artifact: baseline.artifact_id, alpha_check,
    };
  } catch (error) {
    return { selected_plan: "remotion-baseline", selection_reason: error.message, fallback_artifact: baseline.artifact_id, degraded: true };
  }
}

async function run(runId) {
  const { runs } = await directorCall("listRuns", { run_id: runId });
  const current = runs[0];
  const pack = JSON.parse(current?.task_pack_json ?? "{}");
  const scene = pack.scenes?.find(scene => scene.id === "orbit");
  if (!current || current.id !== runId || current.status !== "running" || pack.fps !== 30 ||
      pack.scenes?.length !== 1 || scene?.dur !== 150 ||
      !["protocol", "baseline", "three", "assembly", "review"].every(key => current.steps.some(step => step.key === key))) {
    throw new Error("Expected a running Orbit fixture with one frozen 150-frame scene at 30 fps and the five declared goals");
  }
  await mkdir(rootDeliveries, { recursive: true });
  if (await realpath(rootDeliveries) !== rootDeliveries) throw new Error("Deliverables must be a local directory");
  const dirName = `orbit-run-${runId}-${randomUUID().slice(0, 8)}`;
  const directory = resolve(rootDeliveries, dirName);
  const ref = file => `deliverables/${dirName}/${file}`;
  const update = (key, status, note, evidence) =>
    directorCall("updateRunStep", { run_id: runId, key, status, note, ...(evidence ? { evidence } : {}) });
  const log = [];
  async function goal(key, note, perform, done, evidence) {
    await update(key, "running", note);
    const began = new Date().toISOString();
    const start = performance.now();
    try {
      const value = await perform();
      log.push({ key, started_at: began, elapsed_ms: Math.round(performance.now() - start), result: "completed" });
      await update(key, "completed", done, evidence);
      return value;
    } catch (error) {
      log.push({ key, started_at: began, elapsed_ms: Math.round(performance.now() - start), result: "failed", reason: error.message });
      await update(key, "failed", error.message.slice(0, 1900)).catch(console.error);
      throw error;
    }
  }
  const register = (note, outputs) => directorCall("addRunBatch", {
    run_id: runId, covers: ["orbit"], note,
    outputs: outputs.map(([label, path]) => ({ label, ref: ref(path) })),
  });

  await mkdir(directory);
  console.log(`Attempt directory: ${directory}`);
  let assemblyStarted = null;
  try {
    await goal("protocol", "归档本次源文件与版本锁，准备严格校验。采用经验 #5 和 #7。",
      async () => {
        await mkdir(resolve(directory, "public"));
        await mkdir(resolve(directory, "source"));
        await Promise.all(sourceFiles.map(file => copyFile(resolve(fixtureRoot, file), resolve(directory, "source", file))));
      }, "已保存源文件及依赖锁。新产物按路径、哈希、帧率、尺寸和媒体探测结果校验。", ref("source/package-lock.json"));
    await goal("baseline", "使用 Remotion 单独渲染回退样片，并用 FFmpeg 完整解码。",
      async () => {
        await renderShot(directory, "baseline");
        await makeArtifact(directory, "orbit-baseline", { name: "Remotion", version: versions.remotion },
          "video", [await fileRecord(directory, "baseline.mp4")], sourceRefs);
        await register("单工具回退基线。已完整解码并核对 150 帧、30 fps 和 BT.709。", [
          ["单工具回退基线", "baseline.mp4"], ["基线产物协议", "orbit-baseline.json"],
        ]);
      }, "Remotion 基线已导出、解码并登记为可审阅批次。", ref("baseline.mp4"));

    await goal("three", "Three.js 以整数帧驱动球体，在 Edge 软件渲染环境中逐帧导出。",
      async () => {
        const evidence = await createSequence(directory);
        await writeJson(directory, "three-repeatability.json", evidence);
        const frames = await Promise.all(Array.from({ length: 150 }, async (_, frame) =>
          ({ ...await fileRecord(directory, `public/${frameName(frame)}`), frame })));
        await makeArtifact(directory, "orbit-frames", { name: "Three.js", version: versions.three },
          "image_sequence", frames, [...sourceRefs, "three-repeatability.json"]);
      }, "已验证 150 张 PNG 及四个关键帧的反序复渲染结果，解码像素完全一致。", ref("three-repeatability.json")).catch(error => {
        console.error("Three.js stage failed. Checking the verified fallback:", error.message);
      });

    await update("assembly", "running", "核对帧序列与时间基准，记录可选路线后进行合成。");
    assemblyStarted = Date.now();
    const decision = await chooseRoute(directory);
    const injected = await chooseRoute(directory, "missing-sequence.json");
    if (injected.selected_plan !== "remotion-baseline") throw new Error("Fallback did not activate for absent input");
    let report;
    if (decision.selected_plan === "three-plus-remotion") {
      await renderShot(directory, "dual", { stills: true });
      const final = await makeArtifact(directory, "orbit-dual", { name: "Remotion", version: versions.remotion },
        "video", [await fileRecord(directory, "dual.mp4")], [...sourceRefs, "orbit-frames.json"]);
      const still = await pixelHash(resolve(directory, "checks/composition-90.png"));
      const repeated = await pixelHash(resolve(directory, "checks/composition-90-repeat.png"));
      if (still !== repeated) throw new Error("Remotion frame 90 did not reproduce");
      const samples = [];
      for (const frame of keyFrames) {
        const stillRef = `checks/export-${frame}.png`;
        await extractFrame(resolve(directory, "dual.mp4"), frame, resolve(directory, stillRef));
        samples.push({ frame, t_seconds: frame / 30, image: await fileRecord(directory, stillRef),
          decoded_rgb24_sha256: await pixelHash(resolve(directory, stillRef)) });
      }
      report = { full_decode: "passed", media: await probeVideo(resolve(directory, "dual.mp4")),
        source_repeats: await readJson(directory, "three-repeatability.json"),
        remotion_repeat_frame_90_rgb24_sha256: still, samples,
        artifact: final.artifact_id, file_sha256: final.asset_refs[0].sha256 };
      await writeJson(directory, "media-verification.json", report);
    }
    await writeJson(directory, "decision.json", {
      schema_version: "0.1", task_id: runId, required_capabilities: ["frame-indexed 3D", "timed caption", "reviewable MP4"],
      hard_constraints: shot, ...decision,
      candidate_tools: [
        { name: "Three.js", version: versions.three, availability: report ? "verified for this shot" : "sequence validation failed",
          quality_score: null, evidence_ids: report ? ["orbit-frames.json", "three-repeatability.json"] : [] },
        { name: "Remotion", version: versions.remotion, availability: "verified baseline",
          quality_score: null, evidence_ids: ["orbit-baseline.json"] },
      ],
      fallback_test: injected, measured_steps: log,
    });
    if (!report) {
      throw new Error("Dual-engine production failed. Verified baseline is available in this run.");
    }
    await register("Three.js 产帧、Remotion 加字幕。已完整解码，保留中间帧、决策记录和验证证据。", [
      ["轨道 · 双工具版", "dual.mp4"], ["成片产物协议", "orbit-dual.json"],
      ["三维序列协议", "orbit-frames.json"], ["选型与回退记录", "decision.json"],
      ["解码、时间轴和复现检查", "media-verification.json"], ["源文件及依赖锁", "source/package-lock.json"],
    ]);
    await update("assembly", "completed", "双工具成片已登记。缺少三维序列时已验证选择回退基线。", ref("decision.json"));
    log.push({ key: "assembly", started_at: new Date(assemblyStarted).toISOString(),
      elapsed_ms: Date.now() - assemblyStarted, result: "completed" });
    assemblyStarted = null;
    console.log(JSON.stringify({ runId, directory, video: ref("dual.mp4"), verification: ref("media-verification.json") }));
  } catch (error) {
    if (assemblyStarted !== null) {
      log.push({ key: "assembly", started_at: new Date(assemblyStarted).toISOString(),
        elapsed_ms: Date.now() - assemblyStarted, result: "failed", reason: error.message });
      await update("assembly", "failed", `合成失败，单工具基线可审阅。 ${error.message}`.slice(0, 1900),
        ref("execution-log.json")).catch(console.error);
    }
    throw error;
  } finally {
    await writeJson(directory, "execution-log.json", log);
  }
}

const input = process.argv[2];
if (input === "--verify" && process.argv.length === 4) {
  const path = await realpath(process.argv[3]);
  const directory = dirname(path);
  const declaration = await readJson(directory, basename(path));
  const result = await validateArtifact(directory, declaration, { probeVideo });
  if (result.kind === "video") {
    if (result.dependencies.some(ref => ref.path === "orbit-frames.json")) {
      const sequence = await validateArtifact(directory, await readJson(directory, "orbit-frames.json"), { expected: result });
      await verifyOpaqueSequence(directory, sequence);
    }
    await decodeVideo(await artifactFile(directory, result.entrypoint));
  } else {
    await verifyOpaqueSequence(directory, result);
  }
  console.log(JSON.stringify({ artifact_id: result.artifact_id, status: result.validation_status }));
} else if (process.argv.length === 3 && /^[1-9][0-9]*$/.test(input ?? "") && Number.isSafeInteger(Number(input))) {
  await run(Number(input));
} else {
  throw new Error("Usage: node experiments/dual-engine-shot/run-shot.mjs <run-id> | --verify <manifest.json>");
}
