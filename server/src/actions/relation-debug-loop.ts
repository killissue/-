import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { defineAction, type ActionsModule, z } from "../../../runtime/actions";
import { verifyVideoOutput } from "../../../scripts/lib/video-output.mjs";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { getRunRow } from "./lib/run";
import { loadRecord } from "./run-mode";
import { lessonActions } from "./lessons";
import { localRenderFile, readRenderReceipt, relationObservation, renderFileHash, sceneRenderContract } from "./lib/render-relations";

import {checkRenderReadiness,renderReadiness,rendererInventory} from "./lib/render-preflight";

const sceneId=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const ref=z.string().min(1).max(500);
const maxCandidates=3 as const;
const requiredRelations=z.array(z.strictObject({
  kind:z.enum(["bound_to","occludes","in_front"]),from:sceneId,to:sceneId,
})).min(1).max(12);
const observation=relationObservation.extend({
  defects:z.array(z.number().nonnegative()).length(4),
});
const report=z.object({
  video_ref:ref, receipt_ref:ref, video_sha256:digest,
  width:z.number(), height:z.number(),
  findings:z.array(observation),
});
const state=z.object({
  rounds:z.array(z.object({
    evidence:report,
    decision:z.enum(["baseline","keep","reject"]),
  })).max(maxCandidates+1),
  best:z.number().int().nonnegative(),
  status:z.enum(["awaiting","revise","passed","no_gain","limit"]),
  no_gain:z.number().int().nonnegative(),
});
type State=z.infer<typeof state>;
const empty=():State=>({rounds:[],best:0,status:"awaiting",no_gain:0});
const busy=new Set<string>();
const hasDefect=(item:z.infer<typeof observation>)=>item.defects.some(n=>n>0);
const failure=(message:string)=>new BusinessError(message);

