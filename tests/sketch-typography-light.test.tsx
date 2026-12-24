import {expect,test} from "bun:test";
import {renderToStaticMarkup} from "react-dom/server";
import {SketchPicture} from "../client/src/SketchPicture";
import {defaultSketchLight,sketchDocumentSchema,sketchHeights,type SketchDocument,type SketchShape} from "../shared/design-sketch";
import {layoutSketchText,measureSketchText} from "../shared/sketch-typography";
import {resolveSketchCast} from "../shared/sketch-light";
import {serializeSketchPaper,parseSketchPaper} from "../shared/sketch-paper";
import {bindScript,preset} from "../shared/sketch-scripts";
import {sketchFrameAt} from "../shared/sketch-playback";
import {selectSketchRenderer} from "../shared/sketch-appearance.mjs";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {resolve} from "node:path";
import {applySketchTextLayouts} from "../shared/sketch-text-layouts";
import {compareSketch,defaults,repair} from "../shared/consistency";

const element:SketchShape={id:"heading",name:"标题",kind:"text",x:10,y:10,w:40,h:15,
 rotation:0,fill:"#f3e4d5",stroke:"#000000",border:false,shadow:true,opacity:100,text:"标题",note:"",
 locks:{position:false,color:false,order:false}};
const base:SketchDocument={title:"新文字",anchor:null,aspect:"wide",fps:30,frames:150,keyframes:[
 {id:"frame-0",frame:0,background:"#19232f",lockBackground:false,note:"",shapes:[element]}]};
const html=(doc:SketchDocument)=>renderToStaticMarkup(<SketchPicture frame={sketchFrameAt(doc,0)} aspect={doc.aspect} light={doc.light}/>);

test("旧稿不加字体或光源默认值，旧渲染与参考数据保持原义",()=>{
 expect(sketchDocumentSchema.parse(base)).toEqual(base);
 const markup=html(base);
 expect(markup).toContain('dx="4" dy="8" stdDeviation="6"');
 const oldHeight=element.h*sketchHeights.wide/100,oldWidth=element.w*10;
 expect(markup).toContain('font-size="'+Math.min(oldHeight*.65,oldWidth/element.text.length*1.55)+'"');
 expect(markup).not.toContain('font-family=');
 expect(selectSketchRenderer(base,"pixi")).toBe("pixi");
});

test("真实文字字段渲染，支持字号、字距、字重、对齐和显式溢出估算",()=>{
 const shape:SketchShape={...element,font:"Noto Sans CJK SC, sans-serif",fontSize:42,
  fontWeight:500,letterSpacing:3,textAlign:"center"};
 const doc:SketchDocument={...base,keyframes:[{...base.keyframes[0]!,shapes:[shape]}]};
 const markup=html(doc);
 expect(markup).toContain('font-family="Noto Sans CJK SC, sans-serif"');
 expect(markup).toContain('font-size="42" font-weight="500"');
 expect(markup).toContain('letter-spacing="3" text-anchor="middle"');
 expect(markup).toContain('<text x="200"');
 const evidence=measureSketchText(shape,400,84.375);
 expect(evidence.width).toBe(87);
 expect(evidence.method).toBe("heuristic");
 expect(measureSketchText({...shape,fontSize:300},400,84.375).overflowX).toBe(true);
 expect(selectSketchRenderer(doc)).toBe("svg");
 expect(()=>selectSketchRenderer(doc,"pixi")).toThrow();
 expect(parseSketchPaper(serializeSketchPaper(doc))).toEqual(doc);
});

test("按区域自动拆字，生成十个元素及一组可绑定动作脚本的稳定ID",()=>{
 const result=layoutSketchText({text:"今天我们测试十个汉字",mode:"glyphs",region:{x:5,y:12,w:90,h:20},aspect:"portrait",
   align:"center",idPrefix:"title",font:"sans-serif",letterSpacing:6});
 expect(result.shapes).toHaveLength(10);
 expect(result.targets).toEqual(result.shapes.map(item=>item.id));
 const doc:SketchDocument={...base,aspect:"portrait",keyframes:[{...base.keyframes[0]!,shapes:result.shapes}]};
 const bound=bindScript(doc,{id:"reveal",anchor_id:"frame-0",targets:result.targets,effect:"fade",params:preset(0)});
 expect(sketchDocumentSchema.safeParse(bound).success).toBe(true);
 expect(sketchFrameAt(bound,0).shapes.some(item=>item.opacity!==100)).toBe(true);
 expect(sketchFrameAt(bound,120).shapes.every(item=>item.opacity===100)).toBe(true);
 expect(layoutSketchText({text:"Forma 工具",mode:"line",region:{x:8,y:10,w:80,h:15},aspect:"wide",idPrefix:"line",align:"right"}).shapes).toHaveLength(1);
 expect(()=>layoutSketchText({text:"十个字",mode:"glyphs",region:{x:0,y:0,w:2,h:2},aspect:"wide",idPrefix:"bad"})).toThrow("放不进");
});

