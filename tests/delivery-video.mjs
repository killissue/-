// Run from the repository root with Bun. FFmpeg measures this synthetic fixture only.
import assert from "node:assert/strict";
import {mediaTool} from "../scripts/lib/video-output.mjs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {execFileSync} from "node:child_process";
import {mkdirSync} from "node:fs";
import {resolve} from "node:path";
const out=resolve(testDir("delivery-test"),"deliverables");
mkdirSync(out,{recursive:true});process.env.DIRECTOR_DELIVERABLES_DIR=out;
const app=await createApplication(process.cwd(),testDir("delivery-video"),false);
const call=async (key,args)=>(await app.call(key,args)).data;
try{
const sheet=await call("createCreativePathShell",{board:{name:"交接复测",cards:[{id:"image",title:"画面计划",body:"灰度对照+彩色揭示",tone:"pale"},{id:"sound",title:"声音",body:"结尾留白 2 秒",tone:"sage"}],links:[{a:"image",b:"sound",kind:"related"}]}});
const project_id=sheet.project_id,p={project_id};
await call("startCreativePathProject",{...p,expected_version_id:sheet.version_id,brief_revision:sheet.brief_revision,goal:"展示色差",script:"先猜再揭示"});
const next=async()=>(await call("getCollaborationBoard",{...p,view:"next"})).nodes.map(n=>n.id);
assert.deepEqual(await next(),["idea-a","idea-b"]);
for(const id of ["idea-a","idea-b","direction","art","motion","sound","review","accept"]){
const {token}=await call("getCollaborationContext",{...p,node_id:id});
await call("changeCollaborationBoard",{...p,change:{kind:"submit",node_id:id,token,text:"交接探针"+id}});
}
assert.deepEqual(await next(),[]);
await call("setProjectFps",{project_id,fps:24});await call("upsertScene",{...p,slug:"reveal",title:"揭晓",intent:"比较两色",dur_frames:96});

const live=await call("getDeliveryBoard",p);
const {id:run_id}=await call("createRun",{...p,delivery:{version:live.plan.version,choices:[{id:"card-image",category:"required"}]}});
await call("claimRun",{id:run_id,claimed_by:"sandbox"});
await call("startRun",{id:run_id});
const ff=(...args)=>execFileSync(mediaTool("ffmpeg"),["-loglevel","error","-y",...args]);
for(const sec of [3,2]){
 const path=out+"/"+sec+".mp4";
 ff("-f","lavfi","-i","color=gray:s=320x180:r=24:d=2","-f","lavfi","-i","color=red:s=320x180:r=24:d=2","-f","lavfi","-i","sine=frequency=440:duration="+sec+":sample_rate=48000","-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]apad=whole_dur=4[a]","-map","[v]","-map","[a]","-pix_fmt","yuv420p","-c:v","libx264","-c:a","aac","-t","4",path);
 // Center chroma block, no whole-frame rescaling.
 const frame=at=>[...ff("-ss",String(at),"-i",path,"-frames:v","1","-vf","crop=2:2","-f","rawvideo","-pix_fmt","rgb24","pipe:1")].slice(0,3);
 const a=frame(1),b=frame(3);
 const color=Math.max(...a)-Math.min(...a)<4&&b[0]-b[1]>170;
 const pcm=ff("-i",path,"-vn","-ar","48000","-ac","1","-t","4","-f","s16le","pipe:1");
 // Trailing samples below -40 dBFS at 48 kHz, with 20 ms codec tolerance.
 let i=pcm.length/2-1;
 while(i>0&&Math.abs(pcm.readInt16LE(i*2))<328)i--;
 const tail=(pcm.length/2-i-1)/48000;
 const ref="deliverables/"+sec+".mp4",outputs=[{label:"测试样片",ref}];
 const {batch_id}=await call("addRunBatch",{run_id,outputs,full_timeline:true});
 const checks=[{check:"灰度对照+彩色揭示",result:color?"pass":"fail",note:JSON.stringify([a,b]),evidence:ref},{check:"结尾留白 2 秒",result:tail>=1.98?"pass":"fail",note:tail+"s",evidence:ref}];
 await call("recordBatchChecks",{run_id,batch_id,checks});
 const score=await call("getDeliveryBoard",{...p,run_id});
 console.log({frames:[a,b],tail,results:score.run.checks.map(c=>c.status)});
 assert.deepEqual(score.run.checks.map(c=>c.status),["pass",sec===3?"fail":"pass"]);
 const complete=()=>call("completeRun",{id:run_id,outputs,summary:"样片验证",
   check_results:checks.map(({evidence,...check})=>check)});
 if(sec===3)await assert.rejects(complete,/检查未通过.*结尾留白/);
 else await complete();
}
console.log("PASS real clips: rejected 1s pause, accepted 2s pause");
}finally{app.reader.raw.close();app.raw.close()}
