import {test,expect} from "bun:test";
import {execFile} from "node:child_process";
import {readFile,readdir} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {StoryStageExports,planStoryStageExport} from "../server/src/story-stage-export";
import {createEmptyStoryStage} from "../shared/story-stage";
import {captureStoryStageFrames} from "../scripts/lib/creative-preview.mjs";
import {mediaTool,verifyVideoOutput,probeStreams} from "../scripts/lib/video-output.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";

const exec=promisify(execFile);
const id="5cb315a8-a6a7-4be3-b74b-d2293ae4f0fc";
test("影棚导出采用绝对秒数、半开采样区间与默认 960x540 规格",()=>{
 for(const fps of [12,24,30] as const){
  for(const duration of [.5,.51,1.75,100/24,119.98,120]){
   const p=planStoryStageExport(duration,fps);
   expect(p.width).toBe(960);expect(p.height).toBe(540);
   expect((p.frames-1)/fps).toBeLessThan(duration);
   expect(p.frames/fps).toBeGreaterThanOrEqual(duration);
   expect(p.duration_seconds-duration).toBeLessThanOrEqual(1/fps+1e-8);
   expect(p.frames).toBeLessThanOrEqual(3600);
  }
 }
 expect(planStoryStageExport(1,24).frames).toBe(24);
 expect(()=>planStoryStageExport(121,24)).toThrow();
});

test("原生导出只读已保存的项目版本；拒绝陌生路径、修订与任务",async()=>{
 const calls:number[]=[];
 const service=new StoryStageExports({data:".",base:"http://127.0.0.1:18735",readStage:async id=>{
  calls.push(id);return {revision:7,stage:createEmptyStoryStage()};
 }});
 const start={op:"start",project_id:1,expected_revision:6,fps:24};
 await expect(service.handle(start)).rejects.toThrow("修订");
 expect(calls).toEqual([1]);
 await expect(service.handle({...start,expected_revision:0})).rejects.toThrow();
 await expect(service.handle({...start,fps:120})).rejects.toThrow();
 await expect(service.handle({...start,path:"data/app.db"})).rejects.toThrow();
 await expect(service.handle({...start,stage:createEmptyStoryStage()})).rejects.toThrow();
 await expect(service.handle({op:"status",id})).rejects.toThrow("过期");
 expect(service.file(id)).toBeUndefined();
});

async function wait(service:StoryStageExports,id:string) {
 for(let i=0;i<200;i++){
  const job=await service.handle({op:"status",id});
  if(job.state!=="working")return job;
  await delay(25);
 }
 throw Error("导出测试超时");
}

test("独立 PNG 试样经过真实 FFmpeg MP4 流式编码、完整解码并保持冻结版本",async()=>{
 const data=testDir("stage-export");
 const image=resolve(data,"test.png");
 await exec(mediaTool("ffmpeg"),["-nostdin","-v","error","-n","-f","lavfi","-i","color=c=orange:s=960x540:r=1",
   "-frames:v","1","-threads","1",image]);
 const png=await readFile(image);
 const stage={...createEmptyStoryStage(),title:"冻结场景",duration:.51};
 const source={stage,revision:2};
 let frozen:string|undefined,frames:number[]=[];
 const capture:typeof captureStoryStageFrames=async(input,consume)=>{
  await delay(30);
  frozen=input.stage.title;
  for(let i=0;i<input.frames;i++){frames.push(i/input.fps);await consume(png,i);}
 };
 const service=new StoryStageExports({data,base:"http://127.0.0.1:18735",readStage:async()=>source},capture);
 try{
  const start=await service.handle({op:"start",project_id:1,expected_revision:2,fps:12});
  expect(start.state).toBe("working");expect(service.file(start.id)).toBeUndefined();
  source.stage.title="更新的场景";source.revision=3;
  const job=await wait(service,start.id);
  expect(job.state).toBe("ready");expect(job.revision).toBe(2);expect(job.progress).toBe(1);
  expect(frozen).toBe("冻结场景");expect(job.frames).toBe(7);expect(frames).toEqual(Array.from({length:7},(_,i)=>i/12));
  const file=service.file(job.id)!;
  expect(await verifyVideoOutput(file,job)).toMatchObject({frames:7,fps:12,width:960,height:540});
  const {streams}=await probeStreams(file);
  expect(streams).toHaveLength(1);expect(streams[0].codec_name).toBe("h264");
 }finally{await service.close();}
},20000);

