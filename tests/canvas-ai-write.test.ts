import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {bindScript,preset} from "../shared/sketch-scripts";
import {sketchDocumentSchema} from "../shared/design-sketch";
import {applySketchChartLayouts} from "../shared/sketch-chart";
import {sketchFrameAt} from "../shared/sketch-playback";
import {CanvasWriteError} from "../shared/canvas-write-error";
const root=resolve(import.meta.dir,"..");
const shape=(id:string,x=5)=>({id,name:id,kind:"rect",x,y:5,w:8,h:12,rotation:0,fill:"#99aabb",stroke:"#112233",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}});
const native=(anchor_id="frame-0",targets=["left","right","lid"])=>({id:"fade",anchor_id,targets,effect:"fade",params:preset(0)});
test("live stroke validates before atomic write, explains anchors and refuses unknown fields and changed retries",async()=>{
 const app=await createApplication(root,testDir("canvas-atomic-write-v2"),false);
 const call=async(n:string,args:unknown)=>(await app.call(n,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"isolated canvas test"});
  const edit=(expected_revision:number,step:object,session_id="draw")=>call("applyDesignSpace",{project_id,actor:"ai",expected_revision,operation:{kind:"sketch_draw",sketch_id:"draft",session_id,step}});
  const read=()=>call("operateCreativeDraft",{project_id,target:"canvas",intent:"read",sketch_id:"draft"});
  await edit(0,{phase:"begin",title:"新稿",fps:24,frames:120});
  const before=await read(),bad={phase:"stroke",step_id:"s",label:"三元素",frame:0,shapes:[shape("left"),shape("right",20),shape("lid",35)],motion_scripts:[native("left")]};
  try{await edit(1,bad);throw new Error("unexpected acceptance");}catch(e){
   expect(e).toBeInstanceOf(CanvasWriteError);
   const d=(e as CanvasWriteError).detail;expect(d.revision).toBe(1);expect(d.applied).toEqual([]);expect(d.rejected).toContain("lid");expect(d.message_zh).toContain("关键帧 ID");expect(d.message_zh).toContain("frame-0");
  }
  expect(await read()).toEqual(before);
  const typo={...bad,motion_scripts:[native()],shapes:[{...shape("left"),fontTypo:42},shape("right",20),shape("lid",35)]};
  try{await edit(1,typo);throw new Error("unexpected acceptance");}catch(e){expect(e).toBeInstanceOf(CanvasWriteError);expect((e as CanvasWriteError).detail.message_zh).toContain("fontTypo");expect((e as CanvasWriteError).detail.applied).toEqual([]);}
  expect(await read()).toEqual(before);
  const corrected={...bad,motion_scripts:[native()]};await edit(1,corrected);
  const saved=await read();expect(saved.revision).toBe(2);expect(saved.state.sketches[0].sketch.keyframes[0].shapes.length).toBe(3);expect(saved.state.sketches[0].sketch.motion_scripts.length).toBe(1);
  await edit(1,corrected);expect(await read()).toEqual(saved);
  await expect(edit(1,{...corrected,label:"changed"})).rejects.toThrow("step_id 已被不同内容");
  expect(await read()).toEqual(saved);
  await expect(edit(1,{phase:"finish"})).rejects.toThrow("当前 2，提交 1");
  expect(await read()).toEqual(saved);
  await edit(2,{phase:"begin",restart:true},"draw2");const restart=await read();expect(restart.state.sketches[0].sketch).toEqual(saved.state.sketches[0].sketch);
  expect(restart.state.sketches[0].live.session).toBe("draw2");
  const {params:_unused,...baseScript}=native();const seconds={...baseScript,params_seconds:{curve:0,direction:"forward",on:true,start_s:.25,gap_s:.125,duration_s:.5}};
  await edit(3,{phase:"stroke",step_id:"seconds",label:"秒数换算",motion_scripts:[seconds]},"draw2");
  const timed=await read();expect(timed.state.sketches[0].sketch.motion_scripts[0].params).toMatchObject({start:6,gap:3,duration:12});
  const replacement={...timed.state.sketches[0].sketch,title:"整稿接管"};
  const put=(replace_live:boolean)=>call("operateCreativeDraft",{project_id,target:"canvas",intent:"apply",edit:{kind:"put_sketch",expected_revision:4,expected_sketch_revision:4,sketch_id:"draft",sketch:replacement,replace_live}});
  await expect(put(false)).rejects.toThrow("replace_live:true");expect(await read()).toEqual(timed);
  await put(true);const final=await read();expect(final.state.sketches[0].live).toBeUndefined();
  expect(final.state.sketches[0].sketch.title).toBe("整稿接管");
  const old=await call("getDesignPaperRevision",{project_id,sketch_id:"draft",design_revision:4});
  expect(old.sketch.title).toBe("新稿");
 }finally{app.reader.raw.close();app.raw.close();}
});
test("whole document rejects invalid anchor and typo but historical read is tolerant; compact one call saves 12 and script",async()=>{
 const app=await createApplication(root,testDir("canvas-write-compact-v2"),false);
 const call=async(n:string,args:unknown)=>(await app.call(n,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"isolated canvas"});
  const shapes=Array.from({length:12},(_,i)=>({...shape("s"+i,5+i%4*20),y:5+Math.floor(i/4)*25}));
  const sketch={title:"十二元素",aspect:"wide",anchor:null,fps:30,frames:120,keyframes:[{id:"frame-0",frame:0,background:"#223344",lockBackground:false,note:"",shapes}],motion_scripts:[native("frame-0",shapes.map(s=>s.id))]};
  const apply=(sketch:unknown,expected_revision=0,expected_sketch_revision:number|null=null)=>call("operateCreativeDraft",{project_id,target:"canvas",intent:"apply",edit:{kind:"put_sketch",expected_revision,expected_sketch_revision,sketch_id:"s",sketch}});
  const receipt=await apply({...sketch,fps:25});expect(Buffer.byteLength(JSON.stringify(receipt))).toBeLessThan(500);expect(receipt.locator.fps).toBe(25);
  const read=()=>call("operateCreativeDraft",{project_id,target:"canvas",intent:"read",sketch_id:"s"});
  const before=await read();expect(before.state.sketches[0].sketch.keyframes[0].shapes.length).toBe(12);
  await expect(apply({...sketch,motion_scripts:[native("s0",["s0"])]},1,1)).rejects.toThrow("anchor_id 应为关键帧 ID");
  const unknown={...sketch,keyframes:[{...sketch.keyframes[0],shapes:[{...shapes[0],unknownStyle:42},...shapes.slice(1)]}]};
  await expect(apply(unknown,1,1)).rejects.toThrow("unknownStyle");
  expect(await read()).toEqual(before);
  expect(sketchDocumentSchema.parse(unknown).keyframes[0]!.shapes[0]).not.toHaveProperty("unknownStyle");
  expect(()=>bindScript(sketchDocumentSchema.parse(sketch),native("s0",["s0"]) as any)).toThrow("anchor_id 应为关键帧 ID");
 }finally{app.reader.raw.close();app.raw.close();}
});

