import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { framePreviewWindow, canCompareFramePreviews,requestedFrames,framePreviewRequest } from "../shared/frame-preview";
import { previewFrames } from "../server/src/frame-preview";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";

const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
test("证据帧在镜头内裁切，不复制越界帧",()=>{
  expect(framePreviewWindow(91,6,90,210)).toEqual([90,91,92,93,94,95,96,97]);
  expect(framePreviewWindow(479,6,330,480)).toEqual([473,474,475,476,477,478,479]);
  expect(()=>framePreviewWindow(480,6,330,480)).toThrow();
});
test("离散接触表按冻结镜头抽取六帧；严格拒绝重复、无序或跨镜",()=>{
  expect(requestedFrames(14,0,9,39,30,undefined,{count:6,width:320})).toEqual([9,15,21,26,32,38]);
  expect(requestedFrames(14,0,9,39,30,undefined,{frames:[10,15,38],width:320})).toEqual([10,15,38]);
  for(const frames of [[8,10],[10,10],[15,10],[10,39]])expect(()=>requestedFrames(14,0,9,39,30,undefined,{frames,width:320})).toThrow("冻结镜头");
  expect(framePreviewRequest.safeParse({source:{kind:"sketch",project_id:1,sketch_id:"x"},at:{frame:2},sheet:{},length:2}).success).toBe(false);
});
test("真实 MP4：项目帧、视频帧、裁切端点与同帧指纹一致",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"frame-preview-test-"));
  const original=process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR=dir;
  try {
    await runFfmpeg(["-nostdin","-v","error","-f","lavfi","-i","testsrc2=size=160x90:rate=30","-frames:v","30","-c:v","libx264","-threads","1",join(dir,"shot.mp4")]);
    const candidate={label:"test",ref:"deliverables/shot.mp4"};
    const task={fps:30,scenes:[{id:"first",dur:9},{id:"second",dur:30,moments:{action:5}}]};
    const row={project_id:1,task_pack_json:JSON.stringify(task),batches_json:JSON.stringify([
      {id:"batch-1",note:"fixture",outputs:[candidate],covers:["second"],responds_to:[]},
    ]),outputs_json:"[]"};
    const ctx={root,findRun:()=>row,readSketch:async()=>null};
    const source={kind:"video",run_id:1,batch_id:"batch-1",ref:candidate.ref};
    const a=await previewFrames({source,at:{address:"second.action"},radius:6},ctx);
    expect(a.center).toBe(14);
    expect(a.stills.map(f=>f.frame)).toEqual(Array.from({length:12},(_,i)=>i+9));
    const b=await previewFrames({source,at:{frame:14}},ctx);
    expect(b.stills[0]?.image).toBe(a.stills.find(f=>f.frame===14)?.image);
    expect(b.stills[0]?.image.startsWith("data:image/jpeg;base64,")).toBe(true);
    const sheet=await previewFrames({source,at:{frame:14},sheet:{count:6,width:320},loop_check:true},ctx);
    expect(sheet.stills.map(s=>s.frame)).toEqual([9,15,21,26,32,38]);expect(sheet.preview_width).toBe(320);
    expect(sheet.loop_diagnostics?.frames).toBe(30);
    await expect(previewFrames({source,at:{frame:14},sheet:{frames:[8,14]}},ctx)).rejects.toThrow("冻结镜头");
    const clip=await previewFrames({source,at:{frame:10},length:29},ctx);
    expect(clip.stills.map(s=>s.frame)).toEqual(Array.from({length:29},(_,i)=>10+i));
    await expect(previewFrames({source,at:{frame:10},length:30},ctx)).rejects.toThrow("区间");
    const c=await previewFrames({source,at:{frame:14}},ctx);
    expect(canCompareFramePreviews(b,c)).toBe(true);
    await expect(previewFrames({source:{...source,ref:"deliverables/elsewhere.mp4"},at:{frame:14}},ctx)).rejects.toThrow("已登记");
    row.task_pack_json=JSON.stringify({...task,fps:24});
    await expect(previewFrames({source,at:{frame:14}},ctx)).rejects.toThrow("不匹配");
    row.task_pack_json=JSON.stringify({fps:30,scenes:[]});
    await expect(previewFrames({source,at:{frame:14}},ctx)).rejects.toThrow("冻结帧时钟");
    row.batches_json=JSON.stringify([{id:"batch-1",note:"整片",outputs:[candidate],covers:[],responds_to:[],full_timeline:true}]);
    const full=await previewFrames({source,at:{frame:14},radius:6},ctx);
    expect(full.stills.map(s=>s.frame)).toEqual(Array.from({length:13},(_,i)=>8+i));
    expect((await previewFrames({source,at:{frame:29},radius:6},ctx)).stills.length).toBe(7);
    await expect(previewFrames({source,at:{address:"second.action"}},ctx)).rejects.toThrow();
    row.task_pack_json=JSON.stringify({scenes:[]});
    await expect(previewFrames({source,at:{frame:14}},ctx)).rejects.toThrow("冻结帧时钟");
  } finally {
    if(original===undefined) delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR=original;
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  }
},40_000);

test("SVG 草图复用画布元素，内容改动可同帧对照，时间轴改动不对照",async()=>{
  const frameShape={id:"hand",kind:"rect",name:"手",x:10,y:28,w:9,h:12,rotation:0,fill:"#df5433",stroke:"#000000",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
  let rev=1, x=10, fps=30;
  const ctx={root,findRun:()=>null,readSketch:async()=>({id:"arm",revision:rev,sketch:{title:"小人草图",anchor:null,aspect:"wide",fps,frames:30,keyframes:[
    {id:"start",frame:0,background:"#263B52",lockBackground:false,note:"",shapes:[{...frameShape,x}]},
    {id:"end",frame:20,background:"#263B52",lockBackground:false,note:"",shapes:[{...frameShape,x:40}]},
  ]}})};
  const input={source:{kind:"sketch",project_id:1,sketch_id:"arm"},at:{frame:4},radius:2};
  const interval=await previewFrames({source:input.source,at:{frame:0},length:30},ctx);
  expect(interval.stills.map(s=>s.frame)).toEqual(Array.from({length:30},(_,i)=>i));
  const before=await previewFrames(input,ctx);
  expect(before.stills.map(x=>x.frame)).toEqual([2,3,4,5,6]);
  x=18;rev++;
  const after=await previewFrames(input,ctx);
  expect(canCompareFramePreviews(before,after)).toBe(true);
  expect(after.version).not.toBe(before.version);
  expect(after.stills[2]?.image).not.toBe(before.stills[2]?.image);
  const document=Buffer.from(after.stills[2]!.image.split(",")[1]!,"base64").toString("utf8");
  expect(document).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(document).toContain('data-shape="hand"');
  fps=24;
  expect(canCompareFramePreviews(after,await previewFrames(input,ctx))).toBe(false);
});
