import {test,expect} from "bun:test";
import {sketchDocumentSchema,sketchKeyframeSchema,type SketchDocument} from "../shared/design-sketch";
import {blankDesign} from "../shared/design-space";
import {sketchDrawingOperation,updateDrawing} from "../shared/draw-sketch";
import {sketchBaseFrameAt,sketchFrameAt} from "../shared/sketch-playback";
import {parseSketchPaper,serializeSketchPaper} from "../shared/sketch-paper";
import {bindScript,preset,pruneBindings,sample,settledFrame,staggerFileSchema,type MotionScript} from "../shared/sketch-scripts";

const shapes=["left","right"].map((id,i)=>({
  id,name:id,kind:"rect" as const,x:10+50*i,y:10,w:6,h:70,opacity:80,rotation:0,fill:"#ffeeaa",stroke:"#000000",
  border:false,shadow:false,text:"",note:"",locks:{position:false,color:false,order:false},
}));
const first={id:"key",frame:0,shapes,background:"#000000",lockBackground:false,note:""};
const base:SketchDocument={title:"灯柱",anchor:null,aspect:"wide",fps:30,frames:90,keyframes:[first]};
const script:MotionScript={id:"lights",anchor_id:first.id,targets:["left","right"],effect:"lamp",params:preset(0)};

test("four timing studies match their 14-element reference samples and settle in all directions",()=>{
  [0.56875,0.3884079314882129,0.2646996530143174,0.40276013474281563].forEach((expected,i)=>{
    expect(sample(preset(i),3,24)).toBeCloseTo(expected,12);
    for(const direction of ["forward","back","out","in"] as const)for(const n of [1,2,7,14]){
      const p={...preset(i),direction};
      const end=settledFrame(p,n);
      const min=(frame:number)=>Math.min(...Array.from({length:n},(_,index)=>sample(p,index,frame,n)));
      expect(min(end)).toBeCloseTo(1,9);
      expect(min(end-1)).toBeLessThan(1-1e-9);
    }
  });
});
test("native scripts survive paper exchange, never mutate stored keys and can be bypassed",()=>{
  expect(parseSketchPaper(serializeSketchPaper(base))).toEqual(base);
  for(const effect of ["lamp","blind","fade"] as const){
    const doc=bindScript(base,{...script,effect});
    const copy=parseSketchPaper(serializeSketchPaper(doc));
    expect(copy).toEqual(doc);
    for(let frame=0;frame<doc.frames;frame++)sketchKeyframeSchema.parse(sketchFrameAt(copy,frame));
    expect(sketchFrameAt(copy,10)).not.toEqual(first);
    expect(sketchBaseFrameAt(copy,10)).toEqual(first);
    expect(doc.keyframes).toEqual([first]);
    const bypass=bindScript(doc,{...script,effect,params:{...script.params,on:false}});
    expect(sketchFrameAt(bypass,10)).toBe(first);
  }
});
test("scripts respect locks, section gaps and repeated layer identifiers in other sections",()=>{
  const locked={...shapes[0]!,locks:{position:true,color:false,order:false}};
  const doc=bindScript({...base,sections:[{id:"a",start:0,end:2},{id:"b",start:40,end:60}],
    keyframes:[{...first,section_id:"a",shapes:[locked,shapes[1]!]},{...first,id:"other",frame:40,section_id:"b"}]},script);
  expect(doc.sections?.[0]?.end).toBe(26);
  expect(sketchFrameAt(doc,0).shapes[0]).toBe(locked);
  expect(sketchFrameAt(doc,0).shapes[1]?.h).toBe(2);
  expect(sketchFrameAt(doc,26).shapes).toEqual([]);
  expect(sketchFrameAt(doc,40).shapes).toEqual(shapes);
  expect(sketchDocumentSchema.safeParse(doc).success).toBe(true);
});
test("reject stale bindings, overlapping drivers, injected properties and invalid timing",()=>{
  for(const targets of [["left","left"],["missing"],[]]){
    expect(sketchDocumentSchema.safeParse({...base,motion_scripts:[{...script,targets}]}).success).toBe(false);
  }
  expect(sketchDocumentSchema.safeParse({...base,motion_scripts:[script,{...script,id:"other"}]}).success).toBe(false);
  const doc=bindScript(base,script);
  expect(pruneBindings({...doc,keyframes:[{...first,shapes:shapes.slice(1)}]}).motion_scripts?.[0]?.targets).toEqual(["right"]);
  expect(pruneBindings({...doc,keyframes:[{...first,shapes:[]}]}).motion_scripts).toBeUndefined();
  const file={format:"forma-stagger-study/1" as const,params:preset(1)};
  expect(staggerFileSchema.parse(file)).toEqual(file);
  for(const patch of [{duration:0},{start:-1},{gap:Infinity},{on:1},{code:"arbitrary"},{curve:3.5}]){
    expect(staggerFileSchema.safeParse({...file,params:{...file.params,...patch}}).success).toBe(false);
  }
});
test("AI drawing at an interpolated frame edits the base and applies the motion exactly once",()=>{
  const state=blankDesign();
  const doc=bindScript({...base,keyframes:[first,{...first,id:"end",frame:40,shapes:shapes.map(s=>({...s,h:50}))}]},script);
  state.sketches=[{id:"paper",revision:1,sketch:doc}];
  function run(step:unknown,revision:number){
    updateDrawing(state,sketchDrawingOperation.parse({kind:"sketch_draw",session_id:"draw",sketch_id:"paper",step}),"ai",revision);
  }
  run({phase:"begin"},2);
  run({phase:"stroke",frame:10,step_id:"a",label:"改名",updates:[{id:"left",changes:{name:"主灯"}}]},3);
  const next=state.sketches[0]!.sketch;
  expect(next.keyframes[1]?.shapes[0]?.h).toBe(65);
  expect(sketchFrameAt(next,10).shapes[0]?.h).toBe(sketchFrameAt(doc,10).shapes[0]?.h);
});
