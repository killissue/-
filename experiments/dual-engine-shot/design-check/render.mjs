import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { directorCall as call } from "../../../scripts/lib/director-api.mjs";
import { artifactFile, fileRecord } from "../../../shared/visual-artifact.mjs";
import { appRoot, extractFrame, fixtureRoot, frameName, probeVideo, renderShot, shot, versions } from "../render-tools.mjs";

const runId = Number(process.argv[2]);
assert.ok(Number.isSafeInteger(runId) && runId > 0, "Pass the design review run ID");
const { runs: [run] } = await call("listRuns", { run_id: runId });
assert.ok(run?.status === "running" && ["art", "technical", "editorial", "review"].every(key => run.steps.some(step => step.key === key)));
const snapshot = JSON.parse(run.task_pack_json);
const ribbon = snapshot.scenes.find(scene => scene.id === "ribbon");
assert.equal(snapshot.fps, 30);
assert.equal(ribbon?.dur, 90);

const basis = resolve(appRoot, "deliverables/flexible-run-10-a6059eb5");
const original = JSON.parse(await readFile(resolve(basis, "frames.json"), "utf8"));
assert.equal(original.kind, "image_sequence");
assert.deepEqual(original.timebase, shot.timebase);
assert.deepEqual([original.width, original.height], [shot.width, shot.height]);
const folder = `design-check-run-${runId}-${randomUUID().slice(0, 8)}`;
const directory = resolve(appRoot, "deliverables", folder);
const ref = file => `deliverables/${folder}/${file}`;
const write = (file, data) => writeFile(resolve(directory, file), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
const timing = { ...shot, duration_frames: ribbon.dur };
const update = (key, status, note, evidence) => call("updateRunStep", { run_id: runId, key, status, note, ...(evidence ? { evidence: ref(evidence) } : {}) });

async function stage(key, description, perform, result, evidence) {
  await update(key, "running", description);
  try {
    await perform();
    await update(key, "completed", result, evidence);
  } catch (error) {
    await update(key, "failed", error.message.slice(0, 1900)).catch(console.error);
    throw error;
  }
}

await mkdir(directory);
console.log(JSON.stringify({ directory }));
await stage("art", "锁定同一组原始帧，制定技术演示和品牌片头两套版式。",
  async () => {
    await mkdir(resolve(directory, "source"));
    await mkdir(resolve(directory, "public/frames"), { recursive: true });
    await mkdir(resolve(directory, "checks"));
    await copyFile(resolve(fixtureRoot, "design-check/composition.jsx"), resolve(directory, "source/composition.jsx"));
    await copyFile(resolve(fixtureRoot, "package-lock.json"), resolve(directory, "source/package-lock.json"));
    const frames = [];
    for (let frame = 0; frame < timing.duration_frames; frame++) {
      const source = original.asset_refs[180 + frame];
      assert.equal(source.frame, 180 + frame);
      const path = `public/${frameName(frame)}`;
      await copyFile(await artifactFile(basis, source.path), resolve(directory, path));
      const out = await fileRecord(directory, path);
      assert.equal(out.sha256, source.sha256, `Source frame ${source.frame} did not match its original hash`);
      frames.push({ frame, source_frame: source.frame, ...out });
    }
    await write("design-brief.json", {
      source_run: 10, source_artifact: original.artifact_id, ...timing, audio: "silent",
      goal: "同一段丝带动作，分别让观众看懂运动方式和感受品牌画面。",
      choices: [
        { version: "A", purpose: "解释运动", style: "深色画面、粗体、波峰与翻转短句、时间读数", focus: "丝带的连续运动" },
        { version: "B", purpose: "建立片头气质", style: "暖纸色、宋体、非对称画框，借鉴 Atelier Zero 的纸色与留白", focus: "丝带的轮廓和材质" },
      ],
      criteria: ["标题与主体在缩小审片时均可识别", "两版同帧使用相同的原始姿态", "色彩、构图和文字层级支持各自的表达目标"],
      frames,
    });
    await call("recordRunDecision", { run_id: runId, key: "art", decision: { source: "ai",
      choice: "以技术演示和品牌片头检验同一素材的两种视觉表达。",
      reason: "固定 Three.js 原始帧、3 秒和 30 fps，便于同帧检查排版、色彩和阅读顺序。", lesson_ids: [9, 7],
      next: "制作两版后在执行单中同帧对照。" } });
  }, "已冻结第 180–269 帧的源素材、两套设计方向与观察标准。", "design-brief.json");

const variants = [
  { key: "technical", compositionId: "TechnicalDemo", label: "A · 技术演示" },
  { key: "editorial", compositionId: "EditorialOpening", label: "B · 品牌片头" },
];
for (const { key, compositionId, label } of variants) {
  const verification = `${key}-verification.json`;
  await stage(key, `用 Remotion 合成${label}，再用 FFmpeg 校验并抽查开头、中段和末帧。`, async () => {
    const video = await renderShot(directory, key, { timing, compositionId });
    const media = await probeVideo(video);
    assert.deepEqual([media.codec_name, media.height, media.width, media.avg_frame_rate, Number(media.nb_read_frames), Number(media.duration)], ["h264", 1080, 1920, "30/1", 90, 3]);
    const sampleFrames = [0, 45, 89];
    for (const frame of sampleFrames) await extractFrame(video, frame, resolve(directory, "checks", `${key}-${frame}.png`));
    await write(verification, { label, producer: { name: "Remotion", version: versions.remotion }, full_decode: true,
      output: await fileRecord(directory, `${key}.mp4`), common_source: await fileRecord(directory, "design-brief.json"),
      fps: 30, duration_seconds: 3, frame_count: 90, media, sample_frames: sampleFrames });
  }, `${label}已导出 1080p30、3 秒的 MP4，完整解码通过。`, verification);
}
console.log(JSON.stringify({ directory, folder, runId, review: `http://127.0.0.1:18735/?module=runs&run=${runId}` }));
