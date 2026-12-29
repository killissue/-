import {expect,test} from "bun:test";
import {arrangeLayers,inspectLayers,previewLayers,translateLayers} from "../shared/sketch-batch";
import {parseSketchPaper,serializeSketchPaper} from "../shared/sketch-paper";
import {blank} from "../client/src/sketch/canvas-helpers";
const doc=blank(),empty=doc.keyframes[0]!;
const source=previewLayers(empty,[0,30,80].map((x,i)=>({op:"create",id:"s"+i,set:{x}})));
test("batch rejects invalid writes without touching the source",()=>{
 for(const set of [{x:95},{unknown:"discard"},{kind:"line"},{id:"other"},{image:{src:"https://example.com"}}]){
  expect(()=>previewLayers(source,[{op:"update",id:"s0",set:{x:5}},{op:"update",id:"s1",set}])).toThrow();
 }
 expect(source.shapes[0]?.x).toBe(0);
 expect(()=>previewLayers(source,[{op:"create",id:"s1"}])).toThrow();
 const locked=structuredClone(source);locked.shapes[0]!.locks={position:true,order:true,color:true};
 for(const op of [{id:"s1",z:0},{id:"s0",set:{fill:"#123456"}},{id:"s0",set:{x:4}}])
  expect(()=>previewLayers(locked,[{op:"update",...op}])).toThrow();
});
test("distribution, common clamping, layer order",()=>{
 const ids=source.shapes.map(s=>s.id);
 const arranged=previewLayers(source,arrangeLayers(source,ids,"dx"));
 expect(arranged.shapes.map(s=>s.x)).toEqual([0,40,80]);
 expect(translateLayers(source.shapes,ids,9,-17).map(s=>[s.x,s.y])).toEqual([[0,0],[30,0],[80,0]]);
 expect(inspectLayers(previewLayers(source,[{op:"update",id:"s2",z:0}]))[0]?.id).toBe("s2");
});
test("editable vector, mask and typography survive export",()=>{
 const frame=previewLayers(empty,[
  {op:"create",id:"art",set:{vector:{points:[[0,0],[50,70],[100,0]],width:3,smooth:true,closed:false}}},
  {op:"create",id:"photo",set:{image:{src:"data:image/png;base64,iVBORw0KGgo=",ratio:1.25,x:12,y:77,zoom:2,mask:"ellipse"}}},
  {op:"create",id:"title",set:{kind:"text",font:"KaiTi",letterSpacing:3,text:"观察"}}
 ]);
 expect(parseSketchPaper(serializeSketchPaper({...doc,keyframes:[frame]})).keyframes[0]).toEqual(frame);
});
import {snapMotion} from "../shared/sketch-snap";
test("smart snap uses screen tolerance, fixed centre, gaps and common motion",()=>{
 const items=source.shapes;
 const snap=(dx:number)=>snapMotion(items,["s1"],dx,0,1000,500);
 expect(snap(9.8).dx).toBe(10);
 expect(snap(9.4).dx).toBe(9.4);
 expect(snap(-9.8).dx).toBe(-10);
 const equal=snapMotion(items.map((s,i)=>i===2?{...s,x:74}:s),["s1"],7.2,0,1000,500);
 expect(equal.dx).toBe(7);
 expect(equal.guides.filter(g=>g.gap===17)).toHaveLength(2);
 expect(snapMotion(items,["s0","s1"],24.9,0,1000,500).dx).toBe(25);
});
