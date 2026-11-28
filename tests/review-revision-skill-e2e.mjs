// Optional live acceptance test: node tests/review-revision-skill-e2e.mjs
// Requires local FFmpeg/FFprobe with libx264 and the project's Bun install.
import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import {spawn,spawnSync,execFileSync} from "node:child_process";
fs.mkdirSync(resolve("work"), {recursive:true});
const dir=fs.mkdtempSync(resolve("work/ecc-revision-")), media=resolve(dir,"media");
fs.mkdirSync(media);
const port=process.env.DIRECTOR_SKILL_TEST_PORT || "18763";
const base=`http://127.0.0.1:${port}`;const env={...process.env,DIRECTOR_URL:base,DIRECTOR_PORT:port,DIRECTOR_DELIVERABLES_DIR:media,DIRECTOR_DATA_DIR:resolve(dir,"data")};
const svc=spawn(process.env.DIRECTOR_TEST_BUN || resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{env,stdio:"ignore"});
const invoke=(args)=>spawnSync(process.execPath,["scripts/review-revision.mjs",...args],{env,encoding:"utf8",timeout:30000});
const path=file=>resolve(media,file);
const ff=(...args)=>execFileSync(process.env.DIRECTOR_FFMPEG || "ffmpeg",["-v","error","-nostdin",...args]);
const videoBase=["-threads","2","-filter_threads","1","-c:v","libx264","-pix_fmt","yuv420p","-preset","ultrafast"];
try{
  for(let i=0;i<50;i++){if(await fetch(base+"/api/health").then(x=>x.ok).catch(()=>false))break;if(i===49)throw Error("service offline");await new Promise(r=>setTimeout(r,100))}
  ff("-f","lavfi","-i","testsrc2=size=320x180:rate=30:duration=1","-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=1",...videoBase,"-c:a","aac",path("A.mp4"));
  ff("-i",path("A.mp4"),"-vf","eq=brightness=0.06",...videoBase,"-c:a","copy",path("Good.mp4"));
  ff("-i",path("A.mp4"),"-vf","eq=brightness=0.06,fps=60",...videoBase,"-an",path("Bad.mp4"));
  ff("-i",path("Good.mp4"),"-itsoffset","0.08","-i",path("A.mp4"),"-map","0:v:0","-map","1:a:0","-c","copy",path("Shift.mp4"));
  ff("-i",path("A.mp4"),"-vf","eq=brightness=-0.12",...videoBase,"-c:a","copy",path("Latest.mp4"));
  const call=async (action,args={})=>{const j=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());if(!j.ok)throw Error(action+":"+j.error);return j.data};
  const {id:p}=await call("createProject",{name:"审片返工技能试验",goal:"固定时钟与音轨",script:"测试"});
  await call("upsertScene",{project_id:p,title:"镜头",slug:"shot",dur_frames:30,intent:"测试亮度",
    style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
  const fixture=async ()=>{
    const {id:r}=await call("createRun",{project_id:p,title:"同素材同批注"});
    await call("claimRun",{id:r,claimed_by:"验收对照"});await call("startRun",{id:r});
    const batch=async (label,file,extra={})=>call("addRunBatch",{run_id:r,outputs:[{label,ref:"deliverables/"+file}],covers:["shot"],...extra});
    const A=await batch("原片","A.mp4",{full_timeline:true});
    const {id:n}=await call("createAnnotation",{project_id:p,run_id:r,batch_id:A.batch_id,output_label:"原片",kind:"change",
      address:"shot",anchor:{frame:15,x:.5,y:.5,output_ref:"deliverables/A.mp4",media_time:.5},
      text:"只提亮画面，保持时长、帧率、尺寸和原音轨"});
    const B=await batch("稍后上传的比较片","Latest.mp4");
    return {r,n,A,B,batch};
  };
  const bare=await fixture();
  await bare.batch("有意注入的坏返工","Bad.mp4",{responds_to:[bare.n],response_versions:{[bare.n]:1}});
  const bareStatus=(await call("listAnnotations",{run_id:bare.r})).annotations.find(a=>a.id===bare.n).status;
  assert.equal(bareStatus,"addressed");
  const skill=await fixture(), lock=resolve(dir,"plan.json");
  // Use the existing registry path, not a second badge or capability table.
  execFileSync(process.execPath,["scripts/register-capabilities.mjs","director-revision-check"],{env});
  await call("planRunSteps",{run_id:skill.r,steps:[{key:"verify",title:"审片验收"}]});
  await call("updateRunStep",{run_id:skill.r,key:"verify",status:"running",note:"运行本地脚本"});
  const prepared=invoke(["prepare",String(skill.r),String(skill.n),lock]);
  assert.equal(prepared.status,0,prepared.stderr);
  const plan=JSON.parse(prepared.stdout);
  assert.equal(plan.source_ref,"deliverables/A.mp4");assert.equal(plan.previous_batch_id,skill.B.batch_id);
  const failed=invoke(["verify",lock,"deliverables/Bad.mp4","deliverables/bad-evidence.json"]);
  assert.equal(failed.status,1,failed.stderr);
  assert.equal(JSON.parse(failed.stdout).batch_args,null);
  const failedChecks=JSON.parse(fs.readFileSync(path("bad-evidence.json"),"utf8")).checks;
  assert.equal(failedChecks[1].result,"fail");assert.equal(failedChecks[2].result,"fail");
  const pending=(await call("listAnnotations",{run_id:skill.r})).annotations.find(a=>a.id===skill.n);
  assert.equal(pending.status,"open");
  const shift=invoke(["verify",lock,"deliverables/Shift.mp4","deliverables/shift-evidence.json"]);
  assert.equal(shift.status,1,shift.stderr);
  assert.match(JSON.parse(fs.readFileSync(path("shift-evidence.json"),"utf8")).checks[2].note,/起点偏移/);
  const good=invoke(["verify",lock,"deliverables/Good.mp4","deliverables/good-evidence.json"]);
  assert.equal(good.status,0,good.stderr);
  const {batch_args}=JSON.parse(good.stdout);
  assert.equal(batch_args.checks[2].result,"pass");assert.equal(batch_args.checks[3].result,"manual");
  const receipt=await call("addRunBatch",batch_args);
  await call("updateRunStep",{run_id:skill.r,key:"verify",status:"completed",note:"技术证据通过，画面留给人工",evidence:"deliverables/good-evidence.json",usage:[{slug:"director-revision-check",kind:"skill"}]});
  const run=(await call("listRuns",{run_id:skill.r})).runs[0];
  assert.equal(run.steps[0].usage[0].slug,"director-revision-check");
  assert.equal(run.batches.at(-1).id,receipt.batch_id);
  assert.deepEqual(run.batches.at(-1).checks.map(x=>x.result),["pass","pass","pass","manual"]);
  const stale=await fixture(), lock2=resolve(dir,"stale.json");
  assert.equal(invoke(["prepare",String(stale.r),String(stale.n),lock2]).status,0);
  await call("updateAnnotationRequirement",{id:stale.n,text:"新版要求",expected_req_version:1});
  const staleResult=invoke(["verify",lock2,"deliverables/Good.mp4","deliverables/stale-report.json"]);
  assert.equal(staleResult.status,1);assert.match(staleResult.stderr,/版本已变/);
  assert.equal(fs.existsSync(path("stale-report.json")),false);
  console.log(JSON.stringify({baseline:bareStatus,skill_reject:failedChecks.map(x=>[x.check,x.result]),wrong_source_rejected_as_default:plan.source_ref,
    good:run.batches.at(-1).checks.map(x=>[x.check,x.result]),usage:run.steps[0].usage[0].name,audio_relative_shift:"blocked",stale:"blocked",fixture:dir},null,2));
} finally {svc.kill()}
