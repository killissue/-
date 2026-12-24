import { readFileSync } from "node:fs";
import { z } from "zod";
import type { ReviewCaseRecord } from "../../shared/review-case";
import { UntrackedMotion, studyInput, studyMotion, type MotionStudy } from "./reverse-motion";

const text = (path:string) => readFileSync(new URL(path,import.meta.url),"utf8");
const runtime = text("../../shared/trajectory.mjs");
const preview = text("./motion-kit/preview.html").replace("/*RUNTIME*/",()=>runtime);
const regression = text("./motion-kit/regression.mjs");
const pretty = (value:unknown) => JSON.stringify(value,null,2);
const bounds = "适用于稳定纯色背景上的单一紧凑主体，只迁移屏幕中心轨迹。无法分离运镜、形变、材质或接触力。";
const requestSchema = studyInput.extend({
  proposal:z.strictObject({caseId:z.number().int().positive(),license:z.string().trim().min(1).max(200),
    key:z.string().regex(/^[a-f0-9]{64}$/)}).optional()
});

export function motionPreview(study:MotionStudy, includeFrames=true) {
  const data = JSON.stringify({...study,images:includeFrames?study.images:undefined}).replaceAll("<","\\u003c");
  return preview.replace("/*STUDY*/null",()=>data);
}

export function motionKit(study:MotionStudy) {
  if (!study.usable) throw Error("误差超限，请缩短窗口或调整观察框。");
  const {source,region,key,track,samples,check,turns}=study;
  const slug="motion-"+key.slice(0,16);
  const variable="motion:"+key;
  const files:Record<string,string>={
    "manifest.json":pretty({schema:study.schema,slug,status:"draft",source,region,variable,
      entry:"runtime/trajectory.mjs",parameters:"parameters/motion.json",checks:"validation/regression.mjs"}),
    "parameters/motion.json":pretty(track),
    "runtime/trajectory.mjs":runtime,
    "examples/preview.html":motionPreview(study,false),
    "validation/evidence.json":pretty({samples,check,turns}),
    "validation/regression.mjs":regression,
    "SKILL.md":`---
name: ${slug}
description: 在新主体上复演 ${track.frames} 帧的平面位移，支持改起点、镜像、缩放与变速。
---

# 轨迹复演

${bounds} 打开 examples/preview.html 对照采样点、重建曲线和新主体。预览是导出时的快照。
按 manifest.json 回到参考片检查转向、落点和遮挡。来源许可需另核，草稿不代表验收。

从 runtime/trajectory.mjs 导入 position，读取 parameters/motion.json 为 track。
调用 position(track, seconds, {origin:[0.2,0.4], scale:[0.7,0.7], speed:1})。
时间从片段起点算，返回 [x,y] 分别乘画布宽高得到锚点。向右、向下为正。
省略第三个参数保留原轨迹。以首帧为锚，负缩放可镜像，移出画面时调整起点。

运行 node validation/regression.mjs 复查留出帧、最大偏差、镜像和变速。
每四帧留出第三帧，末帧除外。误差在 128 × 72 采样网格计算。
在独立题材分别渲染启用和停用轨迹的版本，核对动作意图和节奏。试验变量用 ${variable}。
`
  };
  return {slug,variable,files};
}

type Call=(name:string,args:unknown)=>Promise<unknown>;
export async function proposeMotion(study:MotionStudy,projectId:number,caseId:number,license:string,call:Call) {
  const {slug,variable,files}=motionKit(study);
  const {case:record,reverse_evidence}=await call("getReviewCase",{id:caseId,verify_reverse_evidence:true}) as {
    case:ReviewCaseRecord;reverse_evidence?:{available:boolean}};
  const saved=record.reverse_trial;
  if (record.project_id!==projectId || record.kind!=="strength" || !saved ||
      record.resolution?.decision!=="confirm" || !["confirmed","closed"].includes(record.status) ||
      !reverse_evidence?.available || saved.trial.variable!==variable ||
      saved.source.id!==study.source.id || saved.source.start!==study.source.start || saved.source.end!==study.source.end)
    throw Error("请先完成同项目、同片段、同轨迹编号的原题和异题对照，并确认优势案件。");
  return call("proposeCapability",{
    run_id:saved.run_id,system_id:"core",
    unit:{id:"skills/"+slug,name:"轨迹复演 · "+slug.slice(7),kind:"skill",version:"1.0.0",
      source:{origin:"逆向案件 #"+caseId+" · "+study.source.id,license},io:{input:"SKILL.md"},
      description:bounds,triggers:["轨迹复演","位移迁移"],body:{variable,case_id:caseId,source:study.source,region:study.region}},
    files:Object.entries(files).map(([path,value])=>({path,data_base64:Buffer.from(value).toString("base64")})),
    purpose:saved.trial.rule,applies_when:["单主体平面位移"],known_defects:[bounds],
    example:"打开 examples/preview.html，运行 node validation/regression.mjs。",
    evidence:{batch_ids:saved.outputs.map(item=>item.batch_id)}
  });
}

export async function motionRequest(folder:string,projectId:number,body:unknown,call:Call) {
  const {proposal,...input}=requestSchema.parse(body);
  let study:MotionStudy;
  try {study=await studyMotion(folder,input);}
  catch(error){
    // A timing observation must never supply a trajectory or bypass proposal validation.
    if(proposal || !(error instanceof UntrackedMotion))throw error;
    return {mode:"timing",source:input.source,reason:error.message,evidence:error.evidence,stills:error.stills,
      key:null,kit:null,preview:null,check:null};
  }
  if (proposal) {
    if(proposal.key!==study.key) throw Error("轨迹已变化，请重新分析。");
    return proposeMotion(study,projectId,proposal.caseId,proposal.license,call);
  }
  return {mode:"trajectory",key:study.key,check:study.check,preview:motionPreview(study),kit:study.usable?motionKit(study):null};
}