test("chart data and native seconds-based animation share one editable document without moving axis labels",()=>{
 const base=sketchDocumentSchema.parse({title:"图表",aspect:"wide",anchor:null,fps:24,frames:120,keyframes:[{id:"frame-0",frame:0,background:"#102030",lockBackground:false,note:"",shapes:[]}]});
 const layout={idPrefix:"chart",region:{x:8,y:15,w:85,h:75},data:[{label:"A",value:8},{label:"B",value:4}]};
 const script={id:"grow",effect:"lamp" as const,params_seconds:{curve:0,direction:"forward" as const,on:true,start_s:0,gap_s:.1,duration_s:1}};
 const doc=applySketchChartLayouts(base,[{frame_id:"frame-0",layout,script}]);
 expect(doc.motion_scripts?.[0]?.targets).toEqual(["chart-bar-0","chart-bar-1"]);expect(doc.motion_scripts?.[0]?.params.duration).toBe(24);
 const first=sketchFrameAt(doc,0),last=sketchFrameAt(doc,60);
 const bar=(f:typeof first,id:string)=>f.shapes.find(s=>s.id===id)!;
 expect(bar(first,"chart-bar-0").h).toBeLessThan(bar(last,"chart-bar-0").h);
 expect(bar(last,"chart-bar-0").h/bar(last,"chart-bar-1").h).toBeCloseTo(2,6);
 expect(bar(first,"chart-label-0")).toEqual(bar(last,"chart-label-0"));
 expect(()=>applySketchChartLayouts(base,[{frame_id:"frame-0",layout:{...layout,data:[{label:"A",value:-1}]},script}])).toThrow("保持零基准");
});

test("line chart and persistent flat UI grouping are declared in the same compact whole-document call",async()=>{
 const app=await createApplication(root,testDir("canvas-chart-group-v2"),false);
 const call=async(n:string,args:unknown)=>(await app.call(n,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"isolated line chart"});
  const sketch={title:"折线与编组",aspect:"wide",anchor:null,fps:24,frames:100,keyframes:[{id:"frame-0",frame:0,background:"#223344",lockBackground:false,note:"",shapes:[]}]};
  const edit={kind:"put_sketch",expected_revision:0,expected_sketch_revision:null,sketch_id:"line",sketch,
    chart_layouts:[{frame_id:"frame-0",layout:{kind:"line",idPrefix:"trend",region:{x:5,y:10,w:90,h:80},data:[{label:"A",value:-5},{label:"B",value:10},{label:"C",value:0}]}}],
    group_layouts:[{frame_id:"frame-0",group_id:"trend",targets:["trend-trend","trend-point-0","trend-point-1","trend-point-2"],script:{id:"fade",effect:"fade",params_seconds:{curve:0,start_s:0,gap_s:0,duration_s:1,direction:"forward",on:true}}}]};
  const r=await call("operateCreativeDraft",{project_id,target:"canvas",intent:"apply",edit});
  expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThan(500);
  const read=await call("operateCreativeDraft",{project_id,target:"canvas",intent:"read",sketch_id:"line"});
  const doc=read.state.sketches[0].sketch,shapes=doc.keyframes[0].shapes;
  const poly=shapes.find((s:any)=>s.id==="trend-trend");
  expect(poly.ink.points.length).toBe(3);
  expect(poly.ink.points[1][1]).toBeLessThan(poly.ink.points[0][1]);
  expect(shapes.filter((s:any)=>s.inkGroup==="trend").length).toBe(4);
  expect(doc.motion_scripts[0].targets.length).toBe(4);
 }finally{app.reader.raw.close();app.raw.close();}
});
