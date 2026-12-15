import {test,expect} from "bun:test";
import {sketchDocumentSchema,type SketchShape,type SketchDocument} from "../shared/design-sketch";
import {blendShape,sketchFrameAt} from "../shared/sketch-playback";
import {linearMotion,progressAt,fallTiming,motionReferences} from "../shared/sketch-motion";
const start:SketchShape={id:"ball",name:"球",kind:"ellipse",x:0,y:0,w:10,h:10,rotation:0,
 fill:"#ffffff",stroke:"#000000",opacity:100,border:false,shadow:false,text:"",note:"",
 locks:{position:false,color:false,order:false}};
const end={...start,x:80,y:50};
const frame={id:"a",frame:0,background:"#223344",note:"",lockBackground:false,shapes:[start]};
function doc(to:SketchShape):SketchDocument{return {title:"落地",fps:30,aspect:"wide",anchor:null,frames:60,keyframes:[frame,{...frame,frame:30,id:"b",shapes:[to]}]}}
test("横轴解时间，保留线性默认值和关键帧边界",()=>{
  expect(sketchFrameAt(doc(end),15).shapes[0]?.x).toBe(40);
  expect(progressAt(.5,[0,0,0,1])).toBeCloseTo(.89,2);
  const to:SketchShape={...end,motion:{...linearMotion,curve:[.6,0,.9,.4]}};
  expect(sketchFrameAt(doc(to),15).shapes[0]!.x).toBeLessThan(25);
  expect(sketchFrameAt(doc(to),30).shapes[0]).toEqual(to);
  expect(sketchDocumentSchema.safeParse(doc({...to,motion:{...linearMotion,bounce:1}})).success).toBe(false);
});
test("重力以时间计算，落地回弹后停稳，抛物线按给定两端反算",()=>{
 const m={...linearMotion,kind:"fall" as const,gravity:4,bounce:.5};
 const landing={...end,motion:m};
 const at=(seconds:number)=>blendShape(start,landing,seconds/2,2).y;
 expect(fallTiming(50,2,m).impact).toBe(.5);
 expect(at(.25)).toBeCloseTo(12.5);
 expect(at(.5)).toBeCloseTo(50);
 expect(at(.75)).toBeCloseTo(37.5);
 expect(at(1.75)).toBe(50);
 expect(at(2)).toBe(50);
 expect(fallTiming(50,.5,m).gravity).toBeCloseTo(36);
 expect(blendShape(end,{...end,motion:{...m,kind:"arc",gravity:2}},.5,1).y).toBe(25);
});
test("画面批注运动快照与草图每帧一致，不跨片段关联",()=>{
 const d=doc({...end,motion:{...linearMotion,kind:"fall",curve:[.2,.1,.3,.8]}});
 const [r]=motionReferences(d,"demo",7);
 for(let i=0;i<=30;i++)expect(blendShape(r!.from,r!.to,i/30,1)).toEqual(sketchFrameAt(d,i).shapes[0]!);
 d.keyframes[1]!.section_id="new";
 expect(motionReferences(d,"demo",7)).toHaveLength(0);
});
