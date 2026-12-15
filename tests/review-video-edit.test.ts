import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { localReviewMedia, renderReviewEdit, uploadReviewVideo } from "../server/src/review-video-edit";
import { projectReviewEditRange, reviewEditFrames, sliceReviewClips, spliceReviewClips } from "../shared/review-video-edit";
import { parseTimeline } from "../shared/review-timeline";
import { mediaTool, runFfmpeg } from "../scripts/lib/video-output.mjs";
import { sha256 } from "../scripts/review-revision.mjs";

const root = resolve(import.meta.dir, "..");

test("剪刀按帧生成首尾相接的区间", () => {
  expect(spliceReviewClips([{ start: 0, end: 60 }],{start:15,end:15})).toEqual([{ start: 0, end: 15 }, { start: 15, end: 60 }]);
  expect(spliceReviewClips([{ start: 0, end: 60 }],{start:60,end:60})).toEqual([{start:0,end:60}]);
  expect(reviewEditFrames(2.019, 30)).toBe(60);
});

test("选区按剪辑后的时间跨片段处理，保留各自的源视频入出点", () => {
  const clips = [{ id:"a", start:0, end:10 }, { id:"b", start:25, end:60 }];
  const range = { start:5, end:20 };
  expect(sliceReviewClips(clips,range)).toEqual([{ id:"a",start:5,end:10 },{ id:"b",start:25,end:35 }]);
  expect(spliceReviewClips(clips,range)).toEqual([{ id:"a",start:0,end:5 },{ id:"b",start:35,end:60 }]);
  expect(spliceReviewClips(clips,range,[{ id:"replacement",start:0,end:30 }])).toEqual([
    { id:"a",start:0,end:5 },{ id:"replacement",start:0,end:30 },{ id:"b",start:35,end:60 },
  ]);
  expect(spliceReviewClips(clips,{start:10,end:10})).toEqual(clips);
  expect(spliceReviewClips(clips,{start:0,end:45})).toEqual([]);
});

test("时间轴按素材入出点和草稿偏移定位场景及批次范围", () => {
  const clip = { start: 25, end: 60, offset: 10 };
  expect(projectReviewEditRange({ start: 0, end: 25 }, clip)).toBeNull();
  expect(projectReviewEditRange({ start: 12, end: 30 }, clip)).toEqual({ start: 10, end: 15 });
  expect(projectReviewEditRange({ start: 30, end: 90 }, clip)).toEqual({ start: 15, end: 45 });
  expect(projectReviewEditRange({ start: 45, end: 46 }, clip)).toEqual({ start: 30, end: 31 });
});

