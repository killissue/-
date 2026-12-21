import {contextHub} from "../runtime/context-hub";
import {defaults as baselineRules} from "../shared/consistency";
import { expect,test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import {
  defaultSketchPrimitive,defaultSketchSurface,motionReferenceSchema,sketchDocumentSchema,sketchShapeSchema,
  type SketchDocument,type SketchKeyframe,type SketchShape,
} from "../shared/design-sketch";
import { blankDesign,designOperationSchema,designStateSchema } from "../shared/design-space";
import { sketchDrawingOperation,updateDrawing } from "../shared/draw-sketch";
import { copySketchKeyframe,parseSketchPaper,serializeSketchPaper } from "../shared/sketch-paper";
import { sketchFrameAt } from "../shared/sketch-playback";

const shape: SketchShape = {
  id:"sample",kind:"rect",name:"试样",x:18,y:25,w:30,h:40,fill:"#c18f57",stroke:"#16120f",
  opacity:100,rotation:0,border:false,shadow:false,text:"",note:"",
  locks:{position:false,color:false,order:false},
};
const primitive: SketchShape = {
  ...shape,kind:"primitive3d",surface:{...defaultSketchSurface,material:"metal",texture:"brushed"},
  primitive:{...defaultSketchPrimitive,rotationY:170},
};
const frame=(at:number,shapes:SketchShape[]):SketchKeyframe=> ({
  id:`f-${at}`,frame:at,shapes,background:"#102030",lockBackground:false,note:"",
});
const paper=(keyframes:SketchKeyframe[]):SketchDocument => ({
  title:"表面与几何",anchor:null,aspect:"wide",fps:24,frames:60,keyframes,
});

test("older designs do not gain implicit settings or change when read and re-exported",()=>{
  const legacy=paper([frame(0,[shape])]);
  expect(sketchDocumentSchema.parse(legacy)).toEqual(legacy);
  expect(parseSketchPaper(serializeSketchPaper(legacy))).toEqual(legacy);
  expect(Object.hasOwn(sketchFrameAt(paper([frame(0,[shape]),frame(24,[{...shape,x:40}])]),12).shapes[0]!,"surface")).toBe(false);
});

test("canvas operations, revision data, portable paper and motion references retain material and primitive values",()=>{
  const layer={...primitive,surface:{...primitive.surface!,textureScale:2.4,textureStrength:.62}};
  const doc=paper([frame(0,[layer])]);
  expect(parseSketchPaper(serializeSketchPaper(doc))).toEqual(doc);
  expect(designOperationSchema.parse({kind:"sketch",sketch_id:"draft",sketch:doc})).toEqual({kind:"sketch",sketch_id:"draft",sketch:doc});
  const state={...blankDesign(),sketches:[{id:"draft",revision:3,sketch:doc}]};
  expect(designStateSchema.parse(JSON.parse(JSON.stringify(state)))).toEqual(state);
  const moved={...layer,x:45};
  const reference={
    sketch_id:"draft",design_revision:3,end_id:"f-18",shape_id:layer.id,title:doc.title,aspect:doc.aspect,fps:doc.fps,
    start:0,end:18,from:layer,to:moved,background:"#102030",
  };
  expect(motionReferenceSchema.parse(reference)).toEqual(reference);
  const copied=copySketchKeyframe(doc,doc.keyframes[0]!,18,"f-18");
  expect(copied.keyframes[1]!.shapes).toEqual([layer]);
  expect(copied.keyframes[1]!.shapes[0]!.surface).not.toBe(layer.surface);
});

test("saved and frozen paper revisions retain their own surface through backup and restore", async()=>{
  const root=resolve(import.meta.dir,"..");
  const app=await createApplication(root,testDir("sketch-surface-store"),false);
  const revisionDoc=paper([frame(0,[primitive])]);
  const afterDoc=paper([frame(0,[{...primitive,surface:{...defaultSketchSurface,material:"gloss"},primitive:{...defaultSketchPrimitive,kind:"sphere"}}])]);
  let writing;
  try {
    const call=async<T>(name:string,args:unknown)=>(await app.call(name,args)).data as T;
    const {id:project_id}=await call<{id:number}>("createProject",{name:"不同材质的纸稿版本",goal:"",script:""});
    const sketch_id="material-test";
    const save=(sketch:SketchDocument,expected_revision:number)=>call<{revision:number}>("applyDesignSpace",{
      project_id,expected_revision,operation:{kind:"sketch",sketch_id,sketch},
    });
    const first=await save(revisionDoc,0);
    const second=await save(afterDoc,first.revision);
    const listed=await call<{items:{render_args:unknown;renderable:boolean}[]}>("listSketches",{project_id});
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]!.renderable).toBe(true);
    expect(listed.items[0]!.render_args).toEqual({project_id,sketch_id,design_revision:second.revision});
    const selected=await call<{sketch:SketchDocument}>("getDesignPaperRevision",listed.items[0]!.render_args);
    expect(selected.sketch).toEqual(afterDoc);
    const {run_id,key}=await call<{run_id:number;key:string}>("queueSketchRender",{project_id,sketch_id,design_revision:first.revision});
    const frozen=await call<{sketch:SketchDocument}>("getSketchRenderRequest",{run_id,key});
    expect(frozen.sketch).toEqual(revisionDoc);
    contextHub(app.raw,{project:project_id,action:"pin",sketch:sketch_id,version:0,revision:second.revision,rules:baselineRules});
    const hub=(extra:object)=>contextHub(app.raw,{project:project_id,...extra}) as any;
    const saved=hub({action:"save",revision:0,draft:{memory:"保留锤痕"}});
    hub({action:"freeze",digest:saved.digest});
    const {json}=await call<{json:string}>("exportAll",{include_logs:false});
    writing={json,project_id,sketch_id,first:first.revision,second:second.revision};
  } finally { app.raw.close(); }
  const restored=await createApplication(root,testDir("sketch-surface-restore"),false);
  try {
    const {json,project_id,sketch_id,first,second}=writing!;
    const call=async<T>(name:string,args:unknown)=>(await restored.call(name,args)).data as T;
    await call("importAll",{json});
    const read=async(design_revision:number)=>(await call<{sketch:SketchDocument}>("getDesignPaperRevision",{project_id,sketch_id,design_revision})).sketch;
    expect(await read(first)).toEqual(revisionDoc);
    expect(await read(second)).toEqual(afterDoc);
    const hub=(extra:object)=>contextHub(restored.raw,{project:project_id,...extra}) as any;
    expect(hub({action:"baseline",sketch:sketch_id}).doc).toEqual(afterDoc);
    const current=hub({action:"read"});
    expect(current.settings.memory).toBe("保留锤痕");
    expect(hub({action:"history",snapshot:current.history[0].id}).memory).toBe("保留锤痕");
    const damaged=JSON.parse(json);
    damaged.formaSnapshots[0].payload="{}";
    await expect(call("importAll",{json:JSON.stringify(damaged)})).rejects.toThrow("快照");
    expect(hub({action:"read"}).settings.memory).toBe("保留锤痕");
  } finally { restored.raw.close(); }
});

