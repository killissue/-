import {resolve,join} from "node:path";
import {existsSync,mkdirSync,readFileSync,writeFileSync,cpSync} from "node:fs";
import {createHash} from "node:crypto";
import {createApplication} from "../../runtime/application";
import {compileStoryEventTrack,storyEventTrackSchema} from "../../shared/story-event-track";
const root=resolve(import.meta.dir,"../..");
const base=resolve(root,"work/event-track-base"),delay=resolve(root,"work/event-track-delay"),audit=resolve(root,"work/event-track-validation");
for(const d of [base,delay,audit]){if(existsSync(d))throw Error("新建隔离目录，不覆盖旧样片 "+d);mkdirSync(d,{recursive:true})}
for(const d of [base,delay]){
 for(const folder of ["storybook","paper","motion"])cpSync(join(import.meta.dir,folder),join(d,folder),{recursive:true});
 cpSync(join(import.meta.dir,"route-bindings.json"),join(d,"route-bindings.json"));
 // Preserve authored paper card assets and regenerate through native baker if unavailable.
 const oldBaked=join(root,"work/three-route-benchmark/paper/baked");
 if(existsSync(join(oldBaked,"manifest.json")))cpSync(oldBaked,join(d,"paper/baked"),{recursive:true});
}
const original=storyEventTrackSchema.parse(JSON.parse(readFileSync(join(import.meta.dir,"event-track.json"),"utf8")));
const revised=storyEventTrackSchema.parse({...original,events:original.events.map(e=>e.id==="release"?{...e,frame:e.frame+12}:e)});
const app=await createApplication(root,join(audit,"data"),true);
const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
try{
 const {id:project_id}=await call("createProject",{name:"把光还给夜晚 · 统一剧情事件轨",goal:"本体复用与单事件延迟验证",script:"小孩打开罐子，捕捉微光；察觉暗淡，打开罐子释放萤火虫，跟随光点归途。",keyword_hints:false});
 await call("setProjectFps",{project_id,fps:24});
 for(const s of original.shots)await call("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 let view=await call("getDesignSpace",{project_id});
 const versions=[];
 for(const [folder,track] of [[base,original],[delay,revised]] as const){
  view=await call("applyDesignSpace",{project_id,expected_revision:view.revision,actor:"ai",operation:{kind:"story_event_track",track:{script_version:view.script_version,track}}});
  const {id:run_id}=await call("createRun",{project_id,title:folder===base?"基础轨 · 三路线":"只延迟释放12帧 · 三路线",require_batch_review:true,keyword_hints:false});
  const run=(await call("listRuns",{run_id})).runs[0],pack=JSON.parse(run.task_pack_json);
  if(pack.story_event_track.track_revision!==view.revision)throw Error("执行单未冻结事件轨");
  const contents=JSON.stringify(pack.story_event_track.track,null,2)+"\n";
  writeFileSync(join(folder,"event-track.json"),contents);
  writeFileSync(join(folder,"frozen-pack.json"),run.task_pack_json);
  versions.push({folder:folder===base?"base":"delay",run_id,revision:view.revision,trackSha256:hash(contents),packSha256:hash(run.task_pack_json),releaseFrame:compileStoryEventTrack(pack.story_event_track.track).eventFrame("release"),brief:(await call("getRunBrief",{run_id,scene_id:"release"})).story_event_track});
 }
 const old=(await call("listRuns",{run_id:versions[0]!.run_id})).runs[0];
 if(hash(old.task_pack_json)!==versions[0]!.packSha256||old.drift!=="drifted")throw Error("历史执行单未保持冻结或未显示漂移");
 writeFileSync(join(audit,"revision-evidence.json"),JSON.stringify({project_id,versions,oldFrozenUnchanged:true,oldDrift:old.drift,change:"唯一事件 release frame 220→232（+0.5s）；其他事件、对象、通道、镜头的 JSON 保持相同。"},null,2));
 console.log(JSON.stringify({project_id,versions,oldDrift:old.drift},null,2));
}finally{app.reader.raw.close();app.raw.close();}
