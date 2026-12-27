import {spawn,execFileSync} from "node:child_process";
import {once} from "node:events";
import {resolve,join} from "node:path";
import {mkdirSync,writeFileSync,readFileSync,appendFileSync} from "node:fs";
import assert from "node:assert/strict";
import {testDir} from "../scripts/lib/test-work.mjs";
import {mediaTool} from "../scripts/lib/media-tools.mjs";
const dir=testDir("director-map"),out=join(dir,"deliverables"),url="http://127.0.0.1:18988";
mkdirSync(out);
const env={...process.env,DIRECTOR_URL:url,DIRECTOR_PORT:"18988",DIRECTOR_DATA_DIR:dir,DIRECTOR_DELIVERABLES_DIR:out};
const server=spawn(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun",["runtime/server.ts"],{env,stdio:"ignore"});
try{
 let ready=false;
 for(let i=0;i<80;i++){
  if((await fetch(url+"/api/health").then(r=>r.json()).catch(()=>null))?.pid===server.pid){ready=true;break;}
  await new Promise(r=>setTimeout(r,150));
 }
 assert.ok(ready);
 const call=async(action,args)=>{
  const r=await fetch(url+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
  if(!r.ok)throw Error(r.error);
  return r.data;
 };
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,["scripts/scene-review.mjs",...args],{env,encoding:"utf8",stdio:"pipe"}));
 const {id:project_id}=await call("createProject",{goal:"蜂群传递",fps:30,script:"信息如何传递"});
 await call("upsertScene",{project_id,slug:"bees",title:"蜂群",intent:"表现协作",dur_frames:60});
 assert.equal(cli("--project",String(project_id))[0].seconds,2);
 const {id:run_id}=await call("createRun",{project_id});
 await call("claimRun",{id:run_id,claimed_by:"sandbox"});await call("startRun",{id:run_id});
 const ids=[];
 for(const c of ["red","green"]){
   execFileSync(mediaTool("ffmpeg"),["-v","error","-f","lavfi","-i","color=c="+c+":r=30:s=320x180:d=2","-c:v","libx264",join(out,c+".mp4")]);
   ids.push((await call("addRunBatch",{run_id,outputs:[{label:c,ref:"deliverables/"+c+".mp4"}],full_timeline:true})).batch_id);
 }
 const cmd=["--run",String(run_id)];
 const inspect=["--scene","bees","--preflight"];
 assert.equal(cli("--project",String(project_id),...inspect).beats[0].quote,"表现协作");
 assert.equal(cli(...cmd,...inspect).beats[0].quote,"表现协作");
 assert.throws(()=>cli(...cmd,...inspect,"--execute"),/只读/);
 assert.deepEqual(cli(...cmd,...inspect,"--handoffs").cuts,[]);
 assert.throws(()=>cli(...cmd,...inspect,"--handoffs","--execute"),/只读/);
 const track=join(dir,"track.json");
 const samples=[5,10].map((count,frame)=>({frame,scene:"bees",view:"wide",entities:[{id:"group",kind:"group",count}]}));
 writeFileSync(track,JSON.stringify({run:run_id,fps:30,samples}));
 const tracked=cli(...cmd,...inspect,"--handoffs","--memory",track);
 assert.deepEqual(tracked.visual.comparisons[0].review,["可见数量变化"]);
 assert.throws(()=>cli("--project",String(project_id),...inspect,"--handoffs","--memory",track),/执行单/);
 const scratch=join(dir,"anchors.json");
 const shape={id:"shape:x",kind:"object",position:[.1,.2]};
 const previewArgs=[...cmd,...inspect,"--handoffs","--memory",scratch,"--start","3","--view","front"];
 writeFileSync(scratch,JSON.stringify({run:run_id,fps:30,frames:[[shape],[shape]]}));
 assert.equal(cli(...previewArgs).visual.lastSeen[0].frame,4);
 for(const [run,fps] of [[run_id+1,30],[run_id,24]]){
   writeFileSync(scratch,JSON.stringify({run,fps,frames:[[shape]]}));
   assert.throws(()=>cli(...previewArgs),/执行单或帧率不符/);
 }
 const ideas=join(dir,"routes.json");
 writeFileSync(ideas,JSON.stringify({quote:"表现协作",routes:["分屏","长镜头"].map(name=>({name,concept:name,strength:"连续",risk:"太快",probe:"慢放"}))}));
 assert.equal(cli(...cmd,...inspect,"--line","1","--ideas",ideas).routes.length,2);
 assert.equal(cli("--project",String(project_id),...inspect,"--line","1","--ideas",ideas).selection,null);
 assert.throws(()=>cli(...cmd,...inspect,"--line","1","--ideas",ideas,"--execute"),/只读/);
 const proof=cli(...cmd,"--before",ids[0],"--after",ids[1],"--scene","bees");
 assert.equal(proof.right,2);
 const file=join(dir,"lesson.json");
 writeFileSync(file,JSON.stringify({proof:proof.manifest,rule:"蜂群传递对照探针",reason:"接收动作",exception:"抽象表达",check:"核对去向",triggers:["蜂群传递"]}));
 const result=cli(...cmd,"--lesson",file);
 assert.equal(result.status,"candidate");
 assert.equal(cli(...cmd,"--lesson",file).existing,result.id);
 const local=cli(...cmd,"--scene","bees","--before",ids[0],"--candidate",join(out,"green.mp4"),"--from","0","--to","2");
 const draft=join(dir,"local-lesson.json");
 writeFileSync(draft,JSON.stringify({proof:local.manifest,rule:"蜂群传递局部探针",reason:"试改对照",exception:"不需强调传递时",check:"看交接",triggers:["蜂群传递"]}));
 assert.throws(()=>cli(...cmd,"--lesson",draft));
 cli(...cmd,"--scene","bees","--decision",local.manifest,"--pick","original","--reason","保留原片节奏");
 const saved=cli(...cmd,"--lesson",draft);
 assert.equal(saved.status,"candidate");
 assert.equal(cli(...cmd,"--lesson",draft).existing,saved.id);
 const detail=(await call("getLesson",{id:saved.id})).lesson;
 assert.match(detail.why,/原版.*保留原片节奏/);
 assert.match(detail.why,/不适用情形/);
 const second=await call("createProject",{goal:"蜂群传递",script:"另一个项目"});
 const hits=await call("searchLessons",{query:"蜂群传递对照探针"});
 assert.ok(JSON.stringify(hits).includes("蜂群传递对照探针"));
 const lookup=await call("searchLessons",{query:"蜂群传递局部探针",status:"candidate"});
 assert.ok(lookup.lessons.some(x=>x.id===saved.id));
 await call("upsertScene",{project_id:second.id,slug:"other",title:"蜂群传递",intent:"蜂群传递",dur_frames:60});
 const next=await call("createRun",{project_id:second.id});
 const run=(await call("listRuns",{run_id:next.id})).runs[0];
 assert.deepEqual(run.checks,[]);
 assert.ok(!run.task_pack_json.includes("蜂群传递对照探针"));
 assert.ok(!run.task_pack_json.includes("蜂群传递局部探针"));
 appendFileSync(join(out,"green.mp4"),"change");
 assert.throws(()=>cli(...cmd,"--lesson",draft),/媒体已变化/);
 assert.throws(()=>cli(...cmd,"--lesson",file),/媒体已更换/);
 console.log("PASS comparison, candidate dedup, independent project, stale media");
}finally{if(server.exitCode===null){const done=once(server,"close");server.kill();await done;}}
