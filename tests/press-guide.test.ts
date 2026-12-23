import {expect, test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {resolveMotionJob} from "../scripts/lib/motion-run.mjs";
import {parsePreferences} from "../shared/preferences";
import {projectResourceWorkflow} from "../shared/scene-resources";
import profile from "../shared/press-play.json";

test("Press Play 只在主动挂载的场景提供参考，取消后原执行单保留引用",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("press-guide"));
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const guide_id="scene/press-play";
    const {guides}=await call("listGuides",{query:"Press Play"});
    expect(guides.map((g:{id:string})=>g.id)).toEqual([guide_id]);
    expect((await call("getPreferences",{})).preferences).not.toHaveProperty("motion_baseline");
    const {id:project_id}=await call("createProject",{name:"节奏对照"});
    await call("setProjectFps",{project_id,fps:24});
    const input={project_id,dur_frames:96,intent:"光柱依次升起",motion:"缓慢上升，不回弹"};
    const {id:scene_id}=await call("upsertScene",{...input,slug:"ring",title:"光环"});
    await call("upsertScene",{...input,slug:"hold",title:"静止"});
    const args={project_id,scene_id,guide_id};
    const snapshot=async()=>(await call("createRun",{project_id})).id;
    const focus=(run_id:number,scene_id="ring")=>call("getRunFocus",{run_id,scene_id});
    const before=await snapshot();
    await call("attachSceneGuide",args);
    await call("attachSceneGuide",args);
    const during=await snapshot();
    await call("detachSceneGuide",args);
    const after=await snapshot();
    for(const result of [await focus(before),await focus(after),await focus(during,"hold")]){
      expect(result.guidance).toBeUndefined();
      expect(result.scene_plan.plan).not.toHaveProperty("motion_baseline");
    }
    const shot=await focus(during);
    const {guides:refs,...rest}=shot.scene_plan.plan;
    expect(refs).toHaveLength(1);
    expect(refs[0].id).toBe(guide_id);
    expect({...rest,guides:[]}).toEqual((await focus(before)).scene_plan.plan);
    expect(shot.guidance.items).toHaveLength(1);
    const [guide]=shot.guidance.items;
    expect(guide.truncated).toBe(false);
    for(const text of ["节奏","运动","镜头","群组",profile.bpm+" BPM",profile.array.letterBeats+" 拍","1/"+Math.round(1/profile.shutterSeconds)+" 秒","forma-choreography"])
      expect(guide.excerpt).toContain(text);
    const report=await call("getChainReport",{run_id:during});
    expect(report.rings.find((r:{ring:string})=>r.ring==="scene").observed.evidence.join(" ")).toContain("Press Play");
    expect(report.rings.find((r:{ring:string})=>r.ring==="resources").state).toBe("pending");
    const job={scene:"resonance",scene_id:"ring",bpm:106,samples:3};
    for(const run_id of [before,during,after]){
      const result=await resolveMotionJob({...job,run_id},call);
      expect(result.spec).toEqual({scene:"resonance",bpm:106,samples:3,frames:96,fps:24});
    }
  } finally {app.reader.raw.close();app.raw.close();}
},30000);

test("旧偏好与旧执行单能读取，旧全片设置不能自动挂载参考", async()=>{
  expect(parsePreferences('{"theme":"dark","motion_baseline":"press-play"}')).toMatchObject({theme:"dark"});
  expect(projectResourceWorkflow.parse({project_id:1,motion:{mode:"press-play"}}).resource).toBeUndefined();
  const read=async()=>({scene:{fps:24,plan:{dur:96,motion_baseline:{mode:"light",provider:"forma-choreography",
    version:"local-1",bpm:107,origin:1,shutterSeconds:1/140,samples:12,previewSamples:3}}}});
  const job={scene:"resonance",scene_id:"ring",run_id:1,range:[0,8]};
  expect((await resolveMotionJob(job,read)).spec).toMatchObject({fps:24,frames:96,bpm:107,samples:3});
  await expect(resolveMotionJob({...job,fps:60},read)).rejects.toThrow("帧率");
});
