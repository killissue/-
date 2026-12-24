import {expect,test} from "bun:test";
import {mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
const root=resolve(import.meta.dir,"..");
test("optional loop probe computes genuine decoded evidence inside existing technical plan, without creating delivery batches",async()=>{
 const work=testDir("technical-loop-probe"),dir=resolve(work,"deliverables");mkdirSync(dir);
 const app=await createApplication(root,resolve(work,"data"),false,{deliverablesDir:dir});
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{name:"循环接缝验证",goal:"循环动效",script:"圆形循环。",keyword_hints:false});
  await call("setProjectFps",{project_id,fps:24});
  await call("upsertScene",{project_id,slug:"cycle",title:"周期",intent:"循环画面",dur_frames:48});
  const design=await call("getDesignSpace",{project_id});
  const {id:run_id}=await call("createRun",{project_id});
  const key="cycle-probe",need={key:"motion",effect:"planar-graphics",subject:"圆",dimension:"2d",mode:"authored",outcome:"周期内运动",output:"mp4"};
  await call("planRunSteps",{run_id,steps:[{key,title:"循环检查",capability_plan:{scene_id:"cycle",query:{needs:[need]}},technical_plan:{script_version:design.script_version,decisions:[{need:"motion",route:"self-built",approach:"自行编排周期"}],probe:{start_frame:0,end_frame:48,needs:["motion"],question:"核对循环接缝",loop_check:true}}}]});
  await call("claimRun",{id:run_id,claimed_by:"loop-fixture"});await call("startRun",{id:run_id});await call("updateRunStep",{run_id,key,status:"running",note:"局部试拍"});
  // Silent fixture; smooth step internally but visibly discontinuous at wrap.
  const file=resolve(dir,"probe.mp4");
  await runFfmpeg(["-nostdin","-v","error","-f","lavfi","-i","color=black:size=96x54:rate=24:d=2","-vf","drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='gte(n,24)'","-frames:v","48","-c:v","libx264","-pix_fmt","yuv420p","-threads","1",file]);
  const proof=await call("recordRunTechnicalProbe",{run_id,key,ref:"deliverables/probe.mp4"});
  expect(proof.loop_diagnostics).toMatchObject({frames:48,position_outlier:true,movement_outlier:true});
  expect(proof.digest).toMatch(/^[a-f0-9]{64}$/);
  const steps=(await call("listRuns",{run_id})).runs[0];
  expect(steps.batches).toHaveLength(0);
  expect(steps.steps.find((s:any)=>s.key===key).technical_probes[0].loop_diagnostics).toEqual(proof.loop_diagnostics);
  expect((await call("getRunFocus",{run_id,scene_id:"cycle"})).technical_planning.goals[0].probe.loop_diagnostics).toEqual(proof.loop_diagnostics);
 }finally{app.reader.raw.close();app.raw.close();}
});
