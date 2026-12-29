import {expect,test} from "bun:test";
import {blank} from "../client/src/sketch/canvas-helpers";
import {previewLayers} from "../shared/sketch-batch";
import {activate,addBoard,boards,groupSelection,place,propagate,removeActive} from "../shared/sketch-boards";
import {serializeSketchPaper,parseSketchPaper} from "../shared/sketch-paper";
import {sketchWriteDocumentSchema} from "../shared/sketch-write-validation";
const d=blank();
const frame=previewLayers(d.keyframes[0]!,[0,20,40].map((x,i)=>({op:"create",id:"s"+i,set:{x}})));
const page={...d,keyframes:[frame],anchor:{kind:"frame" as const,frame:1}};
test("portable workspace preserves coordinates, editable timelines and strips all project anchors",()=>{
 const a=place(addBoard(page,"b","copy"),"root",-1280,300);
 const result=parseSketchPaper(serializeSketchPaper(a));
 expect(boards(result).map(b=>[b.x,b.y,b.paper.anchor])).toEqual([[1120,0,null],[-1280,300,null]]);
 expect(activate(result,"root").keyframes).toEqual(result.keyframes);
 expect(sketchWriteDocumentSchema.safeParse(result).success).toBe(true);
 result.workspace!.id="root";
 expect(sketchWriteDocumentSchema.safeParse(result).success).toBe(false);
});
test("instance changes respect locks, independent geometry and source removal",()=>{
 const old=activate(addBoard(page,"b","linked"),"root");
 const next=structuredClone(old);
 next.workspace!.others[0]!.paper.keyframes[0]!.shapes[1]!.locks.color=true;
 for(const s of next.keyframes[0]!.shapes){s.fill="#118877";s.x=7}
 const updated=propagate(next,old);
 const child=updated.workspace!.others[0]!.paper.keyframes[0]!.shapes;
 expect(child[0]!.fill).toBe("#118877");
 expect(child[0]!.x).toBe(0);
 expect(child[1]!.fill).toBe(frame.shapes[1]!.fill);
 const detached=removeActive(updated);
 expect(detached.keyframes[0]!.shapes[0]!.instance).toBeUndefined();
 expect(detached.keyframes[0]!.shapes[0]!.fill).toBe("#118877");
});
test("wrap and unwrap whole nested groups without reordering layers",()=>{
 const one=groupSelection(frame.shapes,["s0","s1"],"inner");
 const two=groupSelection(one,["s1","s2"],"outer");
 expect(two.map(s=>s.groups)).toEqual([["outer","inner"],["outer","inner"],["outer"]]);
 expect(groupSelection(two,["s0"])).toEqual(one);
});
