import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, copyFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { mediaTool } from "../scripts/lib/video-output.mjs";

const root=resolve(import.meta.dir,"..");
const ff=(...args:string[])=>execFileSync(mediaTool("ffmpeg"),["-hide_banner","-loglevel","error","-y",...args]);
const hasFF=(()=>{try{ff("-version");return true;}catch{return false;}})();
test.skipIf(!hasFF)("news loop detects known failures, stops at limit, and only batches unchanged verified media",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"director-news-check-")), deliver=join(dir,"deliverables");
  mkdirSync(deliver);
  const old=process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR=deliver;
  const app=await createApplication(root,join(dir,"data"),false);
  try{
    const call=async(action:string,args:object)=>(await app.call(action,args)).data as any;
    const {id:project_id}=await call("createProject",{name:"新闻规格样片",goal:"验证四条",script:"测试"});
    await call("setProjectFps",{project_id,fps:24});
    for(const slug of ["before","after"])await call("upsertScene",{project_id,slug,title:slug,dur_frames:48,intent:"news",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    await expect(call("createRun",{project_id,self_check_profile:"news-v1"})).rejects.toThrow("调试");
    await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
    const start=async()=>{const {id:run_id}=await call("createRun",{project_id,self_check_profile:"news-v1"});
      await call("claimRun",{id:run_id,claimed_by:"qa"});await call("startRun",{id:run_id});return run_id as number;};
    const id=await start();
    const plan=await call("getRunExecutionPlan",{run_id:id});
    expect(plan.self_check.rules.map((r:{id:string})=>r.id)).toEqual(["C01/C09","T02","K05","S07–S09"]);
    expect(plan.self_check.status).toBe("awaiting");
    const wav=join(deliver,"master.wav");
    ff("-f","lavfi","-i","aevalsrc=0.28*sin(2*PI*997*t)*not(between(t\\,1.7\\,2.3)):s=48000:d=4","-c:a","pcm_s24le",wav);
    const encode=(name:string,frames:number,af:string)=>ff("-f","lavfi","-i","color=c=navy:s=160x240:r=24:d=4","-i",wav,
      "-filter:v","trim=end_frame="+frames,"-c:v","libx264","-threads","1","-af",af,"-c:a","aac","-b:a","112k",join(deliver,name));
    encode("good.mp4",96,"volume=1");encode("short.mp4",95,"volume=-8dB");encode("bad-cuts.mp4",96,"adelay=550:all=1,atrim=end=4");
    const ref=(f:string)=>"deliverables/"+f;
    const visual=(name:string,frames:number,clear:number)=>({
      video_sha256:createHash("sha256").update(readFileSync(join(deliver,name))).digest("hex"),
      ranges:[{first_frame:0,end_frame:frames,photo_clear_pixels:clear,subtitle_occluded:clear<15360}]});
    const check=(id:number,n:string,frames:number,clear:number)=>call("runSelfCheck",{run_id:id,video_ref:ref(n),wav_ref:ref("master.wav"),visual:visual(n,frames,clear)});
    const batch=(name:string)=>({run_id:id,full_timeline:true,outputs:[{label:"成片",ref:ref(name)}]});
    await expect(call("addRunBatch",batch("good.mp4"))).rejects.toThrow("通过回执");
    const bad=await check(id,"short.mp4",95,1000);
    expect(bad.status).toBe("revise");
    expect(bad.findings.filter((r:{result:string})=>r.result==="fail").map((r:{id:string})=>r.id)).toEqual(["K05","C01/C09","S07–S09"]);
    expect((await check(id,"short.mp4",95,1000)).round).toBe(1);
    const cut=await check(id,"bad-cuts.mp4",96,20000);
    expect(cut.findings.find((r:{id:string})=>r.id==="T02").result).toBe("fail");
    const stale=await call("runSelfCheck",{run_id:id,video_ref:ref("good.mp4"),wav_ref:ref("master.wav"),visual:visual("short.mp4",95,1000)});
    expect(stale.findings.find((r:{id:string})=>r.id==="C01/C09").result).toBe("missing");
    const good=await check(id,"good.mp4",96,20000);
    if(good.status!=="passed")throw Error(JSON.stringify(good.findings));
    expect(good.round).toBe(4);
    await expect(check(id,"short.mp4",95,16000)).rejects.toThrow("上限");
    copyFileSync(join(deliver,"good.mp4"),join(deliver,"saved.mp4"));
    appendFileSync(join(deliver,"good.mp4"),"detached");
    await expect(call("addRunBatch",batch("good.mp4"))).rejects.toThrow("通过回执");
    copyFileSync(join(deliver,"saved.mp4"),join(deliver,"good.mp4"));
    const accepted=await call("addRunBatch",batch("good.mp4"));
    expect(accepted.batch_id).toBe("batch-1");
    const {runs:[run]}=await call("listRuns",{run_id:id});
    expect(run.batches[0].checks.map((c:{check:string})=>c.check)).toContain("自检 · K05");
    expect(run.batches[0].accepted_at).toBeFalsy();
  }finally{
    app.reader.raw.close();app.raw.close();
    if(old===undefined)delete process.env.DIRECTOR_DELIVERABLES_DIR;else process.env.DIRECTOR_DELIVERABLES_DIR=old;
    releaseTestDatabaseHandles(); rmSync(dir,{recursive:true,force:true});
  }
},30000);