test("渲染裁剪和插入，补静音并原样保留原批次", async () => {
  const fixture = testDir("review-cut");
  const data = resolve(fixture, "data");
  const deliverables = resolve(fixture, "deliverables");
  await mkdir(deliverables, { recursive: true });
  const temp = process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR = deliverables;
  const app = await createApplication(root, data, false);
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
  const ctx = { call, data, deliverables, viz3d: resolve(fixture, "unused") };
  try {
    const baseFile=resolve(deliverables,"original.mp4");
    const insert=resolve(fixture,"insert.webm");
    await runFfmpeg(["-v","error","-f","lavfi","-i","testsrc2=s=160x90:r=30:d=2","-f","lavfi","-i","sine=d=2",
      "-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-shortest",baseFile]);
    await runFfmpeg(["-v","error","-f","lavfi","-i","nullsrc=s=96x96:r=24:d=1,geq=lum=32+7*N:cb=128:cr=128","-c:v","libvpx-vp9",insert]);
    const original=await readFile(baseFile);
    const p=(await call("createProject",{name:"剪辑验证",script:"",goal:""})) as { id:number };
    const source=(await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:p.id})) as { id:number };
    await call("claimRun",{id:source.id,claimed_by:"测试"});
    await call("startRun",{id:source.id});
    const ref="deliverables/original.mp4";
    const outputs=[{label:"测试原片",ref}];
    const batch=(await call("addRunBatch",{run_id:source.id,full_timeline:true,note:"测试",outputs})) as { id:string };
    const snapshot=await call("listRuns",{run_id:source.id}) as { runs:[{ batches:{id:string}[] }] };
    const originalBatch=batch.id ?? snapshot.runs[0].batches[0]!.id;
    const id=randomUUID();
    const bytes=await readFile(insert);
    const upload=async (offset:number, data:Buffer) => {
      const url=new URL(`http://127.0.0.1/api/review-video-upload?run_id=${source.id}&id=${id}&offset=${offset}&size=${bytes.length}`);
      return uploadReviewVideo(new Request(url,{method:"POST",body:new Uint8Array(data)}),url,ctx);
    };
    const half=Math.trunc(bytes.length/2);
    await expect(upload(1,bytes.subarray(0,half))).rejects.toThrow("位置不一致");
    expect(await upload(0,bytes.subarray(0,half))).toEqual({offset:half});
    expect(await upload(half,bytes.subarray(half))).toEqual({offset:bytes.length});
    const base={batch_id:originalBatch,ref};
    const media={kind:"asset" as const,...base};
    const request={edit_id:randomUUID(),run_id:source.id,base,fps:30,clips:[
      {source:media,start:0,end:15},
      {source:{kind:"upload" as const,id,name:"插入片段.webm",size:bytes.length},start:5,end:20},
      {source:media,start:30,end:60},
    ]};
    await expect(renderReviewEdit({...request,base:{...base,batch_id:"wrong"}},ctx)).rejects.toThrow("指定批次");
    const saved=await renderReviewEdit(request,ctx) as { run_id:number; ref:string };
    expect(saved.run_id).not.toBe(source.id);
    const luma=(path:string,width:number,height:number)=>{
      const decoded=Bun.spawnSync([mediaTool("ffmpeg"),"-v","error","-i",path,"-map","0:v:0",
        "-pix_fmt","yuv420p","-f","rawvideo","pipe:1"]);
      expect(decoded.exitCode).toBe(0);
      const pixels=width*height, stride=pixels*3/2, center=(height>>1)*width+(width>>1);
      return Array.from({length:decoded.stdout.length/stride},(_,i)=>decoded.stdout[i*stride+center]!);
    };
    const imported=luma(insert,96,96), rendered=luma(await localReviewMedia(saved.ref,ctx),160,90);
    // The old nearest-PTS filter showed the next source frame at these cuts.
    for(const frame of [6,11,16]) {
      const expected=imported[Math.floor(frame*24/30)]!;
      expect(Math.abs(rendered[15+frame-5]!-expected)).toBeLessThan(3);
    }

    expect(await renderReviewEdit(request,ctx)).toEqual(saved);
    const result=await call("listRuns",{run_id:saved.run_id}) as { runs:[{title:string;status:string;task_pack_json:string;batches:{id:string;outputs:unknown[]}[]}] };
    const [run]=result.runs;
    expect(run.status).toBe("done");
    expect(parseTimeline(run.task_pack_json).total).toBe(60);
    expect(JSON.parse(run.task_pack_json).review_edit.origin).toEqual({run_id:source.id,...base});
    expect(run.batches[0]!.outputs).toEqual([{label:"剪辑成片",ref:saved.ref}]);
    const savedBase = { batch_id: run.batches[0]!.id, ref: saved.ref };
    const next = await renderReviewEdit({
      edit_id: randomUUID(), run_id: saved.run_id, base: savedBase, fps: 30,
      clips: [{ source: { kind: "asset", ...savedBase }, start: 0, end: 30 }],
    }, ctx) as { run_id: number };
    const second = await call("listRuns", { run_id: next.run_id }) as { runs: [{ title: string; task_pack_json: string }] };
    expect(run.title.endsWith(" · 剪辑版")).toBe(true);
    expect(second.runs[0].title).toBe(run.title);
    expect(JSON.parse(second.runs[0].task_pack_json).review_edit.origin).toEqual({ run_id: saved.run_id, ...savedBase });
    expect(await call("listRuns",{run_id:source.id})).toEqual(snapshot);
    expect(await readFile(baseFile)).toEqual(original);
    expect(await readFile(await localReviewMedia(saved.ref,ctx))).not.toHaveLength(0);
  } finally {
    app.raw.close();
    if (temp===undefined) delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR=temp;
  }
}, 30000);

