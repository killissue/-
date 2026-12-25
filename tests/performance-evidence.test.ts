import { mediaTool } from "../scripts/lib/media-tools.mjs";
import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import {expect,test} from "bun:test";
import {sameState,performanceReceipt} from "../shared/performance-evidence";
import {technicalProbeInput} from "../shared/shot-technical-plan";
test("performance states compare channel identity, types and numeric values without imposing screen coordinates",()=>{
 expect(sameState({hold:true,hand:[1,2,3]},{hand:[1+1e-8,2,3],hold:true})).toBe(true);
 expect(sameState({hold:true,hand:[1,2,3]},{hand:[1,2,3],hold:false})).toBe(false);
 expect(sameState({hold:true},{hold:true,extra:0})).toBe(false);
 const receipt={schema:"forma-performance/v1",run_id:1,scene_id:"second",revision:1,video_sha256:"a".repeat(64),frames:24,fps:24,
 actors:[{asset_id:"watch",asset_sha256:"b".repeat(64),initial:{held:true},final:{held:true}}]};
 expect(performanceReceipt.safeParse(receipt).success).toBe(true);
 expect(performanceReceipt.safeParse({...receipt,actors:[...receipt.actors,...receipt.actors]}).success).toBe(false);
});
test("guarded probes are opt-in and carry an explicit observation",()=>{
 expect(technicalProbeInput.parse({key:"s01",ref:"deliverables/p.mp4"}).review).toBeUndefined();
 expect(technicalProbeInput.safeParse({key:"s01",ref:"deliverables/p.mp4",review:{result:"pass",observation:""}}).success).toBe(false);
 expect(technicalProbeInput.safeParse({key:"s01",ref:"deliverables/p.mp4",review:{result:"fail",observation:"hand does not meet prop"}}).success).toBe(true);
});

import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {createApplication} from "../runtime/application";
test("direct batch guard and actual receipt evidence distinguish failed trial, wrong take, and correct take",async()=>{
 const work=mkdtempSync(join(tmpdir(),"forma-continuity-"));const dir=join(work,"deliverables");mkdirSync(dir);
 const app=await createApplication(resolve(import.meta.dir,".."),join(work,"data"),false,{deliverablesDir:dir});
 try{
  const call=async(action:string,args:Record<string,unknown>)=>(await app.call(action,args)).data as any;
  const out=(name:string)=>"deliverables/"+name;
  const v=(name:string,frames:number)=>{
   const r=spawnSync(mediaTool("ffmpeg"),["-hide_banner","-loglevel","error","-f","lavfi","-i","color=c=teal:s=96x64:r=24","-frames:v",String(frames),"-c:v","libx264","-threads","1","-pix_fmt","yuv420p",join(dir,name)]);
   expect(r.status).toBe(0);
  };
  const {id:project_id}=await call("createProject",{name:"接续回执",goal:"持握",script:"取物后抬起"});
  await call("setProjectFps",{project_id,fps:24});
  for(const slug of ["first","second"])await call("upsertScene",{project_id,slug,title:slug,intent:"主体动作",dur_frames:48});
  const view=await call("getDesignSpace",{project_id});writeFileSync(join(dir,"watch.json"),"{}");
  const asset={id:"watch",name:"表",kind:"prop",source_ref:out("watch.json"),description:"可编辑",default_state:{height:0}};
  const saved=await call("applyDesignSpace",{project_id,actor:"ai",expected_revision:view.revision,operation:{kind:"performance_plan",plan:{script_version:view.script_version,assets:[asset],shots:[
   {scene_id:"first",actors:[{asset_id:"watch",entry:{mode:"explicit",state:{height:0},reason:"首镜"},keys:[{frame:47,state:{height:1}}]}]},
   {scene_id:"second",actors:[{asset_id:"watch",entry:{mode:"inherit"},keys:[{frame:47,state:{height:2}}]}]}]}}});
  const {id:run_id}=await call("createRun",{project_id});
  await call("planRunSteps",{run_id,steps:[{key:"second",title:"风险试拍",capability_plan:{scene_id:"second",query:{needs:[{key:"move",subject:"表",effect:"custom",dimension:"2d",mode:"authored",outcome:"接续",inputs:[],output:"mp4",priority:"required"}]},choices:[]},technical_plan:{script_version:view.script_version,decisions:[{need:"move",route:"self-built",approach:"动作"}],probe:{start_frame:0,end_frame:24,needs:["move"],question:"接续?",review_required:true}}}]});
  await call("claimRun",{id:run_id,claimed_by:"fixture"});await call("startRun",{id:run_id});await call("updateRunStep",{run_id,key:"second",status:"running",note:"试拍"});
  for(const name of ["a.mp4","b.mp4"])v(name,24);
  for(const name of ["first.mp4","wrong.mp4","right.mp4"])v(name,48);
  const batch=(file:string,scene:string,receipt?:string)=>call("addRunBatch",{run_id,covers:[scene],outputs:[{label:file,ref:out(file)},...(receipt?[{label:"回执",ref:out(receipt)}]:[])]});
  await expect(batch("wrong.mp4","second")).rejects.toThrow(/高风险试拍尚未通过/);
  await expect(call("recordRunTechnicalProbe",{run_id,key:"second",ref:out("a.mp4")})).rejects.toThrow(/先观察/);
  await call("recordRunTechnicalProbe",{run_id,key:"second",ref:out("a.mp4"),review:{result:"fail",observation:"未通过的样例"}});
  expect((await call("getRunBrief",{run_id})).risk_trials.pending).toBe(1);
  await expect(batch("wrong.mp4","second")).rejects.toThrow(/高风险试拍尚未通过/);
  await call("recordRunTechnicalProbe",{run_id,key:"second",ref:out("b.mp4"),review:{result:"pass",observation:"通过的样例"}});
  expect((await call("getRunBrief",{run_id})).risk_trials.pending).toBe(0);
  function evidence(file:string,scene:string,initial:number,final:number){
   const name=file.replace(".mp4",".performance.json"),sha=createHash("sha256").update(readFileSync(join(dir,file))).digest("hex");
   writeFileSync(join(dir,name),JSON.stringify({schema:"forma-performance/v1",run_id,scene_id:scene,revision:saved.revision,video_sha256:sha,frames:48,fps:24,
     actors:[{asset_id:"watch",asset_sha256:saved.state.performance_plan.assets[0].sha256,initial:{height:initial},final:{height:final}}]}));
   return name;
  }
  await batch("first.mp4","first",evidence("first.mp4","first",0,1));
  const wrong=await batch("wrong.mp4","second",evidence("wrong.mp4","second",9,2));
  const focus=()=>call("getRunFocus",{run_id,scene_id:"second",review_neighbors:true});
  expect((await focus()).performance_continuity.links[0].status).toBe("mismatch");
  await expect(call("recordBatchChecks",{run_id,batch_id:wrong.batch_id,checks:[{check:"表演 · 首末状态回执",result:"pass",note:"不能改写",evidence:out("wrong.mp4")}]})).rejects.toThrow(/由实际回执生成/);
  await batch("right.mp4","second",evidence("right.mp4","second",1,2));
  expect((await focus()).performance_continuity.links[0].status).toBe("observed-match");
  writeFileSync(join(dir,"right.performance.json"),"{}");
  expect((await focus()).performance_continuity.links[0].status).toBe("unverified");
 }finally{app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(work,{recursive:true,force:true});}
},30000);
