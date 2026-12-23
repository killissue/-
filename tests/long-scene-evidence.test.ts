import {expect,test} from "bun:test";
import {createHash} from "node:crypto";
import {writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {capabilityEvidenceBatch,capabilityAcceptanceProgress,requireCapabilityEvidence} from "../server/src/actions/lib/capability-evidence";
import type {RunBatch,RunRow} from "../server/src/actions/lib/run";
import type {Ctx} from "../runtime/actions";

const root=resolve(import.meta.dir,"..");
const need=(key:string)=>({key,subject:key,effect:"custom",dimension:"2d",mode:"authored",outcome:"可观察画面"});
test("24 scenes can freeze 48 proofs; one scene retains a 32-proof bound",async()=>{
 const app=await createApplication(root,testDir("long-proof-planning"),false);
 try{
  const call=async(n:string,args:unknown)=>(await app.call(n,args)).data as any;
  const {id:project_id}=await call("createProject",{name:"长片边界",goal:"测试",script:"稿"});
  for(let i=0;i<24;i++)await call("upsertScene",{project_id,slug:"s"+i,dur_frames:24,intent:"镜头"+i});
  const {id:run_id}=await call("createRun",{project_id});
  const step=(i:number,scene:string)=>({key:"g"+i,title:"镜头",capability_plan:{scene_id:scene,query:{needs:[need("a"),need("b")]}}});
  await expect(call("planRunSteps",{run_id,steps:Array.from({length:17},(_,i)=>step(i,"s0"))})).rejects.toThrow("32 份");
  await call("planRunSteps",{run_id,steps:Array.from({length:24},(_,i)=>step(i,"s"+i))});
  expect((await call("getRunBrief",{run_id})).capability_acceptance.required).toBe(48);
  const focus=await call("getRunFocus",{run_id,scene_id:"s1",review_neighbors:true});
  expect(focus.continuity_review.shots.map((x:any)=>x.scene_id)).toEqual(["s0","s1","s2"]);
  expect((await call("getRunFocus",{run_id,scene_id:"s1"})).continuity_review).toBeUndefined();
 }finally{app.reader.raw.close();app.raw.close()}
});

test("explicit assembly selection cannot borrow older evidence; exact selected source and receipt are verified",async()=>{
 const dir=testDir("selected-scene-proof");mkdirSync(dir,{recursive:true});
 const path=(ref:string)=>resolve(dir,ref.replace("deliverables/",""));
 const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
 const A="deliverables/a.mp4",B="deliverables/b.mp4",film="deliverables/film.mp4";
 for(const [ref,bytes] of [[A,"take A"],[B,"take B"],[film,"test assembled bytes"]])writeFileSync(path(ref!),bytes!);
 const demand={...need("image"),priority:"required",inputs:[]};
 const steps=[{key:"goal",title:"镜头",capability_plan:{scene_id:"s",query:{needs:[demand],exclude:[]},choices:[]},capability_match:{results:[{need:demand,candidates:[],omitted:0,gap:"no-contract"}],recorded_at:"2026-01-01T00:00:00.000Z",evidence_gate:1}}];
 const make=(id:string,ref:string,proof:boolean)=>({id,at:"",note:"",covers:["s"],outputs:[{label:id,ref}],responds_to:[],response_versions:{},...(proof?{capability_evidence:[{goal_key:"goal",need:"image",ref,note:"test proof",inputs:[],kind:"visual-review",digest:digest(ref===A?"take A":"take B")}]}:{})}) as RunBatch;
 const a=make("batch-a",A,true),b=make("batch-b",B,false),bProof=make("batch-b-proof",B,true);
 const pack=JSON.stringify({scenes:[{id:"s",dur:24}]});
 const assembled=(selected:RunBatch)=>({id:"final",at:"",note:"",covers:["s"],responds_to:[],response_versions:{},full_timeline:true,outputs:[{label:"final",ref:film}],
   scene_assemblies:[{version:1,run_id:9,pack_sha256:digest(pack),output:{ref:film,sha256:digest("test assembled bytes")},fps:24,has_audio:false,shots:[{scene_id:"s",ref:selected.outputs[0]!.ref,sha256:digest(selected===a?"take A":"take B"),source_batch_id:selected.id,reused:false}]}]}) as RunBatch;
 const row=(batch:RunBatch)=>({id:9,taskPackJson:pack,stepsJson:JSON.stringify(steps),batchesJson:JSON.stringify([a,b,bProof,batch])}) as RunRow;
 const ctx={paths:{deliverables:dir}} as Ctx;
 const wrong=assembled(b);
 expect(capabilityEvidenceBatch([a,b,bProof],wrong,"s")?.id).toBe(b.id);
 expect(capabilityAcceptanceProgress(row(wrong),wrong)?.missing).toHaveLength(1);
 expect(capabilityAcceptanceProgress(row(wrong),wrong)?.preview_recorded).toBe(1);
 await expect(requireCapabilityEvidence(ctx,row(wrong),wrong)).rejects.toThrow("缺少必需能力证据");
 const good=assembled(bProof);
 expect(capabilityAcceptanceProgress(row(good),good)?.recorded).toBe(1);
 await requireCapabilityEvidence(ctx,row(good),good);
 bProof.outputs.push({label:"ambiguous second video",ref:A});
 await expect(requireCapabilityEvidence(ctx,row(good),good)).rejects.toThrow("缺少必需能力证据");
 bProof.outputs.pop();
 const old=assembled(a);await requireCapabilityEvidence(ctx,row(old),old);
 a.checks=[{check:"角色一致性",result:"fail",note:"旧稿失败",evidence:A}];
 await expect(requireCapabilityEvidence(ctx,row(old),old)).rejects.toThrow("未通过");
 delete a.checks;
 writeFileSync(path(B),"changed");await expect(requireCapabilityEvidence(ctx,row(good),good)).rejects.toThrow("原件已变化");
 // The intentionally selected original take is unaffected.
 await requireCapabilityEvidence(ctx,row(old),old);
 // Sidecar/file association at final closeout must not silently drift.
 writeFileSync(path(film),"mutated movie");await expect(requireCapabilityEvidence(ctx,row(old),old)).rejects.toThrow("成片内容已变化");
});
