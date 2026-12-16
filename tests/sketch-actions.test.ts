import { expect, test } from "bun:test";
import type { SketchDocument, SketchShape } from "../shared/design-sketch";
import { actionPaces, applyMoveAction, authoredMove } from "../shared/sketch-actions";
import { sketchFrameAt } from "../shared/sketch-playback";
import { parseSketchPaper, serializeSketchPaper } from "../shared/sketch-paper";

const circle:SketchShape={id:"ball",kind:"ellipse",name:"球",x:12,y:35,w:20,h:20,rotation:0,fill:"#be623c",
  stroke:"#201919",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
const other={...circle,id:"other",name:"不动的圆",x:32,y:64};
const opening={id:"zero",frame:0,section_id:"one",background:"#ece0ce",lockBackground:false,note:"",shapes:[circle,other]};
const doc:SketchDocument={title:"动作",anchor:null,aspect:"wide",fps:30,frames:91,keyframes:[opening],sections:[{id:"one",start:0,end:1}]};
const arc={target:{x:80,y:45},seconds:2,lift:12,pace:"steady" as const};
test("arc midpoint and endpoint, frame generation and independent elements",()=>{
  const moved=applyMoveAction(doc,"zero","ball",arc,"auto");
  expect(moved.keyframes.map(f=>f.frame)).toEqual([0,60]);
  expect(moved.sections?.[0]?.end).toBe(61);
  expect(sketchFrameAt(moved,30).shapes).toMatchObject([{x:41,y:23},other]);
  expect(sketchFrameAt(moved,60).shapes[0]).toMatchObject({x:70,y:35});
  const faster=applyMoveAction(moved,"zero","ball",{...arc,seconds:1},"unused");
  expect(faster.keyframes.map(f=>f.id)).toEqual(["zero","auto"]);
  expect(faster.sections?.[0]?.end).toBe(31);
  expect(sketchFrameAt(faster,15).shapes[0]).toMatchObject({x:41,y:23});
  const restored=parseSketchPaper(serializeSketchPaper(faster));
  expect(authoredMove(restored,"ball",0)?.to.motion?.path_lift).toBe(12);
  expect(restored).toEqual(faster);
});
test("easing advances faster at first, without changing the path or endpoint",()=>{
  const moved=applyMoveAction(doc,"zero","ball",{...arc,pace:"settle"},"auto");
  expect(sketchFrameAt(moved,30).shapes[0]!.x).toBeGreaterThan(41);
  expect(sketchFrameAt(moved,60).shapes[0]?.motion?.curve).toEqual(actionPaces.settle.curve);
});
test("refuses manual edits, later actions, locked positions and crossing another section",()=>{
  const moved=applyMoveAction(doc,"zero","ball",arc,"auto");
  const end=moved.keyframes[1]!;
  const hand={...moved,keyframes:[opening,{...end,shapes:[end.shapes[0]!,{...other,x:33}]}]};
  expect(()=>applyMoveAction(hand,"zero","ball",arc,"ignored")).toThrow("手动编辑");
  const two=applyMoveAction(moved,"auto","ball",{...arc,seconds:1,target:{x:40,y:65}},"two");
  expect(two.keyframes.map(x=>x.frame)).toEqual([0,60,90]);
  expect(()=>applyMoveAction(two,"zero","ball",arc,"unused")).toThrow("其他动作");
  const locked={...doc,keyframes:[{...opening,shapes:[{...circle,locks:{...circle.locks,position:true}}]}]};
  expect(()=>applyMoveAction(locked,"zero","ball",arc,"auto")).toThrow("未锁定");
  const next={...doc,keyframes:[opening,{...opening,id:"next",section_id:"two",frame:45}],
    sections:[doc.sections![0]!,{id:"two",start:45,end:90}]};
  expect(()=>applyMoveAction(next,"zero","ball",arc,"auto")).toThrow("下一段");
});