export const relationDebugActions={
  reviewRenderRelationAttempt:defineAction({
    description:"试制与复测专用：先取单镜头冻结图谱及对应经验，再提交基线和候选的短片及实际渲染回执。比较相同帧区间，保存最佳候选与每轮证据；连续两轮无改善或三轮用尽即停。不自动修、发布或覆盖文件。",
    request:z.discriminatedUnion("phase",[
      z.strictObject({phase:z.literal("preflight"),run_id:z.number().int().positive(),scene_id:sceneId,required_relations:requiredRelations.optional(),renderer_inventory:rendererInventory.optional()}),
      z.strictObject({phase:z.literal("review"),run_id:z.number().int().positive(),scene_id:sceneId,
        required_relations:requiredRelations,digest,expected_rounds:z.number().int().min(0).max(maxCandidates+1),
        video_ref:ref.regex(/\.mp4$/i),receipt_ref:ref.regex(/\.render-receipt\.json$/)}),
    ]),
    response:z.object({
      contract:sceneRenderContract,
      state,
      max_candidates:z.literal(maxCandidates),
      render_readiness:renderReadiness.optional(),
      lessons:z.array(z.object({id:z.number(),rule:z.string(),excerpt:z.string()})).optional(),
    }),
    async handler(ctx,args){
      const run=await getRunRow(ctx,args.run_id);
      const mode=(await loadRecord(ctx,run)).record;
      if(mode.mode!=="debug"||!["running","claimed"].includes(run.status))throw failure("当前执行单不是活跃调试模式");
      const pack=JSON.parse(run.taskPackJson) as {render_relations?:Record<string,unknown>; scenes?:{id:string;style?:unknown}[]};
      const c=sceneRenderContract.safeParse(Object.hasOwn(pack.render_relations??{},args.scene_id)?pack.render_relations?.[args.scene_id]:null);
      if(!c.success||c.data.scene_id!==args.scene_id)throw failure("当前镜头没有冻结的渲染关系，请先补齐编导图谱");
      const contract=c.data;
      for(const need of args.required_relations??[])
        if(!contract.relations.some(edge=>edge.kind===need.kind&&edge.from===need.from&&edge.to===need.to))
          throw failure("冻结图谱缺少要复测的关系："+need.from+" → "+need.to);
      const key="debug_relation_"+createHash("sha256").update(JSON.stringify([run.id,run.createdAt,mode.switches,contract.digest])).digest("hex");
      const db=ctx.db<typeof schema>();
      const read=async()=>{
        const [row]=await db.select().from(schema.settings).where(eq(schema.settings.key,key));
        return row?state.parse(JSON.parse(row.value)):empty();
      };
      if(args.phase==="preflight"){
        // Use the existing verified lesson index and return IDs that AI can inspect individually.
        const style=pack.scenes?.find(scene=>scene.id===args.scene_id)?.style;
        const query=[contract.relations.some(e=>e.kind==="bound_to")?"道具绑定 锚点 手柄":"",contract.relations.some(e=>e.kind==="occludes"||e.kind==="in_front")?"图层 遮挡 前后":"", typeof style==="string"?style.slice(0,50):""].filter(Boolean).join(" ");
        const hits=await lessonActions.searchLessons.handler(ctx,{query,status:"verified",limit:3,offset:0});
        return {contract,state:await read(),max_candidates:maxCandidates,lessons:hits.lessons,
          ...(args.renderer_inventory===undefined?{}:{render_readiness:checkRenderReadiness(contract,args.renderer_inventory)})};
      }
      const lock=ctx.paths.data+"\0"+key;
      if(busy.has(lock))throw failure("该镜头正在核验，请稍后读预检回执");
      busy.add(lock);
      try {
        return await audited(ctx,{module:"runmode",action:"复测镜头渲染关系",targetType:"run",targetId:run.id},async()=>{
          if(args.digest!==contract.digest)throw failure("图谱版本不符，请重新预检");
          const before=await read();
          if(args.expected_rounds!==before.rounds.length)throw failure("轮次已变化，请重新预检");
          if(!["awaiting","revise"].includes(before.status))throw failure("该镜头复测已停止");
          if(before.rounds.some(r=>r.evidence.video_ref===args.video_ref||r.evidence.receipt_ref===args.receipt_ref))
            throw failure("请为新候选另存文件，不覆盖已有证据");
          const proof=await readRenderReceipt(ctx,args.receipt_ref);
          const shot=proof.scenes[0];
          if(proof.run_id!==run.id||proof.scenes.length!==1||shot?.id!==contract.scene_id||shot.digest!==contract.digest)
            throw failure("回执不属于当前执行单及冻结镜头");
          const checks=new Map(shot.checks.map(x=>[x.id,x]));
          if(checks.size!==shot.checks.length||checks.size!==contract.relations.length)throw failure("回执检查项缺失或重复");
          const findings=contract.relations.map(rule=>{
            const check=checks.get(rule.id), n=rule.scope!.end_frame-rule.scope!.start_frame, jump=rule.anchors?.max_handoff_px;
            if(!check||check.tested_frames!==n||check.overlap_frames>n||check.failed_frames>n||(jump!==undefined&&check.handoff_px==null))
              throw failure("无完整同帧证据："+rule.id);
            return {...check,defects:[check.failed_frames,Number(rule.kind==="occludes"&&!check.overlap_frames),
              Math.max(0,check.max_error_px-(rule.anchors?.max_error_px??0)),
              jump===undefined?0:Math.max(0,check.handoff_px!-jump)]};
          });
          const path=await localRenderFile(ctx,args.video_ref);
          if(await renderFileHash(path)!==proof.video_sha256)throw failure("回执与短片不匹配");
          const media=await verifyVideoOutput(path);
          if(media.frames!==contract.frames||Math.abs(media.fps-contract.fps)>0.0001||
            Math.abs(media.start_seconds??Infinity)>.002)throw failure("短片帧数、帧率或起始时间与冻结镜头不符");
          const best=before.rounds[before.best]?.evidence;
          if(best&& (best.width!==media.width||best.height!==media.height))throw failure("候选分辨率与基线不同");
          if(best&&await renderFileHash(await localRenderFile(ctx,best.video_ref))!==best.video_sha256)
            throw failure("保留样的文件已变化，停止复测");
          const flat=findings.flatMap(x=>x.defects);
          const same=before.rounds.find(r=>r.evidence.video_sha256===proof.video_sha256);
          if(same&&JSON.stringify(same.evidence.findings)!==JSON.stringify(findings))
            throw failure("同一短片提交了不同观测，先核对渲染回执");
          const prior=best?.findings.flatMap(x=>x.defects)??[];
          const improved=!!best&&flat.every((n,i)=>n<=prior[i]!)&&flat.some((n,i)=>n<prior[i]!);
          const decision=!best?"baseline":improved?"keep":"reject";
          const no_gain=decision==="reject"?before.no_gain+1:0;
          const bestIndex=decision==="reject"?before.best:before.rounds.length;
          const rounds=[...before.rounds,{decision,evidence:{video_ref:args.video_ref,receipt_ref:args.receipt_ref,
            video_sha256:proof.video_sha256,width:media.width,height:media.height,findings}}];
          const status=!rounds[bestIndex]!.evidence.findings.some(hasDefect)?"passed":
            no_gain>=2?"no_gain":rounds.length>=maxCandidates+1?"limit":"revise";
          if(await renderFileHash(path)!==proof.video_sha256)throw failure("核验期间短片已变化");
          const current=await getRunRow(ctx,run.id);
          if(current.taskPackJson!==run.taskPackJson||current.status!==run.status||
            (await loadRecord(ctx,current)).record.updated_at!==mode.updated_at)
            throw failure("核验期间执行单发生变化；结果未保存");
          const next=state.parse({rounds,best:bestIndex,no_gain,status});
          await db.insert(schema.settings).values({key,value:JSON.stringify(next)})
            .onConflictDoUpdate({target:schema.settings.key,set:{value:JSON.stringify(next)}});
          return {contract,state:next,max_candidates:maxCandidates};
        },result=>({detail:args.scene_id+" · "+result.state.status}));
      } finally {busy.delete(lock);}
    },
  }),
} satisfies ActionsModule;
