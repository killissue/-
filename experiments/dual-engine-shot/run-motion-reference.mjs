import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { directorCall } from "../../scripts/lib/director-api.mjs";
import { appRoot, fixtureRoot, extractFrame, probeVideo, renderShot } from "./render-tools.mjs";

const endpoint=process.env.DIRECTOR_URL||"http://127.0.0.1:18735";
const call=(action,args)=>directorCall(action,args,endpoint);
const fileSuffix=randomUUID().slice(0,8);
const timing={width:960,height:540,duration_frames:120,timebase:{fps_num:24,fps_den:1}};
const project=await call("createProject",{name:"琥珀回响 · 动作参考样片",
  goal:"用 5 秒原创样片验证收藏参考、关键帧拆解、设计段落、审片同步定位。",
  script:"软体起势、压扁并回到原状。原创版用琥珀灯芯演绎相同的弹性运动，舞台色随受力变化。"});
await call("setProjectFps",{project_id:project.id,fps:24});
await call("upsertScene",{project_id:project.id,slug:"rebound",title:"琥珀回响",dur_frames:120,intent:"看清起势、压缩、回弹、趋稳。",
  style:"暗紫空间、琥珀主光、舞台边衬线与投影",camera:"固定镜头",motion:"沿收藏参考的动作节拍",material:"软质发光体",
  sound:"无声节拍样片",keep:"保留主体和背景的色相区分",avoid:"平铺和重复淡入",layers:[],marks:[],cues:[]});
const {state:{segments:[segment]}}=await call("applyDesignSpace",{project_id:project.id,expected_revision:0,operation:{kind:"initialize",from:"scenes"}});
const {id:run_id}=await call("createRun",{project_id:project.id,title:"5 秒样片 · 从收藏到对照",acceptance_checks:["两版 5 秒媒体可播放"]});
console.log(JSON.stringify({project:project.id,run:run_id,status:"created"}));
const tools={
  reference:"Remotion 4.0.543 / Edge / 导演台收藏",
  capture:"FFprobe / FFmpeg",
  analyze:"FFmpeg / 导演台像素变化分析",
  render:"Remotion 4.0.543 / Edge",
  verify:"FFmpeg / FFprobe",
  review:"Edge / Playwright / 导演台审片",
};
await call("planRunSteps",{run_id,steps:[
  {key:"motion",title:"从收藏到动作对照",tool:"导演台"},
  ...Object.entries({reference:"制作并收录参考",capture:"抽取参考帧",analyze:"拆解动作并挂到设计段落",
    render:"按参考节拍渲染原创版",verify:"检查媒体与交付",review:"验证审片对照"}).map(([key,title])=>({key,title,tool:tools[key],parent_key:"motion"})),
]});
await call("claimRun",{id:run_id,claimed_by:"Codex"});
await call("startRun",{id:run_id});
await call("recordRunDecision",{run_id,key:"render",decision:{source:"ai",choice:"固定帧时钟，用现有 Remotion 渲染两版",
  reason:"两版共享 24 fps 便于核查时间点。采用不同的主体形态、主色与光线，以投影和边线保留构图层次。",
  lesson_ids:[7,10],next:"先验证媒体帧数和解码，再在导演台复查同步定位。"}});

const deliveryName=`motion-reference-${run_id}-${fileSuffix}`;
const path=resolve(appRoot,process.env.DIRECTOR_DELIVERABLES_DIR||"deliverables",deliveryName);
const ref=file=>`deliverables/${deliveryName}/${file}`;
await mkdir(path,{recursive:true});
const directoryNames={reference:`reference-${fileSuffix}`,original:`original-${fileSuffix}`};
const write=(directory,file,contents)=>writeFile(resolve(directory,file),JSON.stringify(contents,null,2)+"\n",{flag:"wx"});
async function render(variant,beats) {
  const dir=resolve(path,directoryNames[variant]);
  await mkdir(resolve(dir,"source"),{recursive:true});
  await mkdir(resolve(dir,"public"));
  await copyFile(resolve(fixtureRoot,"motion-reference.jsx"),resolve(dir,"source/composition.jsx"));
  await write(resolve(dir,"source"),"beats.json",beats);
  await renderShot(dir,variant,{timing,compositionId:variant==="reference"?"MotionReference":"MotionOriginal"});
  return `${directoryNames[variant]}/${variant}.mp4`;
}
async function step(key,note,work) {
  const progress=(status,message,evidence)=>call("updateRunStep",{run_id,key,tool:tools[key],status,note:message,evidence});
  await progress("running",note);
  console.log(`${key}: ${note}`);
  try {
    const {result,note:done,evidence}=await work();
    await progress("completed",done,evidence);
    return result;
  } catch(error) {
    await progress("failed",String(error.message??error).slice(0,1900)).catch(console.error);
    throw error;
  }
}

