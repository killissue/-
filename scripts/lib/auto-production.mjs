import {basename,relative,resolve,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {isVideoOutput,artifactStat} from "./video-output.mjs";
import {deliverVideo} from "../deliver-video.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
export function outputRef(path){
  const folder=resolve(root,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables");
  const part=relative(folder,path);
  if(!part || isAbsolute(part)||part===".."||part.startsWith(".."+sep)||/[?#%:]/.test(part))
    throw Error("自动交付请指定 deliverables 下的新文件");
  return "deliverables/"+part.split(sep).join("/");
}

function client(base){
  if(base.protocol!=="http:"||!["127.0.0.1","localhost"].includes(base.hostname))throw Error("仅限本地工作台");
  return async(action,args)=>{
    const r=await fetch(new URL("/actions",base),{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action,args}),signal:AbortSignal.timeout(30000)});
    const result=await r.json();
    if(!r.ok||!result.ok)throw Error(result.error||"执行单读取失败");
    return result.data;
  };
}

// Recheck the same claim, project and previous batch before registering a real output.
export async function renderPlan(call,run_id,scene,claim){
  const [{runs},brief]=await Promise.all([call("listRuns",{run_id}),call("getRunBrief",{run_id})]);
  const run=runs.find(r=>r.id===run_id);
  if(!run||!["running","claimed"].includes(run.status)||!run.claimed_at||claim!==run.claimed_at)
    throw Error("执行单未领取、已移交或已结束，请重新读取");
  const pack=JSON.parse(run.task_pack_json);
  const {project}=await call("getProject",{id:run.project_id,include_history_body:false});
  if(run.drift!=="same"||brief.planning.changed||brief.planning.current_scenes!==brief.planning.frozen_scenes||
      pack.project?.version!==project.latest_version_no||pack.fps!==project.fps)
    throw Error("文案、帧率或分镜有变化，按最新工程新建执行单后再制作");
  const scenes=pack.scenes;
  if(!Array.isArray(scenes)||!scenes.length||scenes.length!==brief.planning.frozen_scenes||
    !Number.isSafeInteger(pack.fps)||pack.fps<1||
    scenes.some(s=>!s.id||!Number.isSafeInteger(s.dur)||s.dur<1)||new Set(scenes.map(s=>s.id)).size!==scenes.length)
    throw Error("没有完整的冻结场景，请先同步分镜并新建执行单");
  const covers=scene?scenes.filter(s=>s.id===scene):scenes;
  if(covers.some(s=>s.resource_selection?.unavailable?.length)) throw Error("冻结场景含失效资料，请核对引用");
  if(!covers.length)throw Error("指定镜头未列入本执行单");
  return {fps:pack.fps,frames:covers.reduce((sum,s)=>sum+s.dur,0),covers:covers.map(s=>s.id),
    previous:run.batches.at(-1)?.id??null,claim:run.claimed_at};
}

export async function productionSpec(argv,base){
  const split=argv.indexOf("--");
  if(split<0||split===argv.length-1)throw Error("produce --run 编号 --output 新产物 [--key 小目标] [--scene 镜号] -- 命令及参数");
  const str={type:"string"};
  const {values}=parseArgs({args:argv.slice(0,split),options:{run:str,output:str,key:str,scene:str,asset:{type:"boolean"}}});
  const run_id=Number(values.run),command=argv.slice(split+1),file=values.output;
  if(!Number.isSafeInteger(run_id)||run_id<1||!file)throw Error("需要执行单编号和新产物路径");
  if(artifactStat(resolve(file))) throw Error("产物已存在，禁止覆盖");
  const video=isVideoOutput(file);
  if(values.asset&&/^(shots|storyboard|分镜|分镜表)\.md$/i.test(basename(file)))throw Error("分镜表会自动同步，不需要 --asset");
  if(values.scene&&!video) throw Error("场景范围只适用于视频");
  if(video||values.asset)outputRef(resolve(file));
  const call=client(base);
  const {runs}=await call("listRuns",{run_id});
  const run=runs.find(r=>r.id===run_id);
  if(!run?.claimed_at||!["claimed","running"].includes(run.status))throw Error("请先领取本次执行单");
  const leaves=run.steps.filter(s=>!run.steps.some(t=>t.parent_key===s.key));
  const pending=leaves.filter(s=>s.status==="pending");
  if(leaves.some(s=>["running","waiting"].includes(s.status)))throw Error("请先核对正在进行或等待中的小目标");
  if(!values.key&&pending.length>1)throw Error("存在多个小目标，请用 --key 定位本次执行");
  const step=values.key?leaves.find(s=>s.key===values.key):pending[0];
  if(step&&!["pending","failed"].includes(step.status))throw Error("不能覆盖既有结果");
  const tool=basename(command[0]).slice(0,190);
  const title=(video?"渲染并交付 ":values.asset?"登记资料 ":"制作 ")+basename(file).slice(0,78);
  const key=step?.key??values.key??"produce-"+(run.steps.length+1);
  if(!step){
    if(run.steps.length && (!run.batches.length||leaves.some(s=>s.status!=="completed")))
      throw Error("请用 --key 指定已有待执行目标");
    await call("planRunSteps",{run_id,steps:[{key,title,tool}],append:!!run.steps.length});
  }
  return {run_id,key,command,tool,cwd:process.cwd(),note:title,result:"已核对 "+basename(file),
    expected_claimed_at:run.claimed_at,evidence_file:file,
    ...(video||values.asset?{delivery:{scene:values.scene,label:basename(file).slice(0,80)}}:{})};
}

export async function beginDelivery(spec,base,path,claim){
  const call=client(base),run_id=spec.run_id,ref=outputRef(path);
  const {label,scene,options}=spec.delivery;
  if(/^(shots|storyboard|分镜|分镜表)\.md$/i.test(basename(path)))throw Error("分镜表使用自动同步，不单独登记批次");
  if(!isVideoOutput(ref)){
    if(scene)throw Error("非视频不能指定镜头");
    const {latest_batch}=await call("getRunBrief",{run_id});
    return async()=> {
      const {runs}=await call("listRuns",{run_id});
      if(!claim||runs[0]?.claimed_at!==claim)throw Error("执行单已移交");
      return deliverVideo({batch:{run_id,expected_previous_batch_id:latest_batch?.id??null,outputs:[{label,ref}]}},base);
    };
  }
  if(!/\.(mp4|webm)$/i.test(ref))throw Error("工作台自动播放仅支持 MP4 / WebM");
  const plan=await renderPlan(call,run_id,scene,claim);
  if(spec.video_output&&(spec.video_output.fps!==plan.fps||spec.video_output.frames!==plan.frames))
    throw Error("渲染规格与冻结分镜不一致");
  const evidenceOutputs=options?.batch?.outputs??[];
  if(!Array.isArray(evidenceOutputs) || evidenceOutputs.some(out=>!out?.ref || isVideoOutput(out.ref)))
    throw Error("自动交付附加产物只接受证据文件，不接受第二个视频");
  return ()=>deliverVideo({...options,auto_guard:{claim,scene,expected:spec.video_output},
    batch:{...options?.batch,run_id,expected_previous_batch_id:plan.previous,outputs:[{label,ref},...evidenceOutputs],
      covers:plan.covers,full_timeline:scene?undefined:true}},base);
}