test("strict bounded appearance fields reject malformed or external values",()=>{
  for(const candidate of [
    {...primitive,primitive:undefined},
    {...shape,primitive:defaultSketchPrimitive},
    {...primitive,primitive:{...primitive.primitive!,kind:"torus"}},
    {...primitive,primitive:{...primitive.primitive!,rotationZ:181}},
    {...primitive,primitive:{...primitive.primitive!,rotationX:NaN}},
    {...primitive,surface:{...primitive.surface!,material:"holographic"}},
    {...primitive,surface:{...primitive.surface!,texture:"remote"}},
    {...primitive,surface:{...primitive.surface!,textureStrength:1.01}},
    {...primitive,surface:{...primitive.surface!,textureScale:.49}},
    {...primitive,surface:{...primitive.surface!,roughness:-.1}},
    {...primitive,surface:{...primitive.surface!,imageUrl:"https://invalid.example/texture"}},
  ])expect(sketchShapeSchema.safeParse(candidate).success).toBe(false);
  for(const kind of ["box","sphere","cylinder","cone"] as const){
    expect(sketchShapeSchema.safeParse({...primitive,primitive:{...defaultSketchPrimitive,kind}}).success).toBe(true);
  }
});

test("between poses, angle follows the short arc and continuous appearance values stay editable",()=>{
  const from={...primitive,surface:{...primitive.surface!,roughness:.2,textureStrength:.2,textureScale:1}};
  const to={...primitive,primitive:{...primitive.primitive!,rotationY:-170},surface:{...primitive.surface!,roughness:.8,textureStrength:.8,textureScale:3}};
  const doc=paper([frame(0,[from]),frame(24,[to])]);
  const midway=sketchFrameAt(doc,12).shapes[0]!;
  expect(Math.abs(midway.primitive!.rotationY)).toBe(180);
  expect(midway.surface).toEqual({...from.surface,roughness:.5,textureStrength:.5,textureScale:2});
  expect(sketchFrameAt(doc,18).shapes[0]!.primitive!.rotationY).toBe(-175);
  expect(sketchShapeSchema.safeParse(midway).success).toBe(true);
});

