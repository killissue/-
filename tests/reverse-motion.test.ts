import { expect,test } from "bun:test";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";
import { importReverseVideo } from "../server/src/reverse-video";
import { fitTrajectory, studyMotion } from "../server/src/reverse-motion";
import { motionKit, motionRequest, proposeMotion } from "../server/src/motion-kit";
import { proposalUnitSchema } from "../shared/capability-proposal";

test("held-out deviation stays visible and a return is localized",()=>{
  const samples=Array.from({length:25},(_,i):[number,number,number]=>[i,(12-Math.abs(12-i))/24,.25]);
  samples[6]![2]=.55;
  const {track,turns,check}=fitTrajectory(samples,128,72);
  expect(track.keys.map(k=>k[0])).toEqual([0,12,24]);
  expect(turns).toEqual([12]);
  expect(check.worst).toBe(6);
  expect(check.heldOutRms).toBeGreaterThan(1.5);
});

test("MP4 to a portable replay with source-free evidence and guarded proposal",async()=>{
  const folder=testDir("reverse-motion");
  const mp4=resolve(folder,"fixture.mp4");
  await runFfmpeg(["-v","error","-f","lavfi","-i","color=0x142133:s=512x288:r=24:d=2",
    "-f","lavfi","-i","color=0xffb94c:s=36x36:r=24:d=2","-filter_complex",
    "overlay=x='30+180*t':y='30+150*abs(sin(PI*t))':shortest=1","-pix_fmt","yuv420p","-c:v","libx264",mp4]);
  const {id}=await importReverseVideo(folder,new File([await Bun.file(mp4).arrayBuffer()],"test.mp4"));
  const source={id,start:.125,end:1.625};
  const region:[number,number,number,number]=[0,0,100,100];
  const sharp=await studyMotion(folder,{source:{id,start:.25,end:1.75},region});
  expect(sharp.check.worst).toBe(18);
  expect(sharp.usable).toBe(false);
  expect(()=>motionKit(sharp)).toThrow("误差");
  const study=await studyMotion(folder,{source,region});
  expect(study.track.frames).toBe(36);
  expect(study.samples[0]![1]).toBeCloseTo(70/512,2);
  expect(study.track.keys.length).toBeLessThanOrEqual(18);
  expect(study.check.heldOutRms).toBeLessThan(1);
  const {files,variable}=motionKit(study);
  expect(JSON.stringify(files)).not.toContain(study.images[0]!);
  for(const [name,text] of Object.entries(files)){
    const path=resolve(folder,name);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,text);
  }
  expect(execFileSync("node",[resolve(folder,"validation/regression.mjs")],{encoding:"utf8"})).toContain("mirrorAndRetime: true");
  await expect(studyMotion(folder,{source,region:[0,0,20,100]})).rejects.toThrow("分离主体");
  await expect(studyMotion(folder,{source:{...source,end:3},region})).rejects.toThrow("本项目");
  await expect(motionRequest(folder,1,{source,region,proposal:{caseId:1,key:"0".repeat(64),license:"自制"}},async()=>null)).rejects.toThrow("轨迹已变化");
  const record={project_id:1,kind:"strength",status:"confirmed",resolution:{decision:"confirm"},
    reverse_trial:{run_id:2,source,trial:{variable,rule:"固定轨迹"},outputs:["a","b","c","d"].map(batch_id=>({batch_id}))}};
  let available=false;
  const call=async(name:string,args:unknown)=>{
    if(name==="getReviewCase")return {case:record,reverse_evidence:{available}};
    expect(name).toBe("proposeCapability");
    const draft=args as {unit:unknown;evidence:{batch_ids:string[]}};
    expect(proposalUnitSchema.parse(draft.unit).kind).toBe("skill");
    expect(draft.evidence.batch_ids).toEqual(["a","b","c","d"]);
    return {id:3};
  };
  await expect(proposeMotion(study,1,1,"自制",call)).rejects.toThrow("优势案件");
  available=true;
  await expect(proposeMotion(study,2,1,"自制",call)).rejects.toThrow("优势案件");
  await expect(proposeMotion({...study,key:"0".repeat(64)},1,1,"自制",call)).rejects.toThrow("优势案件");
  expect(await proposeMotion(study,1,1,"自制",call)).toEqual({id:3});
  writeFileSync(resolve(folder,id+".mp4"),"changed");
  await expect(studyMotion(folder,{source,region})).rejects.toThrow("已改变");
},15000);
