import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { locateMotionPoints } from "../server/src/motion-analysis";
import type { DesignView } from "../shared/design-space";
import type { MotionAnalysis } from "../shared/motion-reference";

test("motion analysis reports sustained movement and only marks settling after a quiet tail", () => {
  expect(locateMotionPoints(Array(24).fill(0),Array(24).fill(0))).toEqual([]);
  const activity=[0,0,0,0,3,7,10,7,4,2,4,6,3,1,0,0,0,0,0,0,0,0,0,0];
  const displacement=[0,0,0,0,3,6,9,16,22,24,22,17,12,8,4,3,3,3,3,3,3,3,3,3];
  const points=locateMotionPoints(activity,displacement);
  expect(points.map(point=>point.kind)).toEqual(["onset","peak","rebound","settle"]);
  expect(locateMotionPoints(activity.slice(0,13),displacement.slice(0,13)).map(point=>point.kind))
    .not.toContain("settle");
});

test.each([false,true])("a design revision freezes its collection analysis (with evidence: %s)", async withEvidence => {
  const root=resolve(import.meta.dir,".."), directory=mkdtempSync(resolve(tmpdir(),"director-motion-test-"));
  const app=await createApplication(root,directory,false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project_id}=await call<{id:number}>("createProject",{name:"动作参考测试",goal:"冻结动作快照",script:"参考段"});
    const design=await call<DesignView>("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"initialize",from:"script"}});
    const segment_id=design.state.segments[0]!.id;
    const id=randomUUID();
    const analysis:MotionAnalysis={id:randomUUID(),at:new Date().toISOString(),range:{start:0,end:2,region:[0,0,100,100]},
      frames:48,aspect:16/9,points:[{kind:"rebound",frame:25,thumbnail:"iVBORw0KGgoAAA=",
        ...(withEvidence ? {evidence:{before:{frame:19,thumbnail:"iVBORw0KGgoAAA="},
          after:{frame:31,thumbnail:"iVBORw0KGgoAAA="},reversal:"unconfirmed"}} : {})}]};
    const {json}=await call<{json:string}>("exportAll",{include_logs:false});
    await call("importAll",{json:JSON.stringify({...JSON.parse(json),collections:[{id,kind:"video",title:"动作参考",tags:[],note:"",
      created_at:analysis.at,source:{project_id,project_name:"原片"},media:{file:"a".repeat(64)+".mp4",bytes:10,run_id:1,
        batch_id:"final",label:"原片",offset:0},motion:analysis}]})});
    const attach=(analysis_id:string)=>call<DesignView>("applyDesignSpace",{project_id,expected_revision:design.revision,
      operation:{kind:"motion_reference",segment_id,reference:{collection_id:id,analysis_id,target_start_frame:15}}});
    await expect(attach(randomUUID())).rejects.toThrow("已有变化");
    const attached=await attach(analysis.id);
    expect(attached.state.segments[0]!.motion_reference?.analysis).toEqual(analysis);
    const current=await call<{json:string}>("getDesignCandidateContext",{project_id,segment_id});
    expect(JSON.parse(current.json).segment.motion_reference.points).toEqual([withEvidence ? {kind:"rebound",frame:25,evidence_frames:[19,25,31],screen_reversal:"unconfirmed"} : {kind:"rebound",frame:25}]);
    expect(current.json).not.toContain("thumbnail");
    await call("removeCollection",{id});
    const retained=await call<DesignView>("getDesignSpace",{project_id});
    expect(retained.state.segments[0]!.motion_reference?.analysis.id).toBe(analysis.id);
    const restored=await call<DesignView>("applyDesignSpace",{project_id,expected_revision:retained.revision,
      operation:{kind:"restore",revision:design.revision}});
    expect(restored.state.segments[0]!.motion_reference).toBeUndefined();
  } finally {
    app.raw.close();
  }
});
