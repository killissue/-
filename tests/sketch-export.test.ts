import {writeAnchors} from "../scripts/lib/write-anchors.mjs";
import {sketchAnchors} from "../shared/sketch-anchors.mjs";
import {expect,test} from "bun:test";
import {resolve,join} from "node:path";
import {mkdtemp,readFile,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {createApplication} from "../runtime/application";
import {previewFrames} from "../server/src/frame-preview";
import {parseSketchPaper} from "../shared/sketch-paper";
import {sketchFrameAt} from "../client/src/gsap-sketch";
import {preset} from "../shared/sketch-scripts";
import type {SketchDocument,SketchShape} from "../shared/design-sketch";
import {testDir} from "../scripts/lib/test-work.mjs";

const root=resolve(import.meta.dir,"..");
const sha=(data:string|Uint8Array)=>createHash("sha256").update(data).digest("hex");
const shapes:SketchShape[]=Array.from({length:12},(_,i)=>({
 id:"s"+i,name:"层"+i,kind:i===0?"figure":i===1?"text":"rect",
 x:5+(i%4)*20,y:5+Math.floor(i/4)*25,w:10,h:16,rotation:0,fill:"#9bb1d5",stroke:"#bbbbbb",
 border:false,shadow:false,opacity:100,text:i===1?"文字":"",note:"",locks:{position:false,color:false,order:false},
 ...(i===0?{pose:"front" as const}:{}),
}));
const sketch:SketchDocument={title:"参数导出",aspect:"wide",anchor:{kind:"frame",frame:2},fps:24,frames:48,keyframes:[
 {id:"frame-0",frame:0,background:"#263b52",lockBackground:false,note:"",shapes},
 {id:"frame-22",frame:22,background:"#283b52",lockBackground:false,note:"",shapes:shapes.map((s,i)=>({...s,y:s.y+(i%2)*3,rotation:10}))},
],motion_scripts:[{id:"reusable",anchor_id:"frame-0",targets:["s2","s3","s4","s5"],effect:"fade",params:{...preset(0),duration:14,gap:2}}]};

test("portable export pins old revision; same SVG and all sampled frames, no overwritten/partial destinations",async()=>{
 const app=await createApplication(root,testDir("sketch-export"),false);
 const folder=await mkdtemp(join(tmpdir(),"forma-export-"));
 const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
 const readRevision=(project:number,id:string,rev:number)=>call("getDesignPaperRevision",{project_id:project,sketch_id:id,design_revision:rev});
 const service=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
  try{
   const input=await req.json() as any;
   const data=new URL(req.url).pathname==="/actions"?await call(input.action,input.args):
    await previewFrames(input,{root,findRun:()=>null,readSketch:async(project,id,rev)=>({
      id,revision:rev,sketch:(await readRevision(project,id,rev!)).sketch,
    })});
   return Response.json({ok:true,data});
  }catch(error){return Response.json({ok:false,error:String(error)},{status:400})}
 }});
 const base="http://127.0.0.1:"+service.port;
 const cli=async(id:number,rev:number,out:string,...flags:string[])=>{
  const task=Bun.spawn(["node","scripts/export-sketch.mjs",String(id),"draft",String(rev),out,...flags],{
    cwd:root,env:{...process.env,DIRECTOR_URL:base},stdout:"pipe",stderr:"pipe",
  });
  const [stdout,stderr,code]=await Promise.all([new Response(task.stdout).text(),new Response(task.stderr).text(),task.exited]);
  return {stdout,stderr,code};
 };
 try{
  const p=await call("createProject",{goal:"参数导出验收"});
  const first=await call("applyDesignSpace",{project_id:p.id,expected_revision:0,operation:{kind:"sketch",sketch_id:"draft",sketch}});
  const frozen=await readRevision(p.id,"draft",first.revision);
  await call("applyDesignSpace",{project_id:p.id,expected_revision:first.revision,operation:{kind:"sketch",sketch_id:"draft",sketch:{...sketch,title:"稍后修改"}}});
  const output=join(folder,"result");
  const result=await cli(p.id,first.revision,output,"--frame","10");
  expect(result.code,result.stderr).toBe(0);
  const metadata=JSON.parse(await readFile(join(output,"sketch-source.json"),"utf8"));
  expect(metadata.design_revision).toBe(first.revision);
  expect(metadata.document_sha256).toBe(sha(JSON.stringify(frozen.sketch)));
  const module=await import(pathToFileURL(join(output,"sketch-sampler.mjs")).href);
  expect(module.getDocument()).toEqual(frozen.sketch);
  for(let frame=0;frame<metadata.rendered_frames;frame++)expect(module.sampleFrame(frame)).toEqual(sketchFrameAt(frozen.sketch,frame));
  expect(sketchAnchors(module.sampleFrame(0))[0]).toMatchObject({id:"shape:s0",kind:"actor"});
  expect(sketchAnchors(module.sampleFrame(10))).toEqual(sketchAnchors(sketchFrameAt(frozen.sketch,10)));
  const track=join(folder,"anchors.json");
  await writeAnchors(track,1,metadata.fps,metadata.rendered_frames,module.sampleFrame);
  const anchors=JSON.parse(await readFile(track,"utf8"));
  expect(anchors.frames).toHaveLength(metadata.rendered_frames);
  expect(anchors.frames[10]).toEqual(sketchAnchors(sketchFrameAt(frozen.sketch,10)));
  expect(module.sampleSeconds(10/24)).toEqual(module.sampleFrame(10));
  expect(()=>module.sampleFrame(metadata.rendered_frames)).toThrow();
  const copy=module.getDocument();copy.keyframes[0].shapes[0].x=99;
  expect(module.getDocument()).toEqual(frozen.sketch);
  const paper=parseSketchPaper(await readFile(join(output,"sketch-paper.json"),"utf8"));
  expect(paper.anchor).toBeNull();
  expect(paper.motion_scripts).toEqual(frozen.sketch.motion_scripts);
  for(let frame=0;frame<metadata.rendered_frames;frame++)expect(sketchFrameAt(paper,frame)).toEqual(module.sampleFrame(frame));
  const still=await previewFrames({source:{kind:"sketch",project_id:p.id,sketch_id:"draft",revision:first.revision},at:{frame:10}},
    {root,findRun:()=>null,readSketch:async()=>({id:"draft",revision:first.revision,sketch:frozen.sketch})});
  const svg=await readFile(join(output,"frame-10.svg"));
  expect(svg.toString("base64")).toBe(still.stills[0]!.image.split(",")[1]!);
  expect(metadata.still.version).toBe(still.version);
  for(const file of metadata.files){
   const data=await readFile(join(output,file.file));expect(sha(data)).toBe(file.sha256);expect(data.length).toBe(file.bytes);
  }
  expect((await cli(p.id,first.revision,output)).code).not.toBe(0);
  expect(await readFile(join(output,"frame-10.svg"))).toEqual(svg);
  const absent=join(folder,"absent");
  expect((await cli(p.id,999,absent)).code).not.toBe(0);
  expect(await stat(absent).catch(()=>null)).toBeNull();
  const invalid=join(folder,"invalid");
  expect((await cli(p.id,first.revision,invalid,"--frame","99")).code).not.toBe(0);
  expect(await stat(invalid).catch(()=>null)).toBeNull();
 }finally{
  service.stop(true);app.reader.raw.close();app.raw.close();
  await rm(folder,{recursive:true,force:true});
 }
},30_000);