test("统一投影在旋转图形仍同方向，元素倍率可调，旧阴影可保留",()=>{
 const light={...defaultSketchLight,dx:35,dy:10,blur:4,opacity:.6};
 const turned={...element,rotation:90};
 const cast=resolveSketchCast(light,turned)!;
 expect(cast.dx).toBeCloseTo(10,9);
 expect(cast.dy).toBeCloseTo(-35,9);
 expect(cast.worldDx).toBe(35);
 expect(cast.worldDy).toBe(10);
 expect(resolveSketchCast(light,{...turned,cast:{strength:.5}})?.opacity).toBe(.3);
 expect(resolveSketchCast(light,{...turned,cast:{enabled:false}})).toBeNull();
 expect(resolveSketchCast(light,{...turned,shadow:false,cast:{enabled:true}})).not.toBeNull();
 const doc:SketchDocument={...base,light,keyframes:[{...base.keyframes[0]!,shapes:[turned,{...element,id:"second",x:60,cast:{distance:2,strength:.5}}]}]};
 const markup=html(doc);
 expect(markup).toContain('filterUnits="userSpaceOnUse"');
 expect(markup).toContain('dx="70" dy="20" stdDeviation="4"');
 expect(markup).toContain('flood-opacity="0.3"');
 expect(parseSketchPaper(serializeSketchPaper(doc))).toEqual(doc);
 expect(()=>selectSketchRenderer(doc,"pixi")).toThrow();
 const diff=compareSketch(base,{...base,light},defaults).find(d=>d.where==="画布")!;
 expect(repair(base,{...base,light},diff)).toEqual(base);
});

test("AI 整稿一次提交已排版文字、脚本与统一投影，读取后保持精确",async()=>{
 const app=await createApplication(resolve(import.meta.dir,".."),testDir("sketch-typography-light"),false);
 const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{name:"文字排版检验",goal:"十字标题",script:""});
  const result=layoutSketchText({text:"今天我们测试十个汉字",mode:"glyphs",region:{x:5,y:12,w:90,h:20},aspect:"wide",
     align:"center",idPrefix:"title",font:"sans-serif",letterSpacing:6});
  const doc:SketchDocument={...base,light:{...defaultSketchLight,dx:-20,dy:24},keyframes:[{...base.keyframes[0]!,shapes:result.shapes.map(shape=>({...shape,shadow:true}))}]};
  const sketch=bindScript(doc,{id:"reveal",anchor_id:"frame-0",targets:result.targets,effect:"fade",params:preset(0)});
  const written=await call("operateCreativeDraft",{project_id,target:"canvas",intent:"apply",edit:{
    kind:"put_sketch",expected_revision:0,expected_sketch_revision:null,sketch_id:"draft",sketch}});
  expect(written.locator.sketch_revision).toBe(1);
  const saved=await call("operateCreativeDraft",{project_id,target:"canvas",intent:"read",sketch_id:"draft"});
  expect(saved.state.sketches[0].sketch).toEqual(sketchDocumentSchema.parse(sketch));
  const collection=await call("collectSketchShapes",{project_id,title:"统一光源",tags:[],note:"",
    design:{aspect:sketch.aspect,sketch_id:"draft",frame:0,shapes:sketch.keyframes[0]!.shapes,light:sketch.light}});
  expect((await call("getCollection",{id:collection.id})).design.light).toEqual(sketch.light);
 }finally{app.reader.raw.close();app.raw.close();}
});

test("声明式排版扩展整稿，不写回输入，错误时拒绝整个布局",()=>{
 const instructions=[{frame_id:"frame-0",layout:{text:"今天我们测试十个汉字",mode:"glyphs" as const,
   region:{x:5,y:12,w:90,h:20},idPrefix:"title",align:"center" as const,letterSpacing:6},
   script:{id:"reveal",effect:"fade" as const,params:preset(0)}}];
 const staged=applySketchTextLayouts(base,instructions);
 expect(staged.keyframes[0]!.shapes).toHaveLength(11);
 expect(staged.motion_scripts?.[0]?.anchor_id).toBe("frame-0");
 expect(staged.motion_scripts?.[0]?.targets).toHaveLength(10);
 expect(base.keyframes[0]!.shapes).toHaveLength(1);
 expect(()=>applySketchTextLayouts(base,[...instructions,...instructions])).toThrow("ID 已存在");
 expect(base.keyframes[0]!.shapes).toHaveLength(1);
 const seconds=applySketchTextLayouts(base,[{...instructions[0]!,script:{id:"reveal",effect:"fade",params_seconds:{
   curve:0,direction:"forward",on:true,start_s:.1,gap_s:.2,duration_s:.5}}}]);
 expect(seconds.motion_scripts?.[0]?.params).toMatchObject({start:3,gap:6,duration:15});
 expect(()=>applySketchTextLayouts(base,[{...instructions[0]!,script:{id:"reveal",effect:"fade",params_seconds:{
   curve:0,direction:"forward",on:true,start_s:0,gap_s:0,duration_s:.001}}}])).toThrow("至少一帧");
});
