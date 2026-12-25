import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import {expect,test} from "bun:test";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {revisionScope} from "../server/src/actions/lib/revision-scope";
const root=resolve(import.meta.dir,"..");
test("editable assets pin actual bytes and hand off the exact last state in editorial order",async()=>{
  const work=mkdtempSync(join(tmpdir(),"forma-cast-"));const deliveries=join(work,"deliverables");mkdirSync(deliveries);
  const app=await createApplication(root,join(work,"data"),false,{deliverablesDir:deliveries});
  try{
    const call=async(name:string,args:Record<string,unknown>)=>(await app.call(name,args)).data as any;
    const {id:project_id}=await call("createProject",{name:"表演资产试验",goal:"角色连续动作",script:"取物；继续举起"});
    for(const slug of ["first","second"])await call("upsertScene",{project_id,slug,title:slug,intent:"真实动作",dur_frames:48});
    writeFileSync(join(deliveries,"actor.json"),'{"rig":"v1"}');
    const view=await call("getDesignSpace",{project_id});
    const plan={script_version:view.script_version,assets:[{id:"actor",name:"同一角色",kind:"character",source_ref:"deliverables/actor.json",description:"可编辑关节",default_state:{hand:[0,0,0]}}],
      shots:[{scene_id:"second",actors:[{asset_id:"actor",entry:{mode:"inherit"},keys:[{frame:47,state:{hand:[2,0,0]}}]}]},
        {scene_id:"first",actors:[{asset_id:"actor",entry:{mode:"explicit",state:{hand:[0,0,0]},reason:"首镜"},keys:[{frame:47,state:{hand:[1,0,0]}}]}]}]};
    const save=(p:unknown,expected_revision=view.revision)=>call("applyDesignSpace",{project_id,expected_revision,actor:"ai",operation:{kind:"performance_plan",plan:p}});
    const bad=structuredClone(plan);bad.shots[1]!.actors[0]!.entry={mode:"inherit"} as any;
    await expect(save(bad)).rejects.toThrow(/没有可继承/);
    const badFrame=structuredClone(plan);badFrame.shots[0]!.actors[0]!.keys[0]!.frame=48;
    await expect(save(badFrame)).rejects.toThrow(/超出镜头/);
    const saved=await save(plan);
    const asset=saved.state.performance_plan.assets[0];
    const snap=join(deliveries,asset.snapshot_ref.replace("deliverables/",""));
    expect(readFileSync(snap,"utf8")).toBe('{"rig":"v1"}');
    writeFileSync(join(deliveries,"actor.json"),'{"rig":"v2"}');
    const {id:run_id}=await call("createRun",{project_id});
    expect((await call("listRuns",{run_id})).runs[0].drift).toBe("same");
    const one=(await call("getRunFocus",{run_id,scene_id:"first"})).performance_assets;
    const two=(await call("getRunFocus",{run_id,scene_id:"second"})).performance_assets;
    expect(two.actors[0].initial).toEqual(one.actors[0].final);
    expect(two.actors[0].inherited_from).toBe("first");
    expect(two.actors[0].asset.sha256).toBe(one.actors[0].asset.sha256);
    expect(readFileSync(snap,"utf8")).toBe('{"rig":"v1"}');
    await expect(save(plan)).rejects.toThrow(/新修订/);
    const revised=await save(plan,saved.revision);
    expect(revised.state.performance_plan.assets[0].sha256).not.toBe(asset.sha256);
    expect((await call("getRunFocus",{run_id,scene_id:"second"})).performance_assets).toEqual(two);
    expect((await call("listRuns",{run_id})).runs[0].drift).toBe("drifted");
    const {id:new_run}=await call("createRun",{project_id});
    expect((await call("getRunFocus",{run_id:new_run,scene_id:"second"})).performance_assets.actors[0].asset.sha256)
      .toBe(revised.state.performance_plan.assets[0].sha256);
    const latest=join(deliveries,revised.state.performance_plan.assets[0].snapshot_ref.replace("deliverables/",""));
    writeFileSync(latest,"bad");await expect(call("createRun",{project_id})).rejects.toThrow(/损坏/);
    const scope=revisionScope([{id:"first",dur:48},{id:"insert",dur:48},{id:"second",dur:48,performance_assets:two}],["first"],true,true,false);
    expect(scope.mode).toBe("review");expect(scope.review_scenes).toContain("second");
    await save(null,revised.revision);
    const {id:plain}=await call("createRun",{project_id});
    expect((await call("getRunFocus",{run_id:plain,scene_id:"first"})).performance_assets).toBeUndefined();
  }finally{app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(work,{recursive:true,force:true});}
},20000);

test("a no-key inherited pose carries review through intervening cutaways, stopping at an authored end state",()=>{
 const s=(id:string,from?:string,keys:unknown[]=[])=>({id,dur:24,performance_assets:{actors:[{asset:{id:"watch"},inherited_from:from,keys}]}});
 const shots=[s("s1"),{id:"cut1",dur:24},s("s3","s1"),{id:"cut2",dur:24},s("s5","s3",[{frame:20}]),s("s6","s5")];
 const result=revisionScope(shots,["s1"],true,true,false);
 expect(result.mode).toBe("review");expect(result.affected).toEqual(["s1"]);
 expect(result.review_scenes).toEqual(["s1","s3","s5"]);
});