test("错误帧、取消、并行启动不会留下可下载的影棚视频",async()=>{
 const data=testDir("stage-export-negative");
 let mode:"invalid"|"wait"="invalid";
 const capture:typeof captureStoryStageFrames=async(input,consume)=>{
  if(mode==="invalid"){await consume(Buffer.alloc(33),0);return;}
  await delay(60000,undefined,{signal:input.signal});
 };
 const service=new StoryStageExports({data,base:"http://127.0.0.1:18735",readStage:async()=>({revision:9,stage:{...createEmptyStoryStage(),duration:.5}})},capture);
 try{
  const args={op:"start",project_id:1,expected_revision:9,fps:12};
  const failed=await service.handle(args);
  const final=await wait(service,failed.id);
  expect(final.state).toBe("failed");expect(service.file(final.id)).toBeUndefined();
  mode="wait";
  const running=await service.handle(args);
  await expect(service.handle(args)).rejects.toThrow("已有影棚");
  await service.handle({op:"cancel",id:running.id});
  expect((await wait(service,running.id)).state).toBe("cancelled");
  expect(service.file(running.id)).toBeUndefined();
  await service.close();
  expect(await readdir(resolve(data,"story-stage-exports"))).toEqual([]);
 }finally{await service.close();}
},20000);

test("path traced film mode keeps strict half-open time and a bounded CPU profile",()=>{
 const p=planStoryStageExport(.51,12,"pathtrace");
 expect(p).toMatchObject({render_mode:"pathtrace",width:320,height:180,frames:7,fps:12});
 expect(planStoryStageExport(2,12,"pathtrace").frames).toBe(24);
 expect(()=>planStoryStageExport(2.01,12,"pathtrace")).toThrow("2 秒");
 expect(()=>planStoryStageExport(1,24,"pathtrace")).toThrow("12 fps");
 expect(planStoryStageExport(5,30).render_mode).toBe("raster");
});


test("HD export resolution is explicit and shares a bounded pixel-frame budget",()=>{
 expect(planStoryStageExport(1.25,24,"raster","720p")).toMatchObject({width:1280,height:720,frames:30});
 expect(planStoryStageExport(30,30,"raster","1080p")).toMatchObject({width:1920,height:1080,frames:900});
 expect(()=>planStoryStageExport(30.01,30,"raster","1080p")).toThrow("预算");
 expect(()=>planStoryStageExport(120,30,"raster","720p")).toThrow("预算");
 expect(planStoryStageExport(75,12,"raster","1080p").frames).toBe(900);
 expect(()=>planStoryStageExport(1,12,"pathtrace","1080p")).toThrow("固定");
 expect(()=>planStoryStageExport(1,12,"raster","4k" as never)).toThrow("不支持");
});
test("V7 opt-in environment sound is real AAC in the final native export",async()=>{
 const data=testDir("stage-export-environment-sound"),root=resolve(import.meta.dir,".."),library=resolve(root,"library");
 const image=resolve(data,"test.png");await exec(mediaTool("ffmpeg"),["-v","error","-n","-f","lavfi","-i","color=c=orange:s=960x540:r=1","-frames:v","1","-threads","1",image]);
 const png=await readFile(image),ref="/guides/design-assets/real-foley-evening/village-evening.mp3",bytes=await readFile(resolve(library,ref.slice(1)));
 const {createHash}=await import("node:crypto");
 const stage={...createEmptyStoryStage(),duration:.51,environment_audio:[{id:"village",asset:{ref,sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length},gain:.4,link:"constant" as const,invert:false,offset:1}]};
 const capture:typeof captureStoryStageFrames=async(input,consume)=>{for(let i=0;i<input.frames;i++)await consume(png,i)};
 const service=new StoryStageExports({data,library,base:"http://127.0.0.1:18735",readStage:async()=>({revision:4,stage})},capture);
 try{const job=await service.handle({op:"start",project_id:1,expected_revision:4,fps:12});const result=await wait(service,job.id);expect(result.state).toBe("ready");expect((await probeStreams(service.file(result.id)!)).streams.map((s:{codec_name:string})=>s.codec_name)).toEqual(["h264","aac"]);}
 finally{await service.close()}
},20000);
