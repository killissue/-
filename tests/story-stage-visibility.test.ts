import {expect,test} from "bun:test";
import {createEmptyStoryStage,storyStageSchema,type StoryStageObject,type StoryStageVector} from "../shared/story-stage";
import {createStoryVisibilityEvaluator,stageVisibilityEvidence} from "../shared/story-stage-visibility";
import {stageAnchors,renderedMemory} from "../shared/rendered-memory";
import {visualMemory} from "../shared/visual-memory";
const object=(id:string,kind:StoryStageObject["kind"],position:StoryStageVector,scale:StoryStageVector,more:Partial<StoryStageObject>={}):StoryStageObject=>({
 id,name:id,kind,position,scale,rotation:[0,0,0],color:"#bbbbbb",keys:[],...more,
});
const stage=(objects:StoryStageObject[],camera={position:[0,.9,8] as StoryStageVector,target:[0,.9,0] as StoryStageVector,fov:40,keys:[]},duration=3)=>storyStageSchema.parse({...createEmptyStoryStage(),duration,camera,objects});
const find=(e:ReturnType<typeof stageVisibilityEvidence>,id:string)=>e.find(x=>x.id===id)!;

test("实际透明之外的精确三角形：锥体盒代理命中不能冒充遮挡",()=>{
 const cone=object("cone","cone",[0,0,0],[2,2,2],{physics:{mode:"static",collider:{kind:"box",center:[0,.5,0],size:[1,1,1]}}});
 const clear=object("ball","sphere",[.9,.75,-2],[.3,.3,.3]);
 const safe=find(stageVisibilityEvidence(stage([cone,clear]),0,16/9),"object:ball");
 expect(safe.visibility).toBe("visible");expect(safe.visibility_basis).toBe("exact_mesh_ray");
 const blocked=find(stageVisibilityEvidence(stage([cone,{...clear,position:[0,.75,-2]}]),0,16/9),"object:ball");
 expect(blocked.visibility).toBe("occluded");expect(blocked.occluder).toBe("cone");
 expect(blocked.occluder_depth_m!).toBeLessThan(blocked.depth_m!);
});

test("演员走位真实渲染网格遮挡、部分露出和再出现，重复跳时结果一致",()=>{
 const wall=object("wall","box",[0,0,0],[1.35,2.2,.45]);
 const walker=object("walker","actor",[-2.5,0,-1.6],[1,1,1],{
  rotation:[0,90,0],gesture:"walk",keys:[{time:3,position:[2.5,0,-1.6],rotation:[0,90,0]}],
 });
 const s=stage([wall,walker],{position:[0,1.4,8],target:[0,1,0],fov:40,keys:[]});
 const evaluator=createStoryVisibilityEvaluator(s,16/9);
 try{
  const a=find(evaluator.sample(0),"actor:walker");
  const partial=find(evaluator.sample(1),"actor:walker");
  const hidden=find(evaluator.sample(1.5),"actor:walker");
  const after=find(evaluator.sample(2.5),"actor:walker");
  expect(a.visibility).toBe("visible");expect(partial.visibility).toBe("visible");
  expect(partial.mesh_samples?.visible).toBeGreaterThan(0);expect(partial.mesh_samples?.occluded).toBeGreaterThan(0);
  expect(hidden.visibility).toBe("occluded");expect(hidden.occluder).toBe("wall");
  expect(hidden.mesh_samples?.visible).toBe(0);expect(hidden.mesh_samples?.occluded).toBeGreaterThan(0);
  expect(find(evaluator.sample(1.5),"joint:walker:head").occluder).toBe("wall");
  expect(after.visibility).toBe("visible");expect(find(evaluator.sample(1.5),"actor:walker")).toEqual(hidden);
 }finally{evaluator.dispose();}
 const tracks=renderedMemory({run:1,fps:12,clips:[{scene:"s",view:"shot",start:0,stage:s,aspect:16/9,frames:36}]});
 const visible=tracks.samples[0]!.entities.find(x=>x.id==="actor:walker")!;
 expect(visible.visibility).toBe("visible");
 const blocked=tracks.samples[18]!.entities.find(x=>x.id==="actor:walker")!;
 expect(blocked.visibility).toBe("occluded");expect(blocked).not.toHaveProperty("velocity");
 const report=visualMemory(tracks,1,12,[{scene:"s",start:0,end:36}],"s");
 expect(report.visibilityEvents.filter(e=>e.id==="actor:walker").map(e=>e.kind)).toEqual(["occlusion_enter","occlusion_exit"]);
 expect(report.comparisons.filter(c=>c.id==="actor:walker"&&c.visibilityEvent).every(c=>c.review.length===0)).toBe(true);
});

test("出画单独登记且不破坏旧 preview 投影接口；无可验证 GLB 网格保守 unknown",()=>{
 const outside=object("outside","box",[0,0,50],[1,1,1]);
 const outStage=stage([outside]);
 expect(stageAnchors(outStage,0,16/9)).toEqual([]);
 expect(find(stageVisibilityEvidence(outStage,0,16/9),"object:outside")).toMatchObject({visibility:"out_of_frame",visibility_basis:"anchor_frustum"});
 const model=object("unverified","model",[0,1,-4],[1,1,1],{model:{
   resource_id:"glb",ref:"/guides/design-assets/glb/model.glb",sha256:"a".repeat(64),bytes:128,
 }});
 const target=object("target","sphere",[0,.75,-2],[.3,.3,.3]);
 const possible=stageVisibilityEvidence(stage([model,target]),0,16/9);
 expect(find(possible,"object:unverified").visibility).toBe("unknown");
 expect(find(possible,"object:target")).toMatchObject({visibility:"unknown",visibility_basis:"unverified_model"});
 const blocked=stageVisibilityEvidence(stage([model,target,object("wall","box",[0,0,0],[2,2,.4])]),0,16/9);
 expect(find(blocked,"object:target")).toMatchObject({visibility:"occluded",occluder:"wall"});
 expect(find(blocked,"object:unverified").visibility).toBe("unknown");
});

test("遮挡跟随求值后的关键帧尺寸和位置而非原始位置",()=>{
 const wall=object("wall","box",[3,0,0],[1,2,.4],{keys:[{time:1,position:[0,0,0],rotation:[0,0,0]}]});
 const target=object("target","box",[0,.4,-2],[.3,.5,.3]);
 const s=stage([wall,target]);
 expect(find(stageVisibilityEvidence(s,0,16/9),"object:target").visibility).toBe("visible");
 expect(find(stageVisibilityEvidence(s,1,16/9),"object:target")).toMatchObject({visibility:"occluded",occluder:"wall"});
});
