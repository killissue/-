import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {sketchDocumentSchema,type SketchShape,type SketchDocument} from "../shared/design-sketch";
import {inspectSketchFrame} from "../shared/sketch-inspection";
import {preset} from "../shared/sketch-scripts";
import {previewFrames} from "../server/src/frame-preview";
import type {CreativeDraftResult} from "../shared/creative-draft-operation";

const root=resolve(import.meta.dir,"..");
const rect:SketchShape={id:"panel",kind:"rect",name:"底板",x:0,y:0,w:65,h:55,rotation:0,fill:"#ffffff",stroke:"#202633",
  border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
const title:SketchShape={...rect,id:"title",name:"标题",kind:"text",x:10,y:8,w:20,h:15,fill:"#000000",text:"文字 HELLO",fontSize:80};
const rotated:SketchShape={...rect,id:"outside",x:83,y:2,w:17,h:30,rotation:45,fill:"#404040",shadow:true};
const doc:SketchDocument=sketchDocumentSchema.parse({
 title:"画布检查",anchor:null,aspect:"portrait",fps:30,frames:60,light:{dx:45,dy:20,blur:6,opacity:.6,color:"#000000"},
 keyframes:[{id:"frame-0",frame:0,background:"#000000",lockBackground:false,note:"",shapes:[rect,title,rotated]}],
 motion_scripts:[{id:"fade",anchor_id:"frame-0",targets:["title"],effect:"fade",params:{...preset(0),start:0,duration:30,gap:0}}]
});
test("frame inspection reports evaluated script opacity, geometric overlap/overflow, nominal pixels, contrast and text/cast estimates",()=>{
 const start=inspectSketchFrame(doc,{frame:0}),mid=inspectSketchFrame(doc,{time:.5,limit:2}),end=inspectSketchFrame(doc,{frame:30});
 const get=(v:ReturnType<typeof inspectSketchFrame>,id:string)=>v.measure.elements.find(x=>x.id===id)!;
 expect(mid.frame).toBe(15);expect(mid.fps).toBe(30);
 expect(mid.width_px).toBe(1080);expect(mid.height_px).toBe(1920);
 expect(start.measure.visible_count).toBe(2);expect(end.measure.visible_count).toBe(3);
 expect(mid.measure.has_more).toBe(true);expect(mid.measure.elements).toHaveLength(2);
 expect(get(end,"title").backdrop_delta_luma_pp).toBe(100);
 expect(get(end,"title").delta_luma_pp).toBe(0);
 expect(get(mid,"title").opacity).toBeGreaterThan(0);
 expect(get(mid,"title").opacity).toBeLessThan(100);
 expect(get(mid,"title").backdrop_delta_luma_pp).toBeCloseTo(get(mid,"title").opacity,2);
 expect(end.measure.overlaps.some(p=>p.behind==="panel"&&p.front==="title"&&p.smaller_box_covered_pct===100)).toBe(true);
 expect(end.measure.overflow.some(x=>x.id==="outside")).toBe(true);
 expect(get(end,"outside").bounds_px[0]+get(end,"outside").bounds_px[2]).toBeGreaterThan(1080);
 expect(get(end,"outside").cast?.dx_px).toBeCloseTo(45*1.08,2);
 expect(get(end,"outside").cast?.box_on_canvas_pct).toBeLessThan(100);
 expect(get(end,"title").text_width_px).toBeGreaterThan(0);
 expect(get(end,"title").text_overflow_px).toBeGreaterThan(0);
 expect(end.measure.text_overflow_count).toBe(1);
 expect(end.measure.cast_count).toBe(1);
 expect(end.measure.cast_box_outside_count).toBe(1);
 const changed=inspectSketchFrame({...doc,keyframes:[{...doc.keyframes[0]!,shapes:[{...rect,fill:"#000000"},title,rotated]}]},{frame:30});
 expect(get(changed,"panel").delta_luma_pp).toBe(0);
 expect(get(end,"panel").delta_luma_pp).toBe(100);
 expect(end.scripts[0]?.settled_frame).toBe(30);
 expect(()=>inspectSketchFrame(doc,{frame:60})).toThrow("有效预览");
 expect(()=>inspectSketchFrame(doc,{frame:1,time:1})).toThrow("只能指定一个");
});
test("read/apply return opt-in inspection only, actual preview transform agrees, invalid inspection makes no revision",async()=>{
 const app=await createApplication(root,testDir("sketch-inspection"),false);
 const call=async<T>(name:string,args:unknown)=>(await app.call(name,args)).data as T;
 try{
  const {id:project_id}=await call<{id:number}>("createProject",{goal:"设计画布数值检查"});
  const request={project_id,target:"canvas",sketch_id:"draft"};
  const payload={...request,intent:"apply",inspection:{frame:15},edit:{kind:"put_sketch",expected_revision:0,expected_sketch_revision:null,sketch_id:"draft",sketch:doc}};
  const saved=await call<CreativeDraftResult>("operateCreativeDraft",payload);
  expect(saved.revision).toBe(1);
  expect(saved.state).toBeUndefined();
  expect(saved.inspection?.frame).toBe(15);
  expect(saved.locator.fps).toBe(doc.fps);
  const read=await call<CreativeDraftResult>("operateCreativeDraft",{...request,intent:"read",inspection:{time:.5}});
  expect(read.inspection).toEqual(saved.inspection);
  expect(read.state).toBeUndefined();
  const plain=await call<CreativeDraftResult>("operateCreativeDraft",{...request,intent:"read"});
  expect(plain.state?.sketches).toBeDefined();
  const exact=await previewFrames({source:{kind:"sketch",project_id,sketch_id:"draft",revision:1},at:{frame:read.inspection!.frame}},
    {root,findRun:()=>null,readSketch:async()=>({id:"draft",revision:1,sketch:doc})});
  const svg=Buffer.from(exact.stills[0]!.image.split(",")[1]!,"base64").toString("utf8");
  const opacity=Number(/data-shape="title"[\s\S]*?<g opacity="([^"]+)"/.exec(svg)?.[1]);
  expect(opacity).toBeCloseTo(read.inspection!.measure.elements.find(x=>x.id==="title")!.opacity/100,5);
  const next={...payload,inspection:{frame:60},edit:{...payload.edit,expected_revision:1,expected_sketch_revision:1}};
  await expect(call("operateCreativeDraft",next)).rejects.toThrow("有效预览片段");
  expect((await call<CreativeDraftResult>("operateCreativeDraft",{...request,intent:"read"})).revision).toBe(1);
  const layout={project_id,target:"canvas",intent:"apply",inspection:{frame:15},edit:{
   kind:"put_sketch",expected_revision:1,expected_sketch_revision:null,sketch_id:"title-layout",
   sketch:{title:"文字排版",anchor:null,aspect:"portrait",fps:30,frames:60,keyframes:[{id:"frame-0",frame:0,background:"#000000",lockBackground:false,note:"",shapes:[]}]},
   text_layouts:[{frame_id:"frame-0",layout:{text:"一二三四五六七八九十",region:{x:5,y:5,w:90,h:15},idPrefix:"title",mode:"glyphs",fill:"#ffffff"},
    script:{id:"fade-title",effect:"fade",params_seconds:{curve:0,start_s:0,gap_s:1/30,duration_s:1,direction:"forward",on:true}}}]
  }};
  const laid=await call<CreativeDraftResult>("operateCreativeDraft",layout);
  expect(laid.revision).toBe(2);
  expect(laid.inspection?.measure.shape_count).toBe(10);
  expect(laid.inspection?.scripts.map(s=>s.id)).toEqual(["fade-title"]);
  const layoutSaved=await call<CreativeDraftResult>("operateCreativeDraft",{...request,sketch_id:"title-layout",intent:"read"});
  const written=(layoutSaved.state?.sketches as {sketch:SketchDocument}[])[0]!.sketch;
  expect(written.keyframes[0]?.shapes.map(s=>s.text).join("")).toBe("一二三四五六七八九十");
  expect(written.motion_scripts?.[0]?.targets).toEqual(written.keyframes[0]?.shapes.map(s=>s.id));
  expect(written.motion_scripts?.[0]?.params.duration).toBe(30);
  expect(written.motion_scripts?.[0]?.params.gap).toBeCloseTo(1,8);
  const chart={project_id,target:"canvas",intent:"apply",inspection:{frame:0},edit:{
   kind:"put_sketch",expected_revision:2,expected_sketch_revision:null,sketch_id:"chart-layout",
   sketch:{title:"数据柱图",anchor:null,aspect:"wide",fps:24,frames:24,keyframes:[{id:"frame-0",frame:0,background:"#123456",lockBackground:false,note:"",shapes:[]}]},
   chart_layouts:[{frame_id:"frame-0",layout:{idPrefix:"chart",region:{x:5,y:5,w:90,h:85},data:[{label:"甲",value:20},{label:"乙",value:-10},{label:"零",value:0}]}}]
  }};
  const plotted=await call<CreativeDraftResult>("operateCreativeDraft",chart);
  expect(plotted.revision).toBe(3);
  const plotSaved=await call<CreativeDraftResult>("operateCreativeDraft",{...request,sketch_id:"chart-layout",intent:"read"});
  const plotShapes=(plotSaved.state?.sketches as {sketch:SketchDocument}[])[0]!.sketch.keyframes[0]!.shapes;
  const a=plotShapes.find(s=>s.id==="chart-bar-0")!,b=plotShapes.find(s=>s.id==="chart-bar-1")!;
  expect(a.h/b.h).toBeCloseTo(2,8);
  expect(a.y+a.h).toBeCloseTo(b.y,8);
  expect(plotShapes.find(s=>s.id==="chart-bar-2")).toBeUndefined();
  expect(plotShapes.find(s=>s.id==="chart-value-2")?.text).toBe("0");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("contrast counts across pages ignore transparent shapes",()=>{
 const frame={...doc.keyframes[0]!,shapes:["#262626","#272727","#000000"].map((fill,i)=>({...rect,id:"p"+i,x:i*30,w:25,fill,opacity:i===2?0:100}))};
 const result=inspectSketchFrame({...doc,keyframes:[frame],motion_scripts:[]},{frame:0,limit:1});
 expect(result.measure).toMatchObject({low_delta_l_count:1,delta_l_sample_count:2,low_delta_l_threshold_pp:15});
});