test("mesh kind and procedural surface preset change only at the authored keyframe",()=>{
  const to={...primitive,primitive:{...defaultSketchPrimitive,kind:"cone" as const},surface:{...defaultSketchSurface,material:"gloss" as const,texture:"paper" as const}};
  const doc=paper([frame(0,[primitive]),frame(24,[to])]);
  expect(sketchFrameAt(doc,23).shapes[0]!.primitive).toEqual(primitive.primitive);
  expect(sketchFrameAt(doc,23).shapes[0]!.surface).toEqual(primitive.surface);
  expect(sketchFrameAt(doc,24).shapes[0]).toEqual(to);
});

test("translation-only animation preserves stable mesh and surface identities for the painter",()=>{
  const moved=structuredClone({...primitive,x:48});
  const doc=paper([frame(0,[primitive]),frame(24,[moved])]);
  const sample=sketchFrameAt(doc,12).shapes[0]!;
  expect(sample.x).toBe(33);
  expect(sample.surface).toBe(primitive.surface!);
  expect(sample.primitive).toBe(primitive.primitive!);
});

test("AI drawing checks appearance and geometry locks on an interpolated frame",()=>{
  const locked={...primitive,locks:{...primitive.locks,position:true,color:true}};
  const doc=paper([frame(0,[locked]),frame(24,[{...locked,x:28}])]);
  const state={...blankDesign(),sketches:[{id:"draft",revision:1,sketch:doc}]};
  const apply=(step:Record<string,unknown>,rev:number)=>updateDrawing(state,sketchDrawingOperation.parse({
    kind:"sketch_draw",sketch_id:"draft",session_id:"surface-session",step,
  }),"ai",rev);
  apply({phase:"begin"},2);
  const afterBegin=structuredClone(state);
  for(const changes of [
    {surface:{...defaultSketchSurface,texture:"paper"}},
    {primitive:{...defaultSketchPrimitive,rotationZ:30}},
  ]){
    expect(()=>apply({phase:"stroke",frame:12,step_id:"middle",label:"修改",updates:[{id:locked.id,changes}]},3))
      .toThrow("不修改锁定的属性");
    expect(state).toEqual(afterBegin);
  }
  apply({phase:"stroke",frame:12,step_id:"middle",label:"记录",updates:[{id:locked.id,changes:{note:"保留质感"}}]},3);
  const saved=state.sketches[0]!.sketch.keyframes[1]!.shapes[0]!;
  expect(saved.surface).toEqual(locked.surface);
  expect(saved.primitive).toEqual(locked.primitive);
  expect(saved.x).toBe(23);
});
