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
 const proof=cli(...cmd,"--before",ids[0],"--after",ids[1],"--scene","bees");
 assert.equal(proof.right,2);
 const file=join(dir,"lesson.json");
 writeFileSync(file,JSON.stringify({proof:proof.manifest,rule:"蜂群传递对照探针",reason:"接收动作",exception:"抽象表达",check:"核对去向",triggers:["蜂群传递"]}));
 const result=cli(...cmd,"--lesson",file);
 assert.equal(result.status,"candidate");
 assert.equal(cli(...cmd,"--lesson",file).existing,result.id);
 const second=await call("createProject",{goal:"蜂群传递",script:"另一个项目"});
 const hits=await call("searchLessons",{query:"蜂群传递对照探针"});
 assert.ok(JSON.stringify(hits).includes("蜂群传递对照探针"));
 const next=await call("createRun",{project_id:second.id,scene_skip_reason:"未绑定分镜"});
 const run=(await call("listRuns",{run_id:next.id})).runs[0];
 assert.deepEqual(run.checks,[]);
 assert.ok(!run.task_pack_json.includes("蜂群传递对照探针"));
 appendFileSync(join(out,"green.mp4"),"change");
 assert.throws(()=>cli(...cmd,"--lesson",file),/媒体已更换/);
 console.log("PASS comparison, candidate dedup, independent project, stale media");
}finally{if(server.exitCode===null){const done=once(server,"close");server.kill();await done;}}
