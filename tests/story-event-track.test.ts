import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {compileStoryEventTrack,storyEventTrackSchema} from "../shared/story-event-track";
import {compileStoryRouteClock} from "../shared/story-route-clock";
const root=resolve(import.meta.dir,"..");
const track=JSON.parse(readFileSync(resolve(root,"examples/three-route-benchmark/event-track.json"),"utf8"));
const bindings=JSON.parse(readFileSync(resolve(root,"examples/three-route-benchmark/route-bindings.json"),"utf8"));
const shifted=()=>({...track,events:track.events.map((e:any)=>e.id==="release"?{...e,frame:232}:e)});
test("absolute event tape has deterministic state, explicit causal requirements and route clocks",()=>{
 const first=compileStoryEventTrack(track),second=compileStoryEventTrack(shifted());
 expect(first.at(128).state["fly-container"]).toBe("jar");
 expect(first.at(219).state["fly-container"]).toBe("jar");
 expect(first.at(220).state["fly-container"]).toBeNull();
 expect(second.at(220).state["fly-container"]).toBe("jar");
 expect(second.at(231).state["fly-brightness"]).toBeCloseTo(.15);
 expect(second.at(232).state["fly-container"]).toBeNull();
 expect(second.at(244).state["fly-brightness"]).toBe(1);
 expect(first.at(84).shot).toBe("catch");
 expect(first.at(168).shot).toBe("release");
 expect(second.at(252).shot).toBe("home");
 const sample=second.at(238.5);second.at(333);second.at(13);expect(second.at(238.5)).toEqual(sample);
 for(const route of ["storybook","paper","motion"] as const){
  const a=compileStoryRouteClock(track,bindings,route),b=compileStoryRouteClock(shifted(),bindings,route);
  expect(a.localFrame(220)).toBeCloseTo(b.localFrame(232));
  expect(b.localFrame(220)).toBeLessThan(a.localFrame(220));
  expect(b.globalFrame(b.localFrame(238.5))).toBeCloseTo(238.5);
  for(const f of [0,84,168,252,360])expect(b.localFrame(f)).toBe(f);
 }
 for(const bad of [
  {...track,events:track.events.map((e:any)=>e.id==="release"?{...e,frame:207}:e).sort((a:any,b:any)=>a.frame-b.frame)},
  {...track,events:track.events.map((e:any)=>e.id==="release"?{...e,frame:245}:e)},
  {...track,events:track.events.map((e:any)=>e.id==="capture"?{...e,effects:[{kind:"set",lane:"fly-container",value:"bogus"}]}:e)},
  {...track,events:[...track.events,{...track.events.at(-1),id:"duplicate-walk",frame:252}]},
  {...track,lanes:[...track.lanes,{...track.lanes[0],id:"duplicate-property"}]},
 ])expect(storyEventTrackSchema.safeParse(bad).success).toBe(false);
 const wrong={...bindings,routes:{...bindings.routes,paper:[{event:"release",edge:"start",localFrame:10}]}};
 expect(()=>compileStoryRouteClock(track,wrong,"paper")).toThrow("锚点");
});
test("one design revision saves the shared track, freezes runs, rejects stale and restores backup",async()=>{
 const app=await createApplication(root,testDir("story-event-track"),false);
 const copied=await createApplication(root,testDir("story-event-track-restore"),false);
 try{
  const call=async(n:string,args:unknown={})=>(await app.call(n,args)).data as any;
  const {id:project_id}=await call("createProject",{name:"事件轨",goal:"一份剧情三条路线",script:"小孩释放萤火虫"});
  await call("setProjectFps",{project_id,fps:24});
  for(const s of track.shots)await call("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
  const before=await call("getDesignSpace",{project_id});
  const save=(revision:number,t:any)=>call("applyDesignSpace",{project_id,expected_revision:revision,actor:"user",operation:{kind:"story_event_track",track:{script_version:before.script_version,track:t}}});
  const seed=await save(before.revision,track);
  expect(seed.story_event_status.state).toBe("current");
  const {id:oldRun}=await call("createRun",{project_id});
  const old=JSON.parse((await call("listRuns",{run_id:oldRun})).runs[0].task_pack_json);
  expect(old.story_event_track.track_revision).toBe(seed.revision);
  const edit=await save(seed.revision,shifted());
  await expect(save(seed.revision,track)).rejects.toThrow("已有新修订");
  const {id:newRun}=await call("createRun",{project_id});
  const newPack=JSON.parse((await call("listRuns",{run_id:newRun})).runs[0].task_pack_json);
  expect(compileStoryEventTrack(old.story_event_track.track).eventFrame("release")).toBe(220);
  expect(compileStoryEventTrack(newPack.story_event_track.track).eventFrame("release")).toBe(232);
  expect(JSON.parse((await call("listRuns",{run_id:oldRun})).runs[0].task_pack_json)).toEqual(old);
  expect((await call("listRuns",{run_id:oldRun})).runs[0].drift).toBe("drifted");
  expect((await call("getRunBrief",{run_id:newRun,scene_id:"release"})).story_event_track.scene_events.some((e:any)=>e.id==="release"&&e.frame===232)).toBe(true);
  const backup=await call("exportAll",{include_logs:false});
  await copied.call("importAll",backup);
  expect((await copied.call("getDesignSpace",{project_id})).data).toMatchObject({revision:edit.revision,state:{story_event_track:edit.state.story_event_track}});
  await call("setProjectFps",{project_id,fps:30,reinterpret_existing:true});
  expect((await call("getDesignSpace",{project_id})).story_event_status.state).toBe("stale");
  await expect(call("createRun",{project_id})).rejects.toThrow("剧情事件轨");
  expect(JSON.parse((await call("listRuns",{run_id:oldRun})).runs[0].task_pack_json)).toEqual(old);
 }finally{app.reader.raw.close();app.raw.close();copied.reader.raw.close();copied.raw.close();}
},30000);
