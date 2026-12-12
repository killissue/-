import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { locateWholeFrame, parseTimeline } from "../shared/review-timeline";
import { sceneExportRanges } from "../shared/scene-export.mjs";

const root = resolve(import.meta.dir, "..");
const base = { style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[] };

test("whole-frame targets use exact moments and a contiguous, unambiguous source range", () => {
  const timeline = parseTimeline(JSON.stringify({fps:30,scenes:[
    {id:"head",dur:60},{id:"center",dur:60,moments:{impact:30}},{id:"tail",dur:60},
  ]}));
  expect(locateWholeFrame("center.impact+2",timeline,{covers:["center"]})).toEqual({kind:"frame",frame:92,media_time:32/30});
  expect(locateWholeFrame("center.impact+2",timeline,{covers:["tail"]})).toBeNull();
  expect(locateWholeFrame("head.start",timeline,{covers:["head","tail"]})).toBeNull();
  expect(locateWholeFrame("head.start",timeline,{covers:["head","tail"],full_timeline:true})).toEqual({kind:"frame",frame:0,media_time:0});
  expect(locateWholeFrame("center.unknown",timeline,{covers:[]})).toBeNull();
  expect(locateWholeFrame("center",timeline,{covers:[]})).toBeNull();
});

test("scene clips use exact output-frame intervals and refuse nonintegral cuts", () => {
  expect(sceneExportRanges([{id:"head",dur:60},{id:"center",dur:40}],30,60)).toEqual([
    {scene_id:"head",first_frame:0,end_frame:120,frames:120},{scene_id:"center",first_frame:120,end_frame:200,frames:80},
  ]);
  expect(() => sceneExportRanges([{id:"head",dur:1}],60,30)).toThrow("不能对齐");
});

test("scoped current-version discussion stays bounded and the final write rejects a stale discussion head", async () => {
  const working = testDir("revision-handoff");
  const proof = resolve(working,"试跑证据"); mkdirSync(proof);
  copyFileSync(resolve(root,"tests/fixtures/review-sample.webm"),resolve(proof,"source.webm"));
  const app = await createApplication(root,resolve(working,"data"),false,{ libraryDir:working });
  const call = async (name:string,args:unknown) => (await app.call(name,args)).data as Record<string,any>;
  try {
    const {id:project_id}=await call("createProject",{name:"精简交接",goal:"分开当前跟进和历史",script:"整片原稿不应注入"});
    await call("upsertScene",{...base,project_id,slug:"other",title:"其他场",dur_frames:30,intent:"无关上下文"});
    await call("upsertScene",{...base,project_id,slug:"target",title:"目标场",dur_frames:60,intent:"目标动作",marks:[{name:"impact",frame:15,note:"当前场景标记"}]});
    const {id:run_id}=await call("createRun",{project_id});
    await call("claimRun",{id:run_id,claimed_by:"test"});await call("startRun",{id:run_id});
    const {batch_id}=await call("addRunBatch",{run_id,covers:["target"],outputs:[{label:"镜头",ref:"viz3d-run/source.webm"}]});
    const {id}=await call("createAnnotation",{project_id,run_id,batch_id,output_label:"镜头",address:"target.impact+2",kind:"change",text:"v1 的要求"});
    const comment = (req_version:number,body:string) => call("addAnnotationComment",{annotation_id:id,req_version,body});
    await comment(1,"旧版跟进：必须加光晕");
    await call("updateAnnotationRequirement",{id,text:"v2 的要求",expected_req_version:1});
    const notes=[await comment(2,"这条只在展开下一页时显示"),await comment(2,"第一条短讨论"),await comment(2,"长".repeat(600)),await comment(2,"本轮不允许光晕")];
    const from = (extra={}) => call("getRunFocus",{run_id,annotation_id:id,...extra});
    const focus=await from();
    expect(focus.target).toEqual({kind:"frame",frame:47,media_time:17/30});
    expect(focus.annotation.anchor).toBeNull();
    expect(focus.discussion).toMatchObject({head:notes[3]!.id,total:4,omitted:1,next_before:notes[1]!.id});
    expect(focus.discussion.notes[1]).toMatchObject({truncated:true,body:"长".repeat(480)});
    expect(JSON.stringify(focus)).not.toContain("旧版跟进");
    expect((await from({discussion_full:true})).discussion.notes[1].body).toHaveLength(600);
    expect((await from({discussion_before:notes[1]!.id,discussion_full:true})).discussion.notes[0].body).toContain("下一页");
    const scope=await call("getRunFocus",{run_id,scene_id:"target"});
    expect(scope.scene_plan.plan.marks[0].name).toBe("impact");
    expect(JSON.stringify(scope)).not.toContain("无关上下文");
    expect(JSON.stringify(scope)).not.toContain("整片原稿");
    const locked=await call("getRunRevisionPlan",{run_id,annotation_ids:[id]});
    expect(locked.targets[String(id)]).toEqual(focus.target);
    expect(locked.discussion[String(id)]).toEqual(focus.discussion);
    const fresh = await comment(2,"核验期间新增的跟进");
    const publishWith = (head:number) => call("addRunBatch",{run_id,responds_to:[id],response_versions:{[id]:2},
      response_discussion_heads:{[id]:head}, outputs:[{label:"回应",ref:"worked.mp4"}]});
    await expect(publishWith(locked.discussion[String(id)].head)).rejects.toThrow("有新的跟进");
    expect((await call("listAnnotations",{run_id})).annotations[0].status).toBe("open");
    await publishWith(fresh.id);
    expect((await call("listAnnotations",{run_id})).annotations[0].status).toBe("addressed");
  } finally { app.reader.raw.close(); app.raw.close(); }
});
