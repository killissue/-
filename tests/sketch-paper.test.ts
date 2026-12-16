import { expect, test } from "bun:test";
import type { SketchDocument, SketchShape } from "../shared/design-sketch";
import { copySketchKeyframe, parseSketchPaper, serializeSketchPaper } from "../shared/sketch-paper";

const shape:SketchShape={
  id:"disk", kind:"ellipse", name:"圆", x:15,y:10,w:30,h:20,rotation:0,fill:"#bf5b36",stroke:"#241819",
  border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false},
  motion:{kind:"fall",curve:[0,0,1,1],gravity:4,bounce:.5},
};
const frame={id:"zero",frame:0,section_id:"first",background:"#ece0ce",lockBackground:false,note:"原稿",shapes:[shape]};
const second={...frame,id:"second-frame",frame:60,section_id:"second"};
const doc:SketchDocument={title:"纸上轨道",anchor:{kind:"segment",segment_id:"origin"},aspect:"wide",fps:30,frames:90,
  keyframes:[frame,second],sections:[{id:"first",start:0,end:30},{id:"second",start:60,end:90}]};

test("exact frame copy keeps layer identity, drops incoming motion and never overwrites",()=>{
  const next=copySketchKeyframe(doc,frame,42,"copy");
  expect(next.keyframes.map(f=>f.frame)).toEqual([0,42,60]);
  expect(next.keyframes[1]?.shapes[0]?.id).toBe("disk");
  expect(next.keyframes[1]?.shapes[0]?.motion).toBeUndefined();
  expect(next.keyframes[0]?.shapes[0]?.motion?.kind).toBe("fall");
  expect(next.sections?.[0]?.end).toBe(42);
  expect(()=>copySketchKeyframe(next,frame,42,"different")).toThrow("已有关键帧");
  expect(()=>copySketchKeyframe(doc,frame,61,"bad")).toThrow("不能跨");
});
test("design data preserves animation and shape order without carrying another project's links",()=>{
  const top={...shape,id:"front"};
  const draft={...doc,keyframes:[{...frame,shapes:[shape,top],layer_relations:[{front:"front",behind:"disk",source:{graph_revision:3,edge_id:"a"}}]},second]};
  const restored=parseSketchPaper(serializeSketchPaper(draft));
  expect(restored.anchor).toBeNull();
  expect(restored.keyframes[0]?.layer_relations).toEqual([{front:"front",behind:"disk"}]);
  expect(restored.keyframes[0]?.shapes).toEqual([shape,top]);
  expect(restored.sections).toEqual(draft.sections);
  expect(()=>parseSketchPaper('{"format":"incorrect","sketch":{}}')).toThrow("请选择");
});
