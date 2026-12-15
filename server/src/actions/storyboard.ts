import { asc, desc, eq } from "drizzle-orm";
import { type Ctx, type LocalDatabase, defineAction, z } from "../../../runtime/actions";
import { probeStreams } from "../../../scripts/lib/video-output.mjs";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { localRenderFile } from "./lib/render-relations";
import { getRunRow, parseRunBatches, parseRunOutputs, type RunRow } from "./lib/run";

type Output = {ref:string; label:string};
type Database = Pick<LocalDatabase<typeof schema>,"select"|"insert">;
const isBoard = (o:Output) => /(?:^|\/)(?:shots|storyboard|分镜|分镜表)\.md$/i.test(o.ref);
const cells = (line:string) => line.trim().replace(/^\||\|$/g,"").split("|").map(x=>x.trim());

export function parseStoryboard(text:string, fps:number) {
  const lines=text.split(/\r?\n/);
  const header=lines.findIndex(line=>/^(镜头|分镜).*时间/.test(cells(line)[0] ?? "") && line.includes("|"));
  if (header<0 || cells(lines[header]!).length!==3 || !/口播|旁白/.test(cells(lines[header]!)[1]!) ||
      !/画面|动作/.test(cells(lines[header]!)[2]!) || !cells(lines[header+1]??"").every(c=>/^:?-{3,}:?$/.test(c)))
    throw new BusinessError("分镜表应包含镜头与时间（秒）、口播与重音、画面动作三列，请核对格式。");
  const shots=[];
  let end=0;
  for (const line of lines.slice(header+2)) {
    if (!line.trim() || /^#/.test(line.trim())) break;
    const [time, sound, motion,...extra]=cells(line);
    const m=time?.match(/^(\d+)\s+(\d+(?:\.\d+)?)\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*秒?$/);
    const start=Math.round(Number(m?.[2])*fps), next=Math.round(Number(m?.[3])*fps);
    if (!m || Number(m[1])!==shots.length+1 || start!==end || !Number.isSafeInteger(next) || next<=start ||
        extra.length || !sound || !motion || shots.length>=500)
      throw new BusinessError("分镜表第 "+(shots.length+1)+" 镜缺少内容、镜号或时间不连续，未导入。");
    const title=motion.split(/[，。；]/)[0]!.slice(0,32) || "镜头 "+m[1];
    shots.push({title, intent:motion, motion, sound, durFrames:next-start, sortOrder:shots.length, slug:"shot-"+m[1]});
    end=next;
  }
  if (!shots.length) throw new BusinessError("分镜表里没有镜头");
  return {shots,frames:end,fps};
}

export async function prepareStoryboard(ctx:Ctx,run:RunRow,outputs:Output[],full:boolean,explicit=false) {
  const refs=outputs.filter(isBoard);
  if (!refs.length) return;
  const pack=JSON.parse(run.taskPackJson);
  if (!Array.isArray(pack.scenes) || pack.scenes.length || pack.voice_version_id || pack.purpose==="sketch") return;
  const db=ctx.db<typeof schema>();
  const existing=db.select({id:schema.scenes.id}).from(schema.scenes).where(eq(schema.scenes.projectId,run.projectId)).limit(1).get();
  if (existing && !explicit) return;
  if (existing) throw new BusinessError("项目已有场景，不能覆盖现有规划");
  if (refs.length!==1 || !Number.isSafeInteger(pack.fps) || pack.fps<1)
    throw new BusinessError("请提供唯一一份分镜表和确定的项目帧率");
  const file=Bun.file(await localRenderFile(ctx,refs[0]!.ref));
  if (file.size>512*1024) throw new BusinessError("分镜表超过 512 KiB，未导入");
  const board=parseStoryboard(await file.text(),pack.fps);
  if (full) {
    for (const output of outputs.filter(o=>/\.mp4$/i.test(o.ref))) {
      const probe=await probeStreams(await localRenderFile(ctx,output.ref),5000);
      const stream=probe.streams?.find((s:{codec_type:string})=>s.codec_type==="video");
      const [n,d]=String(stream?.avg_frame_rate).split("/").map(Number);
      if (!n || !d || n/d!==board.fps || Number(stream?.nb_frames)!==board.frames)
        throw new BusinessError("分镜时长或帧率与整片 MP4 不一致，未导入");
    }
  }
  return board;
}

export function insertStoryboard(tx:Database,projectId:number,board:ReturnType<typeof parseStoryboard>|undefined) {
  if (!board) return;
  const project=tx.select().from(schema.projects).where(eq(schema.projects.id,projectId)).get();
  if (!project || project.projectMode!=="production" || project.fps!==board.fps)
    throw new BusinessError("项目类型或帧率与分镜不匹配");
  if (tx.select({id:schema.scenes.id}).from(schema.scenes).where(eq(schema.scenes.projectId,projectId)).limit(1).get())
    throw new BusinessError("场景已变化，请刷新后核对，未覆盖已有规划");
  for (const shot of board.shots) tx.insert(schema.scenes).values({...shot,projectId}).run();
}

export const boardText=z.string().min(1).max(512*1024);
export function syncStoryboard(tx:Database,projectId:number,version:number|null,board:ReturnType<typeof parseStoryboard>) {
  const project=tx.select().from(schema.projects).where(eq(schema.projects.id,projectId)).get();
  if(!project || project.projectMode!=="production" || project.fps!==board.fps)
    throw new BusinessError("项目类型或帧率与分镜不匹配");
  const v=schema.projectVersions;
  const latest=tx.select({no:v.versionNo}).from(v).where(eq(v.projectId,projectId)).orderBy(desc(v.versionNo)).limit(1).get();
  if((latest?.no??null)!==version) throw new BusinessError("文案版本已变化，请重新核对分镜");
  const s=schema.scenes;
  const rows=tx.select({slug:s.slug,dur:s.durFrames,motion:s.motion,sound:s.sound}).from(s)
    .where(eq(s.projectId,projectId)).orderBy(asc(s.sortOrder),asc(s.id)).all();
  if(rows.length) {
    if(rows.length!==board.shots.length || rows.some((row,i)=>{
      const shot=board.shots[i]!;
      return row.slug!==shot.slug || row.dur!==shot.durFrames || row.motion!==shot.motion || row.sound!==shot.sound;
    })) throw new BusinessError("分镜与已有场景不一致，未覆盖现有规划。请核对镜号、时长、画面和声音。");
  } else insertStoryboard(tx,projectId,board);
  return {project_id:projectId,created:!rows.length,count:board.shots.length,frames:board.frames,fps:board.fps};
}

export const storyboardActions={
  syncProjectStoryboard:defineAction({
    description:"建单前校验分镜并同步到空白项目。已同步的分镜只核对，不覆盖人工调整。",
    request:z.object({project_id:z.number().int().positive(),fps:z.number().int().positive(),version_no:z.number().int().positive().nullable(),markdown:boardText}),
    response:z.object({project_id:z.number(),created:z.boolean(),count:z.number(),frames:z.number(),fps:z.number()}),
    async handler(ctx,args) {
      return audited(ctx,{module:"scene",action:"同步项目分镜",targetType:"project",targetId:args.project_id},async()=>{
        const board=parseStoryboard(args.markdown,args.fps);
        const result=ctx.db<typeof schema>().transaction(tx=>syncStoryboard(tx,args.project_id,args.version_no,board));
        if(result.created) ctx.invalidateQueries();
        return result;
      },result=>({detail:(result.created?"已导入":"已核对")+result.count+" 镜"}));
    },
  }),
  importRunStoryboard:defineAction({
    description:"将旧执行单已登记的 shots.md、storyboard.md 或分镜.md 同步到空白项目规划，不改冻结任务包。可按镜号补充标题与意图。",
    request:z.object({run_id:z.number().int().positive(),batch_id:z.string().min(1),
      descriptions:z.array(z.object({title:z.string().trim().min(1).max(80),intent:z.string().trim().min(1).max(500)})).max(500).optional()}),
    response:z.object({project_id:z.number(),count:z.number(),frames:z.number(),fps:z.number()}),
    async handler(ctx,args) {
      return audited(ctx,{module:"scene",action:"导入分镜表",targetType:"run",targetId:args.run_id},async()=>{
        const run=await getRunRow(ctx,args.run_id);
        const batch=parseRunBatches(run.batchesJson).find(b=>b.id===args.batch_id);
        const outputs=batch?.outputs ?? (args.batch_id==="final"?parseRunOutputs(run.outputsJson):[]);
        const board=await prepareStoryboard(ctx,run,outputs,batch?.full_timeline===true || args.batch_id==="final",true);
        if (!board) throw new BusinessError("该批次没有可补录的分镜表或执行单已有冻结规划");
        if (args.descriptions) {
          if (args.descriptions.length!==board.shots.length) throw new BusinessError("说明数量与镜头数不符");
          board.shots.forEach((shot,i)=>Object.assign(shot,args.descriptions![i]));
        }
        const db=ctx.db<typeof schema>();
        db.transaction(tx=>{
          const current=tx.select().from(schema.runs).where(eq(schema.runs.id,run.id)).get();
          if (!current || current.projectId!==run.projectId || current.batchesJson!==run.batchesJson || current.outputsJson!==run.outputsJson)
            throw new BusinessError("执行单已变化，请重新读取分镜");
          insertStoryboard(tx,run.projectId,board);
        });
        ctx.invalidateQueries();
        return {project_id:run.projectId,count:board.shots.length,frames:board.frames,fps:board.fps};
      },r=>({detail:"批次 "+args.batch_id+" 导入 "+r.count+" 镜，共 "+r.frames+" 帧"}));
    }
  })
};
