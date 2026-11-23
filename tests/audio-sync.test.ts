import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { measureAudioAnchor } from "../scripts/audio-sync.mjs";
import { audioCueTiming, type AudioSyncReport } from "../shared/audio-sync";

test("audio landmarks distinguish a transient's onset, strongest point, and silence", () => {
  const track=new Float32Array(2400);
  track.fill(.012,480,720);
  track.fill(.1,720,960);
  track.fill(.32,960,1200);
  track.fill(.04,1200,1440);
  expect(measureAudioAnchor(track,48_000,"onset")).toBe(15);
  expect(measureAudioAnchor(track,48_000,"peak")).toBe(23);
  expect(measureAudioAnchor(new Float32Array(2400),48_000,"onset")).toBeNull();
});

test("sound reports are bound to one batch and survive check changes and backup import", async () => {
  const root=resolve(import.meta.dir,"..");
  const app=await createApplication(root,mkdtempSync(resolve(tmpdir(),"director-audio-sync-")),false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project_id}=await call<{id:number}>("createProject",{name:"声画检查",goal:"测试",script:"测试"});
    await call("setProjectFps",{project_id,fps:24});
    await call("upsertScene",{project_id,slug:"test",title:"声画",dur_frames:120,intent:"测试声画",
      style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    const {id:run_id}=await call<{id:number}>("createRun",{project_id});
    await call("claimRun",{id:run_id,claimed_by:"fixture"});
    const report:AudioSyncReport={version:1,asset_ref:"deliverables/sync/version.mp4",evidence_ref:"deliverables/sync/check.json",
      fps:24,media_start_frame:0,media_frames:120,cues:[
        {id:"cue",label:"回弹",anchor:"onset",planned_frame:24,measured_ms:1083,preview_ref:"deliverables/sync/cue.wav"},
      ]};
    expect(audioCueTiming(report,report.cues[0]!)).toEqual({deltaFrames:2,deltaMs:83,measuredFrame:26});
    const outputs=[{label:"视频",ref:report.asset_ref},{label:"报告",ref:report.evidence_ref},{label:"试听",ref:report.cues[0]!.preview_ref}];
    const batch={run_id,full_timeline:true,audio_sync:report};
    await expect(call("addRunBatch",{...batch,outputs:outputs.slice(0,2)})).rejects.toThrow("同一交付批次");
    await expect(call("addRunBatch",{...batch,outputs,audio_sync:{...report,fps:30}})).rejects.toThrow("冻结时间轴");
    const {batch_id}=await call<{batch_id:string}>("addRunBatch",{...batch,outputs});
    await call("recordBatchChecks",{run_id,batch_id,checks:[{check:"音效",result:"pass",note:"两帧",evidence:report.evidence_ref}]});
    const saved=await call<{json:string}>("exportAll",{include_logs:false});
    await call("importAll",saved);
    const {runs}=await call<{runs:{batches:{audio_sync:AudioSyncReport}[]}[]}>("listRuns",{run_id});
    expect(runs[0]!.batches[0]!.audio_sync).toEqual(report);
  } finally {
    app.raw.close();
  }
});
