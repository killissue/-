// Create an isolated native project and real run, using the checked actual film.
// Do not use the installed skill's model receipt unless a model actually ran.
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {existsSync,mkdirSync,readFileSync,writeFileSync,copyFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {createApplication} from "../../runtime/application";
import {resolveTextAssistSkills} from "../../runtime/text-assist-skills";
import {compileStoryEventTrack} from "../../shared/story-event-track";
import {mediaTool} from "../../scripts/lib/media-tools.mjs";
const root=resolve(import.meta.dir,"../.."),out=resolve(root,process.argv[2]??"work/rule-adventure");
const data=join(out,"native-project"),deliver=join(out,"native-deliverables");
if(existsSync(data)||existsSync(deliver))throw Error("必须使用新的隔离证据目录");
const video=join(out,"render/scene.mp4"),report=JSON.parse(readFileSync(join(out,"render/report.json"),"utf8"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const raw=JSON.parse(readFileSync(join(import.meta.dir,"event-track.json"),"utf8")),c=compileStoryEventTrack(raw);
if(report.scene!=="rule-adventure"||report.drawn_frames!==c.totalFrames||report.media?.frames!==c.totalFrames||report.media?.fps!==24||report.media?.width!==1280||report.media?.height!==720||report.checks?.codec!=="h264"||report.checks?.tracks?.[0]?.codec!=="aac")throw Error("原生渲染回执不符");
const f=spawnSync(mediaTool("ffmpeg"),["-v","error","-i",video,"-f","null","-"],{encoding:"utf8"});
if(f.status!==0)throw Error("实际影片无法完整解码："+f.stderr);
mkdirSync(deliver,{recursive:true});
const app=await createApplication(root,data,true,{deliverablesDir:deliver});
const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
try{
 const {capabilities}=await call("listCapabilities",{query:"rule-adventure-draft"});
 const [skill]=(await resolveTextAssistSkills(["rule-adventure-draft"],capabilities,join(data,"optional-skills"),root))!;
 if(skill?.source!=="installed")throw Error("未读到实际文稿技能");
 const preference=await call("getPreferences");
 await call("updatePreferences",{patch:{default_rewrite_skill:"rule-adventure-draft"}});
 if((await call("getPreferences")).preferences.default_rewrite_skill!=="rule-adventure-draft")throw Error("首稿技能未能选择");
 await call("updatePreferences",{patch:{default_rewrite_skill:preference.preferences.default_rewrite_skill}});
 const full=readFileSync(join(import.meta.dir,"manuscript.md"),"utf8");
 const script=full.slice(full.indexOf("## 1."),full.indexOf("创作边界：")).replace(/^## .*$/gm,"").trim();
 const {id:project_id}=await call("createProject",{name:"给春天开一扇门 · 规则冒险技能样片",goal:"原创无对白规则冒险，杠杆的同一配重由近及远，打开闸门为幼苗供电",script,keyword_hints:false});
 await call("setProjectFps",{project_id,fps:24});
 for(const s of c.track.shots)await call("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 let view=await call("getDesignSpace",{project_id});
 view=await call("applyDesignSpace",{project_id,expected_revision:view.revision,actor:"ai",operation:{kind:"story_event_track",track:{script_version:view.script_version,track:c.track}}});
 const {id:run_id}=await call("createRun",{project_id,title:"规则冒险·原生动态图形全片",require_batch_review:true,keyword_hints:false});
 const run=(await call("listRuns",{run_id})).runs[0]!;
 const pack=JSON.parse(run.task_pack_json);
 if(JSON.stringify(pack.story_event_track.track)!==JSON.stringify(c.track)||pack.story_event_track.track_revision!==view.revision)throw Error("实际编排轨与冻结轨不同");
 const put=(p:string,name:string,label:string)=>{copyFileSync(p,join(deliver,name));return {ref:"deliverables/"+name,label}};
 const outputs=[put(video,"rule-adventure.mp4","26秒成片"),put(join(out,"render/report.json"),"native-report.json","真实原生渲染回执"),put(join(import.meta.dir,"event-track.json"),"event-track.json","作者语义事件轨"),put(join(import.meta.dir,"manuscript.md"),"manuscript.md","完整文稿")];
 await call("planRunSteps",{run_id,steps:[{key:"story",title:"应用规则冒险文稿方法（作者试作）"},{key:"film",title:"原生动态图形与拟音渲染"}]});
 await call("claimRun",{id:run_id,claimed_by:"rule-adventure-sample"});await call("startRun",{id:run_id});
 await call("updateRunStep",{run_id,key:"story",status:"running",note:"作者已读取并采用独立文稿技能"});
 // We did apply the authored skill as a writing method, no app-model claim.
 await call("recordRunStepCapability",{run_id,key:"story",slug:"rule-adventure-draft",change:{kind:"use",evidence:"作者按已读取 Skill 实作；deliverables/manuscript.md；非工作台在线模型执行"}});
 await call("updateRunStep",{run_id,key:"story",status:"completed",note:"原创文稿；实际在线模型未调用",evidence:"deliverables/manuscript.md"});
 await call("updateRunStep",{run_id,key:"film",status:"running",note:"真实原生渲染后的媒体验证与用量登记"});
 await call("recordRunStepCapability",{run_id,key:"film",slug:"forma-choreography",change:{kind:"use",evidence:"deliverables/native-report.json；deliverables/rule-adventure.mp4"}});
 await call("updateRunStep",{run_id,key:"film",status:"completed",note:"原生624帧、AAC拟音、完整解码",evidence:"deliverables/rule-adventure.mp4"});
 const batch=await call("addRunBatch",{run_id,outputs,covers:c.track.shots.map(x=>x.id),checks:[
 {check:"规则冒险文稿的可见因果",result:"pass",note:"同一配重近端不足、远端超过阈值；先锁门后通过；接电后才补光。",evidence:"deliverables/event-track.json"},
 {check:"完整媒体",result:"pass",note:"1280×720 24fps 624帧，原生实际渲染及全解码成功。",evidence:"deliverables/native-report.json"},
 {check:"用户审美与节奏认可",result:"manual",note:"待用户观看，未作自动批准。",evidence:"deliverables/rule-adventure.mp4"}],note:"原创规则冒险技能实作，非工作台在线模型执行；不冒充动力学求解或植物真实生长时间。"});
 const end=(await call("listRuns",{run_id})).runs[0];
 if(end.task_pack_json!==run.task_pack_json)throw Error("冻结执行单被更改");
 const evidence={project_id,run_id,batch_id:batch.batch_id,track_revision:view.revision,skill:skill.slug,skillSource:skill.source,skillMethod:"author-applied",actualAppModel:false,skillDefaultSelectable:true,trackFrozen:true,trackSha256:sha(join(import.meta.dir,"event-track.json")),videoSha256:sha(video),videoDecode:true,render:report,status:end.status,usage:await call("getCapabilityUsage")};
 writeFileSync(join(out,"native-workbench-receipt.json"),JSON.stringify(evidence,null,2));
 console.log(JSON.stringify({project_id,run_id,batch_id:batch.batch_id,status:end.status,skillSource:skill.source,videoSha256:evidence.videoSha256}));
}finally{app.reader.raw.close();app.raw.close()}
