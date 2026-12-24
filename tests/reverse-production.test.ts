import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {readFile,readdir} from "node:fs/promises";
import {createApplication} from "../runtime/application";
import {contextHub} from "../runtime/context-hub";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
import {referenceChunk,referenceLimit} from "../shared/reverse-upload";
import {receiveReference} from "../server/src/reverse-upload";
import {reverseVideoDir} from "../server/src/reverse-video";
import {draftReverseSegment} from "../server/src/reverse-segment";
import {motionRequest} from "../server/src/motion-kit";
import {annotatedTracks} from "../shared/reverse-engineering";
import {position} from "../shared/trajectory.mjs";
import {canvasScene} from "../client/src/live/canvas-scene";

const root=resolve(import.meta.dir,"..");
test("分块导入，复杂背景回退，分镜与手动轨迹按冻结帧交接",async()=>{
  const dir=testDir("reverse-production"),app=await createApplication(root,dir,true);
  const call=async(name:string,args:object)=>(await app.call(name,args)).data as any;
  try{
    const {id:project_id}=await call("createProject",{name:"原片",goal:"短叙事动画",project_mode:"reverse"});
    const created=Number((app.raw.query("select created_at from projects where id=?").get(project_id) as {created_at:number}).created_at);
    const folder=reverseVideoDir(dir,project_id,created);
    const file=resolve(dir,"wide.mp4");
    await runFfmpeg(["-v","error","-f","lavfi","-i","testsrc2=size=108x192:rate=30:duration=2","-c:v","libx264","-pix_fmt","yuv420p",file]);
    // A legal MP4 free box keeps the fixture fast and exceeds the former 12 MiB limit.
    const padding=Buffer.alloc(13*1024*1024);padding.writeUInt32BE(padding.length);padding.write("free",4);
    const data=Buffer.concat([await readFile(file),padding]);
    function part(offset:number,token="",total=data.length){
      const f=new FormData();
      f.set("file",new File([new Uint8Array(data.subarray(offset,offset+referenceChunk))],"wind.mp4"));
      f.set("offset",String(offset));f.set("token",token);f.set("total",String(total));return f;
    }
    await expect(receiveReference(folder,part(0,"",referenceLimit+1))).rejects.toThrow("分块");
    const first=await receiveReference(folder,part(0));
    expect(first.offset).toBe(referenceChunk);
    await expect(receiveReference(folder,part(referenceChunk,"other"))).rejects.toThrow("位置");
    const {clip}=await receiveReference(folder,part(referenceChunk,first.token));
    expect(clip?.bytes).toBe(data.length);
    expect((await readdir(folder)).some(f=>f.endsWith(".part"))).toBeFalse();
    const source={id:clip!.id,start:0,end:1.5};
    const input={source,region:[0,0,100,100]};
    const fail=async()=>{throw Error("no proposal")};
    const r=await motionRequest(folder,project_id,input,fail) as any;
    expect(r).toMatchObject({mode:"timing",kit:null,key:null});
    expect(r.stills.map((x:any)=>x.frame)).toEqual([0,18,35]);
    await expect(motionRequest(folder,project_id,{...input,proposal:{key:"1".repeat(64),caseId:1,license:"test"}},fail)).rejects.toThrow();
    const {scene}=await draftReverseSegment(root,folder,30,{...input,objects:[{name:"玻璃罩",x:.2,y:.4}],camera:"跟拍",motion:"举起"});
    expect(scene.dur_frames).toBe(45);
    expect(scene.layers[0]?.at).toEqual({x:.2,y:.4});
    expect(scene.marks.every(m=>m.frame>=0&&m.frame<45&&m.source_mark.second<1.5)).toBeTrue();
    const anchors=[6,18].map((frame,i)=>({name:"point-"+i,note:"玻璃罩",frame,source_mark:{id:source.id,second:frame/30,basis:"media",roi:[.2+i*.4,.2,.1,.1]}}));
    expect(annotatedTracks(source,30,45,[...anchors,anchors[0]])).toEqual([]);
    expect(annotatedTracks({...source,end:.5},30,15,anchors)).toEqual([]);
    await call("setProjectFps",{project_id,fps:30});
    const shot=await call("upsertScene",{project_id,slug:"glass",...scene,marks:[...scene.marks,...anchors]});
    const run=await call("createRun",{project_id});
    await call("upsertScene",{project_id,id:shot.id,marks:[]});
    const focus=await call("getRunFocus",{run_id:run.id,scene_id:"glass"});
    expect(focus.resource_stage_guidance[0].resources).toContain("public-sign-figure");
    const track=focus.reference_clip.manual_tracks[0];
    expect(track.basis).toBe("manual");
    expect(position(track,.4)[0]).toBeCloseTo(.45);
    expect(position(track,1)[0]).toBeCloseTo(.65);
    const hub=contextHub(app.raw,{run:run.id,scene:"glass",stage:"production"},resolve(root,"library")) as any;
    expect(hub.brief.resource_stage_guidance[0].resource_id).toBe("code-animation-m5");
  }finally{app.reader.raw.close();app.raw.close();}
},30000);

test("纯画布试演按原帧率取秒，左右两次调用不共享状态",()=>{
  const seen:number[][]=[];
  const make=canvasScene({title:"test",frames:90,width:216,height:384,fps:30,controls:[]},()=>{
    let count=0;
    return (_,time,scale,_params,frame)=>seen.push([time,scale,frame,++count]);
  });
  const ctx={canvas:{width:108},save(){},restore(){}} as unknown as CanvasRenderingContext2D;
  make().draw(ctx,45,{},null);make().draw(ctx,45,{},null);
  expect(seen).toEqual([[1.5,.5,45,1],[1.5,.5,45,1]]);
});