const source=await step("reference","制作固定镜头的珊瑚色软体参考，并收录到我的收藏。",async()=>{
  const video=await render("reference",{onset:21,rebound:39,settle:62});
  const {batch_id}=await call("addRunBatch",{run_id,full_timeline:true,note:"原创制作的动作参考。固定 24 fps。",
    outputs:[{label:"软体回弹 · 参考视频",ref:ref(video)}]});
  const {id}=await call("collectReviewMedia",{run_id,batch_id,ref:ref(video),title:"软体回弹 · 5 秒动作参考",
    tags:["动作参考","柔性动画"],note:"用于观察形变的起势、最大变化、回弹与停稳。"});
  return {result:{video,id,batch_id},note:"参考片已交付并生成独立收藏。",evidence:ref(video)};
});
const info=await step("capture","用 FFprobe 读取时长，并用 FFmpeg 抽取压缩附近的整帧。",async()=>{
  const result=await call("probeCollectionMotion",{id:source.id});
  assert.equal(result.duration,5);
  await extractFrame(resolve(path,source.video),39,resolve(path,"reference-frame-39.png"));
  return {result,note:"确认 5.000 秒，抽取第 39 帧以核查主体形变。",evidence:ref("reference-frame-39.png")};
});
const analysis=await step("analyze","在主体观察框取 120 帧，计算动作开始、变化峰值、可能的回弹和趋稳。",async()=>{
  const result=await call("analyzeCollectionMotion",{id:source.id,range:{start:0,end:info.duration,region:[38,29,34,43]}});
  assert.equal(result.frames,120);
  const points=result.points.map(({kind,frame})=>({kind,frame,seconds:frame/24}));
  for(const kind of ["onset","peak","rebound","settle"]) assert(points.some(point=>point.kind===kind),`缺少 ${kind}`);
  const {revision}=await call("getDesignSpace",{project_id:project.id});
  await call("applyDesignSpace",{project_id:project.id,expected_revision:revision,actor:"ai",
    operation:{kind:"motion_reference",segment_id:segment.id,reference:{collection_id:source.id,analysis_id:result.id,target_start_frame:0}}});
  const context=await call("getDesignCandidateContext",{project_id:project.id,segment_id:segment.id});
  const interpreted=JSON.parse(context.json).segment.motion_reference;
  assert.equal(interpreted.analysis_id,result.id);
  await write(path,"motion-timing.json",{run_id,collection_id:source.id,analysis_id:result.id,tool:tools.analyze,sample_fps:24,
    range:result.range,points});
  return {result:points,note:`挂到设计段落。参考取样帧 ${points.map(point=>point.frame).join("、")}。`,evidence:ref("motion-timing.json")};
});
const original=await step("render","依据起势、回弹和趋稳帧，渲染新的琥珀灯芯动效。",async()=>{
  const beats=Object.fromEntries(analysis.map(point=>[point.kind,point.frame]));
  const result=await render("original",beats);
  return {result,note:"Remotion 已输出琥珀回响，背景由冷紫向暖色过渡。",evidence:ref(result)};
});
await step("verify","用 FFprobe 核对两版媒体的实际帧数、帧率和时长，再登记原创批次。",async()=>{
  const details={};
  for(const file of [source.video,original]) {
    const {width,height,r_frame_rate,nb_read_frames,duration,codec_name}=await probeVideo(resolve(path,file));
    assert.deepEqual([width,height,r_frame_rate,Number(nb_read_frames),Number(duration),codec_name],[960,540,"24/1",120,5,"h264"]);
    details[file]={width,height,r_frame_rate,nb_read_frames,duration,codec_name};
  }
  await write(path,"media-check.json",details);
  const {batch_id}=await call("addRunBatch",{run_id,expected_previous_batch_id:source.batch_id,full_timeline:true,
    note:"琥珀回响。按参考动作时间重编形变和背景光。",outputs:[
      {label:"参考动作帧记录",ref:ref("motion-timing.json")},
      {label:"媒体检查",ref:ref("media-check.json")},
      {label:"琥珀回响 · 原创版",ref:ref(original)},
    ],checks:[{check:"两版 5 秒媒体可播放",result:"pass",note:"解码通过；H.264，960×540，24 fps，均为 120 帧。",evidence:ref("media-check.json")}]});
  return {note:`已登记原创批次 ${batch_id}。两段视频均通过完整解码和时间轴检查。`,evidence:ref("media-check.json")};
});
console.log(JSON.stringify({project:project.id,run:run_id,collection:source.id,asset:ref(original),segment:segment.id,points:analysis}));
