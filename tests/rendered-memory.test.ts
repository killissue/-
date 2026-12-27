import {test,expect} from "bun:test";
import {createDemoStoryStage} from "../shared/story-stage";
import {stageAnchors,renderedMemory} from "../shared/rendered-memory";
import {visualMemory} from "../shared/visual-memory";

test("影棚投影、骨骼与草图共用全片帧号，速度仅从同片连续记录推导",()=>{
 const stage=createDemoStoryStage();
 const scene="s",view="shot";
 const sketch={run:2,fps:30,frames:[[{id:"shape:a",kind:"object",position:[.2,.4]}]]};
 const tracks=renderedMemory({run:2,fps:30,clips:[
  {scene,view,start:6,sketch},{scene,view,start:7,stage,aspect:16/9,frames:3}
 ]});
 const rows=tracks.samples;
 expect(rows.map(r=>r.frame)).toEqual([6,7,8,9]);
 const first=rows[1]!.entities;
 expect(first.some(e=>e.id==="joint:actor:leftHand")).toBe(true);
 expect(first.some(e=>e.id==="actor:actor"&&e.state==="walk")).toBe(true);
 expect(first.some(e=>e.id==="object:post")).toBe(true);
 expect(rows[2]!.entities.find(e=>e.id==="actor:actor")).toHaveProperty("velocity");
 expect(visualMemory(tracks,2,30,[{scene,start:0,end:10}],scene).comparisons.length).toBeGreaterThan(0);
 expect(()=>renderedMemory({run:3,fps:30,clips:[{scene,view,start:6,sketch}]})).toThrow();
 expect(()=>renderedMemory({run:2,fps:30,clips:[{scene,view,start:7,stage,aspect:1,frames:300}]})).toThrow();
});
test("相机背后的物体不生成画面位置",()=>{
 const stage=createDemoStoryStage();
 stage.objects=[{...stage.objects[0]!,position:[0,0,50],keys:[]}];
 expect(stageAnchors(stage,0,16/9)).toEqual([]);
});
