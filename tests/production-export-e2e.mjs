// Run with Node and the project's FFmpeg/FFprobe, no browser or live project needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile, access, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { assertIndependentSceneExport } from "../shared/scene-export.mjs";
import { probeStreams, runFfmpeg, verifyVideoOutput } from "../scripts/lib/video-output.mjs";

const exec = promisify(execFile);
const root = new URL("..", import.meta.url);
const work = await mkdtemp(join(tmpdir(), "director-export-e2e-"));
const scenes = [{id:"opening",dur:30},{id:"body",dur:30},{id:"ending",dur:30}];
const pack = { fps:30, scenes };
const run = { id:1, status:"running", batches:[], task_pack_json:"" };
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const { action, args } = JSON.parse(Buffer.concat(chunks).toString());
  assert.deepEqual([req.url, action, args], ["/actions","listRuns",{run_id:1}]);
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify({ok:true,data:{runs:[{...run,task_pack_json:JSON.stringify(pack)}]}}));
});
const transition = (id, duration_ms, name = id) => ({scene_id:"body",resource:{id,duration_ms,name}});
const output = name => join(work,name);
const noFile = name => assert.rejects(access(output(name)), {code:"ENOENT"});
const digest = async name => createHash("sha256").update(await readFile(output(name))).digest("hex");
const item = async name => ({ref:"deliverables/"+name,sha256:await digest(name)});
const ff = args => runFfmpeg(["-nostdin","-v","error","-xerror",...args]);
const raw = ["-c:v","libx264","-threads:v","1","-pix_fmt","yuv420p"];
const expected = {width:64,height:64,frames:90,fps:30};
async function frameHashes(name) {
  const { stdout } = await ff(["-i",output(name),"-map","0:v:0","-fps_mode","passthrough","-f","framemd5","-"]);
  return stdout.split(/\r?\n/).filter(line => /^[0-9]/.test(line)).map(line => line.split(",").at(-1).trim());
}
try {
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  async function cli(script, spec) {
    const path = output("spec.json");
    await writeFile(path,JSON.stringify(spec));
    const {stdout} = await exec(process.execPath, ["scripts/"+script+".mjs",path], {
      cwd:root, timeout:30_000, env:{...process.env,DIRECTOR_URL:"http://127.0.0.1:"+server.address().port,DIRECTOR_DELIVERABLES_DIR:work},
    });
    return JSON.parse(stdout);
  }

  const preview={run_id:1,entry:"missing.jsx",composition:"Test",output:"trial.mp4",preview_range:{start:5,end:11}};
  await assert.rejects(cli("export-composition",{...preview,publish:true}),/试演区间不可发布/);
  await assert.rejects(cli("export-composition",{...preview,scene_id:"body"}),/同时指定单镜/);
  await assert.rejects(cli("export-composition",{...preview,fps:24}),/原帧率/);
  await assert.rejects(cli("export-composition",{...preview,preview_range:{start:22,end:91}}),/冻结时间轴内/);
  await assert.rejects(cli("export-composition",{...preview,preview_range:{start:12,end:12}}),/冻结时间轴内/);
  await noFile("trial.mp4");

  // Both incoming and outgoing boundaries are checked; unrelated scenes remain independent.
  scenes[0].transition_to_next = transition("dissolve",420,"交叉溶解");
  assert.throws(() => assertIndependentSceneExport(scenes,"opening"), /交叉溶解/);
  assert.throws(() => assertIndependentSceneExport(scenes,"body"), /交叉溶解/);
  assert.doesNotThrow(() => assertIndependentSceneExport(scenes,"ending"));
  const rejected = {run_id:1,clips:{},output:"deliverables/rejected.mp4"};
  await assert.rejects(cli("assemble-scenes",rejected), /opening → body.*交叉溶解/);
  await assert.rejects(cli("export-composition", {run_id:1,entry:"missing.jsx",composition:"Test",output:"rejected.mp4",scene_id:"body"}), /交叉溶解/);
  await noFile("rejected.mp4");
  scenes[0].transition_to_next = transition("match-cut",0);
  await assert.rejects(cli("assemble-scenes",rejected), /match-cut/);
  scenes[0].transition_to_next = {...transition("hard-cut",0),scene_id:"ending"};
  await assert.rejects(cli("assemble-scenes",rejected), /opening → body/);

  // Actual independently encoded clips, a true hard cut, and a checked audio reuse.
  scenes[0].transition_to_next = transition("hard-cut",0);
  const clips = {};
  for (const [i,name] of ["opening","body","ending"].entries()) {
    await ff(["-f","lavfi","-i",`color=${["red","green","blue"][i]}:s=64x64:r=30`,
      "-frames:v","30",...raw,output(name+".mp4")]);
    clips[name] = await item(name+".mp4");
  }
  const spec = {run_id:1,clips,output:"deliverables/joined.mp4"};
  const joined = await cli("assemble-scenes", spec);
  assert.deepEqual([joined.media.width,joined.media.height,joined.media.frames,joined.media.fps,joined.media.start_seconds],[64,64,90,30,0]);
  assert.equal(joined.original_audio_preserved,false);
  assert.equal(await digest("joined.mp4"),joined.sha256);
  const frozenFrames = (await Promise.all(scenes.map(scene => frameHashes(scene.id+".mp4")))).flat();
  assert.equal(frozenFrames.length,90);
  assert.deepEqual(await frameHashes("joined.mp4"),frozenFrames);
  const silent = await item("joined.mp4");
  run.batches = [{outputs:[silent]}];
  const withSound = {...spec,output:"deliverables/with-sound.mp4"};
  await assert.rejects(cli("assemble-scenes",{...withSound,original_audio_from:silent}),/原片没有音轨/);
  await noFile("with-sound.mp4");

  await ff(["-i",output("joined.mp4"),"-f","lavfi","-i","sine=frequency=880:sample_rate=48000:duration=3",
    "-map","0:v","-map","1:a","-c:v","copy","-c:a","aac",output("old-sound.mp4")]);
  const original = await item("old-sound.mp4");
  run.batches[0].outputs.push(original);
  const remuxed = await cli("assemble-scenes",{...withSound,original_audio_from:original});
  assert.equal(remuxed.original_audio_preserved,true);
  assert.equal((await probeStreams(output("with-sound.mp4"))).streams.length,2);
  assert.deepEqual(await frameHashes("with-sound.mp4"),frozenFrames);
  await assert.rejects(cli("assemble-scenes", {...spec,output:"deliverables/stale.mp4",clips:{...clips,body:{...clips.body,sha256:"0".repeat(64)}}}), /片段内容已变/);
  await noFile("stale.mp4");

  // The mixing receipt belongs to exact audio-source video bytes, not the latest step status.
  const k1="a".repeat(64), k2="b".repeat(64);
  const publisher={key:"motion",status:"completed",motion_contacts:{timing_key:k1,points:[{frame:42}]}};
  const foley={key:"foley",status:"completed",motion_step_key:"motion",contact_input_key:k1};
  run.steps=[publisher,foley];
  const reuse=(ref,output)=>cli("assemble-scenes",{...spec,original_audio_from:ref,output:"deliverables/"+output});
  await assert.rejects(reuse(original,"unverified.mp4"),/未登记可核验/);
  await noFile("unverified.mp4");
  run.batches[0].contact_audio={...original,timings:[{goal_key:"foley",timing_key:k1}]};
  const same=await reuse(original,"camera.mp4");
  assert.deepEqual(same.contact_audio,{...await item("camera.mp4"),timings:[{goal_key:"foley",timing_key:k1}]});
  publisher.motion_contacts={timing_key:k2,points:[{frame:54}]};
  await assert.rejects(reuse(original,"stale-audio.mp4"),/已过期/);
  await noFile("stale-audio.mp4");
  foley.contact_input_key=k2; // corrected goal, but the v1 movie hasn't changed
  await assert.rejects(reuse(original,"still-old.mp4"),/已过期/);
  await noFile("still-old.mp4");
  await ff(["-i",output("joined.mp4"),"-f","lavfi","-i","sine=frequency=660:sample_rate=48000:duration=3",
    "-map","0:v:0","-map","1:a:0","-c:v","copy","-c:a","aac",output("new-sound.mp4")]);
  const corrected = await item("new-sound.mp4");
  run.batches.push({outputs:[corrected],contact_audio:{...corrected,timings:[{goal_key:"foley",timing_key:k2}]}});
  const current = await reuse(corrected,"current-audio.mp4");
  assert.equal(current.original_audio_preserved,true);
  assert.deepEqual(await frameHashes("current-audio.mp4"),frozenFrames);

  // Only the changed middle clip is sent; the two untouched clips come from the exact old batch.
  run.batches.push({id:"batch-assembly",outputs:[await item("current-audio.mp4")],
    scene_assemblies:[current.scene_assembly],contact_audio:current.contact_audio});
  await ff(["-f","lavfi","-i","color=yellow:s=64x64:r=30","-frames:v","30",...raw,output("new-body.mp4")]);
  const replacement={run_id:1,base:{batch_id:"batch-assembly",ref:"deliverables/current-audio.mp4"},
    replace:{body:await item("new-body.mp4")},output:"deliverables/replaced.mp4"};
  const replaced=await cli("assemble-scenes",replacement);
  assert.deepEqual(replaced.scene_assembly.shots.map(s=>[s.scene_id,s.reused]),[["opening",true],["body",false],["ending",true]]);
  assert.equal(replaced.original_audio_preserved,true);
  assert.deepEqual(await frameHashes("replaced.mp4"),[...frozenFrames.slice(0,30),...await frameHashes("new-body.mp4"),...frozenFrames.slice(60)]);
  assert.deepEqual(JSON.parse(await readFile(output("replaced.mp4.scenes.json"),"utf8")),replaced.scene_assembly);
  await assert.rejects(cli("assemble-scenes",{...replacement,output:"deliverables/bad-replace.mp4",replace:{unrelated:await item("new-body.mp4")}}),/不在底稿/);
  await noFile("bad-replace.mp4");
  await assert.rejects(cli("assemble-scenes",{...replacement,output:"deliverables/wrong-source.mp4",base:{batch_id:"batch-assembly",ref:"deliverables/replaced.mp4"}}),/不属于/);
  await noFile("wrong-source.mp4");
  publisher.motion_contacts={timing_key:k1,points:[{frame:42}]};foley.contact_input_key=k1;
  await assert.rejects(cli("assemble-scenes",{...replacement,output:"deliverables/stale-replace.mp4"}),/落点已过期/);
  await noFile("stale-replace.mp4");
  const mute=await cli("assemble-scenes",{...replacement,output:"deliverables/mute-replace.mp4",audio:"omit"});
  assert.equal(mute.scene_assembly.has_audio,false);

  const media = await verifyVideoOutput(output("with-sound.mp4"),expected);
  assert.equal(media.frames,expected.frames);
  await assert.rejects(verifyVideoOutput(output("with-sound.mp4"),{...expected,frames:89}), /实际 .*90 帧/);
  await ff(["-f","lavfi","-i","sine=frequency=440:duration=0.2","-c:a","aac",output("audio-only.mp4")]);
  await assert.rejects(verifyVideoOutput(output("audio-only.mp4")),/无法核实视频/);
  // Truncate media payload but leave a readable front-loaded MP4 header.
  await ff(["-i",output("with-sound.mp4"),"-c","copy","-movflags","+faststart",output("front.mp4")]);
  const bytes = await readFile(output("front.mp4"));
  await writeFile(output("broken.mp4"),bytes.subarray(0,Math.floor(bytes.length * 0.75)));
  assert.equal((await probeStreams(output("broken.mp4"))).streams[0].width,64);
  await assert.rejects(verifyVideoOutput(output("broken.mp4")),/ffmpeg 无法验证视频/);
  console.log("PASS: transition refusal, exact hard-cut assembly, stale clip, audio retention, decoded frame count, stale contact receipts and damaged media");
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(work,{recursive:true,force:true});
}
