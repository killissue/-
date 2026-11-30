import { expect, test } from "bun:test";
import { sketchDocumentSchema, type SketchDocument, type SketchShape } from "../shared/design-sketch";
import { sketchEditSpace, sketchFrameAt, sketchRenderFrames } from "../shared/sketch-playback";

const rect: SketchShape = { id:"old",kind:"rect",name:"原动画",x:10,y:10,w:20,h:20,rotation:0,fill:"#88aacc",stroke:"#000000",
  border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false} };
const old = { id:"zero", frame:0, background:"#263B52", lockBackground:false, note:"", shapes:[rect] };
const legacy: SketchDocument = { title:"五秒", anchor:null, aspect:"wide", fps:30, frames:150, keyframes:[old] };

test("reserve ends at ten seconds without changing the original five seconds", () => {
  expect(sketchRenderFrames(legacy)).toBe(150);
  const extended = sketchDocumentSchema.parse(sketchEditSpace(legacy,300));
  expect(sketchRenderFrames(extended)).toBe(150);
  expect(sketchFrameAt(extended,149).shapes).toEqual([rect]);
  expect(sketchFrameAt(extended,150).shapes).toEqual([]);
  expect(sketchFrameAt(extended,240).shapes).toEqual([]);
  expect(sketchEditSpace(extended,450).sections).toEqual(extended.sections);
});

test("new section preserves the internal gap, stops at 9 seconds and uses the endpoint for interpolation", () => {
  const extended = sketchEditSpace(legacy,300);
  const newShape={ ...rect, id:"fresh", name:"新元素", x:20 };
  const finished = sketchDocumentSchema.parse({
    ...extended, sections:[...extended.sections!,{id:"new-section",start:240,end:270}],
    keyframes:[...extended.keyframes,{ ...old,id:"eight",section_id:"new-section",frame:240,shapes:[newShape] },
      { ...old,id:"nine",section_id:"new-section",frame:270,shapes:[{...newShape,x:50}] }],
  });
  expect(sketchRenderFrames(finished)).toBe(270);
  expect(sketchFrameAt(finished,149).shapes[0]?.id).toBe("old");
  expect(sketchFrameAt(finished,239.8).shapes).toEqual([]);
  expect(sketchFrameAt(finished,240).shapes).toEqual([newShape]);
  expect(sketchFrameAt(finished,255).shapes[0]?.x).toBe(35);
  expect(sketchFrameAt(finished,269).shapes[0]?.x).toBe(49);
  expect(sketchFrameAt(finished,275).shapes).toEqual([]);
  expect(sketchDocumentSchema.safeParse({...finished,sections:[{id:"zero",start:0,end:250},finished.sections![1]]}).success).toBe(false);
});