test("声音分轨另存保留原画面与场景，逐条登记音效试听", async () => {
  const fixture = testDir("review-audio-delivery");
  const data = resolve(fixture, "data");
  const deliverables = resolve(fixture, "deliverables");
  const id = randomUUID();
  const name = `review-edit-${id}`;
  const path = resolve(deliverables, name);
  await mkdir(path, { recursive: true });
  const env = process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR = deliverables;
  const app = await createApplication(root, data, false);
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
  const ctx = { call, data, deliverables, viz3d: resolve(fixture, "unused") };
  try {
    const sourcePath = resolve(deliverables, "original.mp4");
    await runFfmpeg(["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=30:d=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", sourcePath]);
    const sourceHash = await sha256(sourcePath);
    const tone = (seconds: string, file: string) => runFfmpeg(["-v", "error", "-f", "lavfi", "-i",
      `sine=frequency=712:sample_rate=48000:duration=${seconds}`, "-ac", "2", resolve(path, file)]);
    await Promise.all([tone("1", "full.wav"), tone("0.2", "click.wav")]);
    const project = await call("createProject", { name: "分轨验证", script: "", goal: "" }) as { id: number };
    const run = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id }) as { id: number };
    await call("claimRun", { id: run.id, claimed_by: "测试" });
    const base = { batch_id: "batch-1", ref: "deliverables/original.mp4" };
    await call("addRunBatch", { run_id: run.id, outputs: [{ label: "原片", ref: base.ref }], full_timeline: true });
    const asset_ref = `deliverables/${name}/cut.mp4`;
    const mix_ref = `deliverables/${name}/full.wav`;
    const preview_ref = `deliverables/${name}/click.wav`;
    const audio_timeline = { version: 1, asset_ref, fps: 30, media_start_frame: 0, media_frames: 30,
      tracks: [{ id: "effects", label: "动作音效", kind: "sfx",
        clips: [{ id: "click", label: "点击", start_frame: 9, end_frame: 15, preview_ref }] }] };
    const manifestPath = resolve(path, "audio-package.json");
    const manifest = { version: 1, source_sha256: sourceHash, mix_ref, audio_timeline,
      outputs: [{ label: "混音", ref: mix_ref }, { label: "点击", ref: preview_ref }] };
    const request = { edit_id: id, run_id: run.id, base, fps: 30, audio_only: true,
      clips: [{ source: { kind: "asset", ...base }, start: 0, end: 30 }] };
    await writeFile(manifestPath, JSON.stringify({ ...manifest, outputs: manifest.outputs.slice(0, 1) }));
    await expect(renderReviewEdit(request, ctx)).rejects.toThrow("试听文件不一致");
    await writeFile(manifestPath, JSON.stringify(manifest));
    const result = await renderReviewEdit(request, ctx) as { run_id: number; ref: string };
    expect(result.ref).toBe(asset_ref);
    expect(await renderReviewEdit(request, ctx)).toEqual(result);
    const { runs } = await call("listRuns", { run_id: result.run_id }) as {
      runs: { task_pack_json: string; batches: { outputs: { ref: string }[]; audio_timeline: unknown }[] }[];
    };
    expect(runs[0]!.batches[0]!.audio_timeline).toEqual(audio_timeline);
    expect(runs[0]!.batches[0]!.outputs.map(item => item.ref)).toEqual([asset_ref, mix_ref, preview_ref]);
    expect(JSON.parse(runs[0]!.task_pack_json).review_edit.origin).toEqual({ run_id: run.id, ...base });
    expect(await sha256(sourcePath)).toBe(sourceHash);
  } finally {
    app.reader.raw.close();
    app.raw.close();
    if (env === undefined) delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR = env;
  }
}, 30000);

test("迁移和恢复备份只缩短旧剪辑单的重复后缀", async () => {
  const folder = testDir("review-titles");
  const app = await createApplication(root, folder, false);
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
  try {
    const project = await call("createProject", { name: "剪辑名称", script: "", goal: "" }) as { id: number };
    const base = "片头 · 剪辑版讨论";
    const expected = base + " · 剪辑版";
    const repeated = base + " · 剪辑版".repeat(9);
    const manual = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id, title: repeated }) as { id: number };
    const edit = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id, title: repeated }) as { id: number };
    const snapshot = JSON.stringify({ title: repeated, review_edit: { id: randomUUID(), origin: { run_id: manual.id } } });
    app.raw.query("UPDATE runs SET task_pack_json=? WHERE id=?").run(snapshot, edit.id);
    const backup = await call("exportAll", { include_logs: false }) as { json: string };
    const read = app.raw.query("SELECT title, task_pack_json FROM runs WHERE id=?");
    const original = read.get(manual.id);
    const migration = await readFile(resolve(root, "drizzle/0038_normalize_review_edit_titles.sql"), "utf8");

    app.raw.exec(migration);
    app.raw.exec(migration);
    expect(read.get(edit.id)).toEqual({ title: expected, task_pack_json: snapshot });
    expect(read.get(manual.id)).toEqual(original);

    await call("importAll", backup);
    expect(read.get(edit.id)).toEqual({ title: expected, task_pack_json: snapshot });
    expect(read.get(manual.id)).toEqual(original);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
