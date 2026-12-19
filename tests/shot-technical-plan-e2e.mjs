// Portable isolated HTTP/CLI regression; generated shot is a proof fixture, not polished film.
import assert from "node:assert/strict";
import { spawn, execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { testDir } from "../scripts/lib/test-work.mjs";
import { mediaTool } from "../scripts/lib/media-tools.mjs";

const root=resolve(import.meta.dirname,".."), tmp=testDir("shot-technical"), dir=join(tmp,"deliverables");
await mkdir(dir,{recursive:true});
const port=process.env.DIRECTOR_TEST_PORT??"18759", base="http://127.0.0.1:"+port;
const localEnv={...process.env,DIRECTOR_PORT:port,DIRECTOR_URL:base,DIRECTOR_DATA_DIR:join(tmp,"data"),DIRECTOR_DELIVERABLES_DIR:dir};
const service=spawn(resolve(root,"node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{cwd:root,env:localEnv,stdio:["ignore","pipe","pipe"]});
const exit=once(service,"exit");
let log="";for(const stream of [service.stdout,service.stderr])stream.on("data",buf=>log+=buf);
const raw=async(action,args)=>fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
const call=async(action,args)=>{const j=await raw(action,args);assert.equal(j.ok,true,action+": "+j.error);return j.data;};
const bad=async(action,args,re)=>{const j=await raw(action,args);assert.equal(j.ok,false,action);assert.match(j.error,re);};
const cli=async(action,args)=>JSON.parse((await promisify(execFile)(process.execPath,
  ["scripts/director.mjs","call",action,"--json",JSON.stringify(args)],{cwd:root,env:localEnv})).stdout);
const ref=n=>"deliverables/"+n;
const createVideo=(name,sec,contact)=>
  execFileSync(mediaTool("ffmpeg",root),["-v","error","-y","-f","lavfi","-i","color=c=181218:size=96x64:rate=24",
    "-f","lavfi","-i",`aevalsrc=if(between(t\\,${contact}\\,${contact+.11})\\,.15*sin(2100*PI*t)\\,0):s=48000`,
    "-vf",`drawbox=x=3:y=47:w=90:h=7:color=534c48:t=fill,drawbox=x=50:y=39:w=23:h=8:color=c54914:t=fill,drawbox=x=52:y=29:w=19:h=10:color=d8bf92:t=fill:enable='between(t,${contact},${contact+.2})',drawbox=x=73:y=35:w=7:h=2:color=ffbd34:t=fill:enable='between(t,${contact},${contact+.17})'`,
    "-t",String(sec),"-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",join(dir,name)]);
try {
 let health;
 for(let i=0;i<100;i++){health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(health?.pid===service.pid)break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(health?.pid,service.pid,log);
 const {id:project_id}=await call("createProject",{name:"落锤技术规划回归",goal:"落锤一刻后火星、撞击声",script:"落锤时火星与声音出现。"});
 await call("setProjectFps",{project_id,fps:24});
 await call("upsertScene",{project_id,slug:"forge",title:"锻打中景",intent:"落锤、火星、冲击声均在同一个接触点发生",dur_frames:96});
 const d=await call("getDesignSpace",{project_id});
 const nodes=["hammer","iron"].map(id=>({id,label:id,kind:"object"}));
 const edge={id:"in-front",kind:"in_front",from:"hammer",to:"iron",scope:{scene_id:"forge",start_frame:0,end_frame:96}};
 const graph={nodes,edges:[edge],script_version:d.script_version};
 const saved=await call("applyDesignSpace",{project_id,expected_revision:d.revision,actor:"ai",operation:{kind:"script_relation_graph",graph}});
 const {id:run_id}=await call("createRun",{project_id});
 const key="shot";
 const focus=()=>cli("getRunFocus",{run_id,scene_id:"forge"});
 const {render_relations:frozen}=await focus();
 assert.equal(frozen.relations[0].id,edge.id);
 await call("applyDesignSpace",{project_id,expected_revision:saved.revision,actor:"ai",
   operation:{kind:"script_relation_graph",graph:{...graph,edges:[{...edge,note:"改写图谱后旧执行单仍使用冻结数据"}]}}});
 const need=(key,effect,output,dimension="3d",inputs_from)=>({key,effect,output,dimension,mode:"authored",subject:key,
   outcome:"临时试样检查 "+key,...(inputs_from&&{inputs_from})});
 const needs=[need("contact","contact-motion","audio-cues"),need("sparks","spark-emission","mp4","3d",[{need:"contact",format:"audio-cues"}]),
   need("audio","audio-synthesis","audio-buffer","audio",[{need:"contact",format:"audio-cues"}])];
 const query={needs};
 await call("upsertCapability",JSON.parse(await readFile(join(root,"scripts/capabilities/tone-js.json"),"utf8")));
 const match=await call("matchCapabilityNeeds",query);
 const candidate=match.results[2].candidates.find(entry=>entry.slug==="tone-js");
 assert.equal(candidate.readiness,"waiting-upstream");
 const tone={need:"audio",slug:candidate.slug,version:candidate.version,route:candidate.contract.id,reason:"按接触时刻合成音频；运行前还应验本地安装"};
 const plan={script_version:d.script_version,graph:{revision:frozen.graph_revision,digest:frozen.digest,edges:[{id:edge.id,needs:["contact"]}]},
   decisions:[{need:"contact",route:"self-built",approach:"写入可重复的接触时刻"},
   {need:"sparks",route:"self-built",approach:"从接触点插入可见火星"},{need:"audio",route:"self-built",approach:"用 FFmpeg 从规定接触时刻合成临时夹具音频"}],
   probe:{start_frame:24,end_frame:72,needs:["contact","sparks","audio"],question:"落锤时同帧出现火星与撞击声？"}};
 const payload=(technical_plan,capability_plan={scene_id:"forge",query})=>({run_id,steps:[
   {key:"motion",title:"生成动作接触时刻"},{key:"foley",title:"对齐锤击声",motion_step_key:"motion"},
   {key,title:"验证锻打关键段",capability_plan,technical_plan},
 ]});
 await bad("planRunSteps",payload({...plan,script_version:d.script_version+1}),/文稿版本/);
 await bad("planRunSteps",payload({...plan,graph:{...plan.graph,digest:"0".repeat(64)}}),/冻结编导图谱版本/);
 await bad("planRunSteps",payload({...plan,graph:{...plan.graph,edges:[{id:"other",needs:["contact"]}]}}),/每条冻结图谱关系/);
 await bad("planRunSteps",payload({...plan,decisions:plan.decisions.slice(0,2)}),/每个能力需求/);
 await bad("planRunSteps",payload({...plan,probe:{...plan.probe,end_frame:97}}),/最长 3 秒/);
 await bad("planRunSteps",payload(plan,{scene_id:"unrelated",query}),/冻结计划/);
 await bad("planRunSteps",payload({...plan,decisions:[...plan.decisions.slice(0,2),{...plan.decisions[2],route:"registered"}]},
    {scene_id:"forge",choices:[tone],query:{needs:needs.map(x=>x.key==="audio"?{...x,inputs_from:undefined}:x)}}),/仍缺输入/);
 await cli("planRunSteps",payload(plan));
 let view=(await focus()).technical_planning.goals[0];
 assert.equal(view.plan.graph.digest,frozen.digest);
 assert.equal(view.bindings.every(x=>!x.provider_use_reported && !x.batch_evidence),true);
 await call("claimRun",{id:run_id,claimed_by:"technical-fixture"});
 await call("startRun",{id:run_id});
 const update=(key,status,more={})=>call("updateRunStep",{run_id,key,status,note:"隔离试样",...more});
 const contacts=(frame,source_revision)=>update("motion","completed",{motion_contacts:{scene_id:"forge",source_revision,points:[{id:"impact",frame}]}});
 const handoff=()=>call("getRunBrief",{run_id,contact_goal:"foley"});
 await update("motion","running");
 await contacts(48,"v1");
 let timing=(await handoff()).contact_handoff.input.timing_key;
 await update("foley","running",{contact_input_key:timing});
 await update("foley","completed",{contact_input_key:timing});
 await contacts(52,"v2");
 assert.equal((await handoff()).contact_handoff.state,"stale");
 await bad("updateRunStep",{run_id,key:"foley",status:"running",note:"不允许旧音轨启动",contact_input_key:timing},/已经更新/);
 timing=(await handoff()).contact_handoff.input.timing_key;
 await update("foley","running",{contact_input_key:timing});
 await update("foley","completed",{contact_input_key:timing});
 createVideo("short.mp4",1,.5);
 createVideo("probe.mp4",2,(52-24)/24);
 createVideo("probe-retry.mp4",2,(52-24)/24+.07);
 createVideo("final.mp4",4,52/24);
 const probe={run_id,key,ref:ref("probe.mp4")};
 await bad("recordRunTechnicalProbe",probe,/已开始/);
 await update(key,"running");
 await bad("recordRunTechnicalProbe",{...probe,ref:ref("short.mp4")},/时长/);
 const added=await cli("recordRunTechnicalProbe",probe);
 assert.equal(added.end_frame-added.start_frame,48);
 const media=await fetch(base+"/"+probe.ref,{headers:{range:"bytes=0-1023"}});
 assert.equal(media.status,206);
 assert.equal((await call("listRuns",{run_id})).runs[0].batches.length,0);
 await bad("planRunSteps",{run_id,append:true,steps:[{key:"follow",title:"不是正式交付，不能解锁返工"}]},/交付未就绪/);
 await bad("recordRunTechnicalProbe",probe,/保留版本/);
 const outputs=[{label:"正式验证试样",ref:ref("final.mp4")}];
 const final=await call("addRunBatch",{run_id,outputs,covers:["forge"]});
 const retry=await cli("recordRunTechnicalProbe",{...probe,ref:ref("probe-retry.mp4")});
 await update(key,"completed");
 assert.equal((await handoff()).latest_batch.id,final.batch_id);
 const persisted=(await call("listRuns",{run_id})).runs[0];
 assert.deepEqual(persisted.batches.map(batch=>batch.id),[final.batch_id]);
 assert.equal(persisted.steps.find(step=>step.key===key).technical_probes.length,2);
 view=(await focus()).technical_planning.goals[0];
 assert.equal(view.probe.digest,retry.digest);
 assert.notEqual(retry.digest,added.digest);
 const bytes=await readFile(join(dir,"probe-retry.mp4"));
 await writeFile(join(dir,"probe-retry.mp4"),await readFile(join(dir,"short.mp4")));
 await bad("acceptRunBatch",{run_id,batch_id:final.batch_id},/试拍时长/);
 await writeFile(join(dir,"probe-retry.mp4"),bytes);
 await bad("acceptRunBatch",{run_id,batch_id:final.batch_id},/缺少必需能力证据/);
 assert.equal(view.bindings.every(x=>!x.provider_use_reported&&!x.batch_evidence),true);
 const {id:plain}=await call("createProject",{name:"普通无图谱",goal:"记录平面时间轴",script:"纯平面。"});
 await call("upsertScene",{project_id:plain,slug:"plain",title:"普通镜头",intent:"显示标题",dur_frames:24});
 const {id:plainRun}=await call("createRun",{project_id:plain});
 await call("planRunSteps",{run_id:plainRun,steps:[{key:"legacy",title:"无需增加技术卡"}]});
 console.log("PASS: frozen storyboard/graph linkage, structured route/coverage/inputs/range rejection, contact timing invalidation, playable 48-frame video probe, no delivery side effects, proof cannot bypass production evidence, old flow remains optional.");
} finally {service.kill();await exit;}
