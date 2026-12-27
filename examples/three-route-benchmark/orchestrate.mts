import {resolve,join} from "node:path";
import {mkdirSync,readFileSync,writeFileSync,existsSync,copyFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createApplication} from "../../runtime/application";
import {verifyRoutes} from "./verify-media.mjs";
const root=resolve(import.meta.dir,"../.."), dir=resolve(import.meta.dir,"orchestration");
const brief=JSON.parse(readFileSync(join(import.meta.dir,"story.json"),"utf8"));
const out=join(dir,"deliverables"); mkdirSync(out,{recursive:true});
process.env.DIRECTOR_DELIVERABLES_DIR=out;
const app=await createApplication(root,join(dir,"data"),true);
const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
const mode=process.argv[2]??"plan";
const save=(name:string,obj:unknown)=>writeFileSync(join(dir,name),JSON.stringify(obj,null,2)+"\n");
const read=(name:string)=>JSON.parse(readFileSync(join(dir,name),"utf8"));
const hash=(path:string)=>createHash("sha256").update(readFileSync(path)).digest("hex");
const contractNeed=(r:any,key="film",inputs:string[]=[])=>({key,subject:brief.title+" · "+r.title,effect:r.effect,dimension:r.dimension,mode:"authored",output:"mp4",inputs,outcome:"按统一情节、时间、角色状态和本路线输出可审阅成片。",priority:r.route?"required":"optional"});
const checks=["统一 1280×720 / 24fps / 360 帧 / 静音，完整解码","四段情节和主体状态的顺序符合统一剧本","真实路线及原件、运行证据可复查","艺术表现和路线取舍由用户比较，不代替人工批准"];
try{
 if(mode==="plan"){
  if(existsSync(join(dir,"run-index.json")))throw Error("已有计划，不重复建单");
  const index:any[]=[], preflight:any[]=[];
  const caps=(await call("listCapabilities")).capabilities;
  for(const route of brief.routes){
   const initial=contractNeed(route,"film",[]);
   const match=await call("matchCapabilityNeeds",{needs:[initial]});
   const paths=await call("findCapabilityPaths",{goal:initial});
   preflight.push({route:route.id,initial_match:match,initial_paths:paths,expectedInputs:route.expectedInputs,notes:"尚未生成真实输入，只有候选/缺口，不得标为 Ready 或 used。"});
   const selected=match.results[0].candidates.find((c:any)=>c.slug===route.slug&&c.contract.id===route.route);
   if(route.route&&!selected)throw Error("预期的真实能力候选缺失 "+route.id);
   const project=await call("createProject",{name:brief.title+" · "+route.title,goal:brief.logline+"；三路线对照，"+route.style,script:brief.logline+"\n"+brief.shots.map((s:any)=>s.title+"："+s.intent).join("\n"),keyword_hints:false});
   const project_id=project.id;
   await call("setProjectFps",{project_id,fps:brief.fps});
   for(const s of brief.shots)await call("upsertScene",{project_id,slug:s.id,title:s.title,intent:s.intent,dur_frames:s.end-s.start,style:route.style,camera:s.camera,keep:s.keep,avoid:"不要靠字幕解释情节，不把本路线强加给其他路线。"});
   const eventPath=join(import.meta.dir,"event-track.json");
   if(existsSync(eventPath)){
    const design=await call("getDesignSpace",{project_id});
    await call("applyDesignSpace",{project_id,expected_revision:design.revision,actor:"ai",operation:{kind:"story_event_track",track:{script_version:design.script_version,track:JSON.parse(readFileSync(eventPath,"utf8"))}}});
   }
   const run=await call("createRun",{project_id,title:route.title+" · 三路线对照",require_batch_review:true,acceptance_checks:checks,keyword_hints:false});
   const run_id=run.id;
   // One real renderer invocation supplies all four segments. Four shot leaves allow
   // each scene to bind same-batch evidence, without manufacturing four tool executions.
   const steps=[{key:"prepare",title:"制作原件与动作时间轨"}];
   for(const s of brief.shots){
    const need={...initial,subject:s.title+" · "+route.title};
    steps.push({key:"shot-"+s.id,title:s.title+" · 渲染与验收",capability_plan:{scene_id:s.id,query:{needs:[need],exclude:[]},choices:selected?[{need:"film",slug:selected.slug,route:selected.contract.id,version:selected.version,reason:"匹配作者编排路线；初始输入尚未制作，选择不代表实际使用。"}]:[]}});
   }
   steps.push({key:"delivery",title:"统一规格交付与技术审查"});
   await call("planRunSteps",{run_id,steps});
   await call("claimRun",{id:run_id,claimed_by:"forma-three-route-benchmark"});
   await call("startRun",{id:run_id});
   await call("updateRunStep",{run_id,key:"prepare",status:"running",note:"依据统一剧本实际制作原件；当前能力寻路仍有待输入或未登记契约。"});
   const frozen=(await call("listRuns",{run_id})).runs[0];
   index.push({route:route.id,project_id,run_id,selected:selected?{slug:selected.slug,version:selected.version,route:selected.contract.id,missing_inputs:selected.missing_inputs}:null,pack_sha256:createHash("sha256").update(frozen.task_pack_json).digest("hex"),pack:JSON.parse(frozen.task_pack_json),brief:await call("getRunBrief",{run_id})});
  }
  save("initial-preflight.json",preflight);save("run-index.json",index);
  save("catalog.json",caps.map((r:any)=>({slug:r.slug,status:r.status,version:r.version,contracts:r.contracts})));
  save("usage-before.json",await call("getCapabilityUsage"));
  console.log(JSON.stringify(index.map(x=>({route:x.route,project_id:x.project_id,run_id:x.run_id,selected:x.selected,review:x.brief.master_review})),null,2));
 } else if(mode==="finish"){
  const index=read("run-index.json");const receipts=JSON.parse(readFileSync(join(import.meta.dir,"actual-routes.json"),"utf8"));
  save("independent-media.json",await verifyRoutes(import.meta.dir,receipts));
  const results:any[]=[];
  for(const r of index){
   const proof=receipts.find((x:any)=>x.route===r.route);
   if(!proof)continue;
   const route=brief.routes.find((x:any)=>x.id===r.route);
   const run_id=r.run_id;
   // Evidence receipt is created after actual native media exists. All copied
   // files are exact real outputs, not synthetic placeholders.
   const names=proof.files.map((x:any)=>({label:x.label,source:resolve(import.meta.dir,x.path),ref:"deliverables/"+r.route+"/"+x.name,name:x.name}));
   mkdirSync(join(out,r.route),{recursive:true});
   for(const n of names){if(!existsSync(n.source))throw Error("缺实际证据 "+n.source);copyFileSync(n.source,join(out,r.route,n.name))}
   const outputs=names.map((n:any)=>({label:n.label,ref:n.ref}));
   const clip=names.find((n:any)=>n.name==="film.mp4");if(!clip)throw Error("缺电影");
   const receipt=names.find((n:any)=>n.name==="evidence.json");if(!receipt)throw Error("缺回执");
   const inputAvail=proof.actualInputFormats??[];
   const rematch=await call("matchCapabilityNeeds",{needs:[contractNeed(route,"film",inputAvail)]});
   const repath=await call("findCapabilityPaths",{goal:contractNeed(route,"film",inputAvail)});
   await call("updateRunStep",{run_id,key:"prepare",status:"completed",note:"原件、动作时序、渲染源和实际执行记录齐全；以独立回执复查。",evidence:receipt.ref});
   const capability_evidence:any[]=[];
   for(const s of brief.shots){
    const key="shot-"+s.id;
    await call("updateRunStep",{run_id,key,status:"running",note:"回写此前实际渲染的统一时钟及此镜头范围；四镜共用一次成片渲染。"});
    if((r.selected&&proof.used.includes(r.selected.slug))||(!r.selected&&proof.used.length)) {
      // Each shot uses the same actual full-film invocation; scope is one
      // shot's coverage. Keep one genuine renderer-use record in the batch.
      capability_evidence.push({goal_key:key,need:"film",ref:clip.ref,note:"实际统一渲染覆盖 "+s.start+"–"+(s.end-1)+" 帧；同批证据，不是独立四次渲染。"+(!r.selected?" 初始无匹配契约，实际调用后补足登记，不回写冻结选择。":""),inputs:[]});
    }
    await call("updateRunStep",{run_id,key,status:"completed",note:"实片已输出，镜头范围 "+s.start+"–"+(s.end-1)+"；用户仍需比较艺术效果。",evidence:clip.ref});
   }
   await call("updateRunStep",{run_id,key:"delivery",status:"running",note:"实测编码、帧数和解码；登记使用只针对真实执行能力。"});
   for(const slug of proof.used){
     await call("recordRunStepCapability",{run_id,key:"delivery",slug,change:{kind:"use",evidence:receipt.ref+"；实际执行/渲染见回执，不虚构独立调用次数。"}});
   }
   const verification=proof.verifiedNarrative?"由实际画面复核四段情节；仅助理观察，非用户批准。":"需人工复核剧情连贯性；不标技术通过。";
   const batchChecks=[
     {check:checks[0],result:"pass",note:"独立 ffprobe/完整解码通过。",evidence:clip.ref},
     {check:checks[1],result:proof.verifiedNarrative?"pass":"manual",note:verification,evidence:clip.ref},
     {check:checks[2],result:"pass",note:"真实工件与渲染回执已绑定。",evidence:receipt.ref},
     {check:checks[3],result:"manual",note:"三种最终效果待用户比较。",evidence:clip.ref}
   ];
   const {batch_id}=await call("addRunBatch",{run_id,full_timeline:true,outputs,checks:batchChecks,capability_evidence,note:"同一故事实战基准；独立媒体技术检查通过，人工美术验收仍待用户。"});
   await call("updateRunStep",{run_id,key:"delivery",status:"completed",note:"真实成片与同批证据登记完成，需用户进行艺术比较。",evidence:receipt.ref});
   const state=(await call("listRuns",{run_id})).runs[0];
   if(createHash("sha256").update(state.task_pack_json).digest("hex")!==r.pack_sha256)throw Error("冻结计划偏移 "+r.route);
   results.push({route:r.route,run_id,batch_id,rematch,repath,stage:await call("getRunBrief",{run_id}),actualUses:proof.used,frozenPackUnchanged:true,output_files:names.map((n:any)=>({ref:n.ref,sha256:hash(join(out,r.route,n.name))})),checks:batchChecks,rawRun:state});
  }
  save("final-results.json",results);save("usage-after.json",await call("getCapabilityUsage"));console.log(JSON.stringify(results.map(x=>({route:x.route,run_id:x.run_id,batch_id:x.batch_id,review:x.stage.master_review,actualUses:x.actualUses,checks:x.checks})),null,2));
 } else throw Error("plan|finish");
} finally{app.reader.raw.close();app.raw.close();}
