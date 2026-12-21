import { initialImagination } from "../../../shared/project-imagination";
import {createHash} from "node:crypto";
import {and,desc,eq} from "drizzle-orm";
import {defineAction,z,type ActionsModule,type Ctx} from "../../../runtime/actions";
import {creativePathBoardSchema,creativePathStatusSchema,creativePathOutputSchema,creativePathOutputsSchema} from "../../../shared/creative-path-brief";
import {compileCreativePathWorkOrder,creativePathWorkOrderSchema} from "../../../shared/creative-path-work-order";
import {readCreativePathAsset} from "../creative-path-assets";
import * as schema from "../schema";
import {audited,BusinessError} from "./lib/audit";

const id=z.number().int().positive();
const name=z.string().trim().min(1).max(160);
const revision=z.string().regex(/^[a-f0-9]{64}$/);
const digest=(raw:string)=>createHash("sha256").update(raw).digest("hex");
const summary=z.object({project_id:id,name,status:creativePathStatusSchema,brief_revision:revision,version_id:id});
const status=(started:boolean)=>started?"started" as const:"waiting" as const;
const order=desc(schema.projectVersions.versionNo);

const branch=z.enum(["creative","reverse","both"]);
const member=z.object({project_id:id,role:z.enum(["creative","reverse"]),name,version_id:id});
const assetKey=(ref:{id:string;mime:string;size:number})=>[ref.id,ref.mime,ref.size].join(":");
async function checkAssets(ctx:Ctx,assets:{id:string;mime:string;size:number}[]){
  const stored=new Map(await Promise.all([...new Set(assets.map(a=>a.id))].map(async id=>[id,await readCreativePathAsset(ctx.paths.data,id)] as const)));
  return new Set(assets.filter(ref=>{
    const asset=stored.get(ref.id);
    return asset?.mime===ref.mime&&asset.size===ref.size;
  }).map(assetKey));
}
function groupContext(ctx:Ctx, projectId:number){
  const db=ctx.db<typeof schema>();
  const p=db.select().from(schema.projects).where(eq(schema.projects.id,projectId)).get();
  if(!p?.creativePathGroupId)return null;
  const group=db.select().from(schema.creativePathGroups).where(eq(schema.creativePathGroups.id,p.creativePathGroupId)).get();
  if(!group)return null;
  const members=db.select({id:schema.projects.id,name:schema.projects.name,mode:schema.projects.projectMode}).from(schema.projects)
    .where(eq(schema.projects.creativePathGroupId,group.id)).all().map(row=>({
      project_id:row.id,name:row.name,role:row.mode==="reverse"?"reverse" as const:"creative" as const,
    }));
  return {p,group,members,board:creativePathBoardSchema.parse(JSON.parse(group.boardJson)),revision:digest(group.boardJson)};
}
const memberSummary=member.omit({version_id:true});
// One reader for live project context and the immutable production snapshot.
export async function readPathKickoff(ctx:Ctx,project_id:number){
  const loaded=groupContext(ctx,project_id);
  if(!loaded)return null;
  const {p,group,board,members}=loaded;
  const registered=creativePathOutputsSchema.parse(JSON.parse(group.outputsJson));
  const refs=[...board.cards.flatMap(card=>card.asset?[card.asset]:[]),...registered.map(o=>o.asset)];
  const matched=await checkAssets(ctx,refs);
  const available=new Set(refs.filter(ref=>refs.every(other=>other.id!==ref.id||matched.has(assetKey(other)))).map(ref=>ref.id));
  return {group_id:group.id,brief_revision:loaded.revision,members,
    work_order:compileCreativePathWorkOrder(board,p.projectMode==="reverse"?"reverse":"creative",registered,available)};
}

export const creativePathActions={
  createCreativePathShell:defineAction({
    description:"从一张推理板派生创作、逆向或同组两支；每个项目各有空白占位，互不合并。重复提交同一快照复用项目，不触发 AI 或制作。",
    request:z.strictObject({board:creativePathBoardSchema,branches:branch.default("creative")}),
    response:summary.extend({group_id:id,members:z.array(member)}),
    handler:(ctx,{board,branches})=>audited(ctx,{module:"project",action:"创建待启动项目",targetType:"project",targetLabel:board.name.trim()},async()=>{
      const title=name.parse(board.name);
      if(!board.cards.some(card=>card.body.trim()||card.asset))throw new BusinessError("先写一条指引或钉入一个本地素材，再保存项目。");
      const refs=board.cards.flatMap(card=>card.asset?[card.asset]:[]);
      const available=await checkAssets(ctx,refs);
      if(refs.some(ref=>!available.has(assetKey(ref))))throw new BusinessError("推理板有素材缺失，请重新钉入原件。");
      const data=JSON.stringify({...board,name:title});
      const db=ctx.db<typeof schema>();
      const outcome=db.transaction(tx=>{
        const groupTable=schema.creativePathGroups, projectTable=schema.projects;
        const candidates=tx.select().from(groupTable).where(eq(groupTable.name,title)).all();
        let group=candidates.find(item=>item.boardJson===data);
        if(!group&&candidates.length)throw new BusinessError("同名推理板已建项目，但内容不同。请为新的构思换一个名称，不会覆盖旧板。");
        if(!group)group=tx.insert(groupTable).values({name:title,boardJson:data}).returning().get();
        if(!group)throw new Error("未能保存项目组");
        const groupId=group.id;
        const roles:("creative"|"reverse")[]=branches==="both"?["creative","reverse"]:[branches];
        const members=roles.map(role=>{
          const projectMode=role==="reverse"?"reverse" as const:"production" as const;
          const projectName=role==="creative"?title:title.slice(0,155)+" · 逆向";
          let project=tx.select().from(projectTable).where(and(eq(projectTable.creativePathGroupId,groupId),eq(projectTable.projectMode,projectMode))).get();
          if(!project){
            if(tx.select({id:projectTable.id}).from(projectTable).where(eq(projectTable.name,projectName)).limit(1).get())
              throw new BusinessError("已有同名项目「"+projectName+"」，请换一个推理板名称，不会收编或覆盖旧项目。");
            project=tx.insert(projectTable).values({
              name:projectName,projectMode,creativePathGroupId:groupId,
              ...(role==="creative"&&{creativePathJson:data}),
            }).returning().get();
          }
          if(!project)throw new Error("未能创建子项目");
          let version=tx.select({id:schema.projectVersions.id}).from(schema.projectVersions)
            .where(eq(schema.projectVersions.projectId,project.id)).orderBy(order).get();
          if(!version)version=tx.insert(schema.projectVersions).values({projectId:project.id,versionNo:1,script:"",
            changeReason:role==="creative"?"待启动空壳":"推理板派生逆向工程"}).returning({id:schema.projectVersions.id}).get();
          if(!version)throw new Error("未能保存空白版本");
          return {project_id:project.id,role,name:project.name,version_id:version.id,started:project.creativePathStarted};
        });
        const first=members[0]!;
        return {project_id:first.project_id,name:first.name,status:status(first.started),brief_revision:digest(data),
          version_id:first.version_id,group_id:groupId,members:members.map(({started,...item})=>item)};
      });
      ctx.invalidateQueries();return outcome;
    }),
  }),
  getCreativePathBrief:defineAction({
    description:"读取项目绑定的创作指引快照和启动状态。给 project_id 或完整项目名；同名时必须改用 ID。只读，不触发创作。普通项目返回 null。",
    request:z.union([z.strictObject({project_id:id}),z.strictObject({name})]),
    response:summary.extend({board:creativePathBoardSchema}).nullable(),
    async handler(ctx,args){
      const db=ctx.db<typeof schema>();
      const rows=db.select().from(schema.projects).where("project_id" in args?
        eq(schema.projects.id,args.project_id):eq(schema.projects.name,args.name)).limit(2).all();
      if(rows.length>1)throw new BusinessError("找到多个同名项目，请用项目编号。");
      const p=rows[0];
      if(!p?.creativePathJson)return null;
      const latest=db.select({id:schema.projectVersions.id}).from(schema.projectVersions).where(eq(schema.projectVersions.projectId,p.id)).orderBy(order).get();
      if(!latest)throw new BusinessError("项目缺少文稿版本，无法交接。");
      return {project_id:p.id,name:p.name,status:status(p.creativePathStarted),
        brief_revision:digest(p.creativePathJson),version_id:latest.id,board:creativePathBoardSchema.parse(JSON.parse(p.creativePathJson))};
    },
  }),
  startCreativePathProject:defineAction({
    description:"只有用户明确要求完成或启动指定待启动项目时才调用。先读取 getCreativePathBrief，再提交用户目标，默认传空文稿进入想象池，有明确原稿时可一并提交；原空壳编号不变，只增加一个文稿版本。已启动重试不重写；若人工已经编辑文稿、目标、分镜或执行单，拒绝覆盖。之后由现有创作动作继续排分镜，不自动制作或出片。",
    request:z.strictObject({project_id:id,brief_revision:revision,expected_version_id:id,goal:z.string().trim().min(1).max(8000),
      script:z.string().trim().max(30_000)}),
    response:summary.extend({applied:z.boolean()}),
    handler:(ctx,args)=>audited(ctx,{module:"project",action:"按创作指引启动项目",targetType:"project",targetId:args.project_id},async()=>{
      const db=ctx.db<typeof schema>();
      const outcome=db.transaction(tx=>{
        const p=tx.select().from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
        if(!p?.creativePathJson)throw new BusinessError("该项目没有绑定创作指引。");
        const hash=digest(p.creativePathJson);
        if(hash!==args.brief_revision)throw new BusinessError("创作指引版本不一致，请重新读取。");
        const current=tx.select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId,p.id)).orderBy(order).get();
        if(!current)throw new BusinessError("项目缺少文稿版本，未启动。");
        const receipt={project_id:p.id,name:p.name,status:status(true),brief_revision:hash};
        if(p.creativePathStarted)return {...receipt,version_id:current.id,applied:false};
        if(current.id!==args.expected_version_id||current.versionNo!==1||current.script.trim()||p.goal.trim()||
          tx.select({id:schema.scenes.id}).from(schema.scenes).where(eq(schema.scenes.projectId,p.id)).limit(1).get()||
          tx.select({id:schema.runs.id}).from(schema.runs).where(eq(schema.runs.projectId,p.id)).limit(1).get())
          throw new BusinessError("这个项目已有修改。请先核对人工内容，不会覆盖。");
        tx.update(schema.projects).set({goal:args.goal,imaginationJson:JSON.stringify(initialImagination()),creativePathStarted:true,updatedAt:new Date()}).where(eq(schema.projects.id,p.id)).run();
        const added=tx.insert(schema.projectVersions).values({projectId:p.id,versionNo:2,script:args.script,
          sourceVersionNo:1,changeReason:"按已保存的创作指引启动"}).returning({id:schema.projectVersions.id}).get();
        if(!added)throw new Error("无法保存启动文稿");
        return {...receipt,version_id:added.id,applied:true};
      });
      if(outcome.applied)ctx.invalidateQueries();
      return outcome;
    }),
  }),
  getCreativePathWorkOrder:defineAction({
    description:"读取推理板派生项目的 AI 开工单（创作或逆向均可），包含同组项目编号、素材原件地址、用途、关系与实际等待的产物。notes 含未盖章的正文，整叠盖章按用途分流。只读；不启动项目。普通项目返回 null。",
    request:z.strictObject({project_id:id}),
    response:z.object({group_id:id,brief_revision:revision,members:z.array(memberSummary),work_order:creativePathWorkOrderSchema}).nullable(),
    async handler(ctx,{project_id}){
      return readPathKickoff(ctx,project_id);
    },
  }),
  recordCreativePathOutput:defineAction({
    description:"只在用户已明确启动此项工作、且实际产物已上传本地时，登记同组先做线所需的指定产物。只能由来源用途所属项目登记，不自动派发或制作；重复同一原件幂等，不替换已登记版本。",
    request:z.strictObject({project_id:id,brief_revision:revision,receipt:creativePathOutputSchema}),
    response:z.strictObject({group_id:id,recorded:z.boolean(),receipt:creativePathOutputSchema}),
    handler:(ctx,args)=>audited(ctx,{module:"project",action:"登记推理板产物",targetType:"project",targetId:args.project_id},async()=>{
      const loaded=groupContext(ctx,args.project_id);
      if(!loaded||loaded.revision!==args.brief_revision)throw new BusinessError("推理板版本不一致，请重新读取开工单。");
      const {board,p,group}=loaded,{receipt}=args;
      const source=[...board.cards,...board.bundles??[]].find(n=>n.id===receipt.source);
      const producer=p.projectMode==="reverse"?"reverse":"creative";
      const roles=source?.stamps?.map(s=>s.kind==="reverse"?"reverse":"creative")??[];
      if(!(roles.length?roles.includes(producer):producer==="creative")||!board.links.some(edge=>edge.kind==="requires"&&edge.a===receipt.source&&edge.note?.trim()===receipt.output))
        throw new BusinessError("此项目不是这条先做线指定产物的来源。");
      if(producer==="creative"&&!p.creativePathStarted)throw new BusinessError("项目还未明确启动。");
      if(!(await checkAssets(ctx,[receipt.asset])).has(assetKey(receipt.asset)))throw new BusinessError("未找到实际产物原件，请先上传。");
      const kickoff=await readPathKickoff(ctx,args.project_id);
      const task=kickoff?.work_order.tasks.find(t=>t.id===receipt.source);
      if(task?.state==="waiting"&&!JSON.parse(group.outputsJson).some((o:{source:string;output:string})=>
        o.source===receipt.source&&o.output===receipt.output))
        throw new BusinessError("来源任务仍缺少输入或上游产物，不能登记下游依赖。");
      // Prevent releasing a dependency using the inputs the board already references.
      if(board.cards.some(card=>card.asset?.id===receipt.asset.id))throw new BusinessError("不能把板上原素材登记为新产物。");
      const fresh=ctx.db<typeof schema>().transaction(tx=>{
        const current=tx.select().from(schema.creativePathGroups).where(eq(schema.creativePathGroups.id,group.id)).get();
        if(!current||digest(current.boardJson)!==args.brief_revision)throw new BusinessError("推理板版本不一致。");
        const outputs=creativePathOutputsSchema.parse(JSON.parse(current.outputsJson));
        const previous=outputs.find(o=>o.source===receipt.source&&o.output===receipt.output);
        if(previous){
          if(previous.asset.id!==receipt.asset.id)throw new BusinessError("这条先做线已有登记产物，不会覆盖。");
          return {group_id:group.id,recorded:false,receipt:previous};
        }
        tx.update(schema.creativePathGroups).set({outputsJson:JSON.stringify(creativePathOutputsSchema.parse([...outputs,receipt]))})
          .where(eq(schema.creativePathGroups.id,group.id)).run();
        return {group_id:group.id,recorded:true,receipt};
      });
      if(fresh.recorded)ctx.invalidateQueries();
      return fresh;
    }),
  }),
  getCreativePathGroup:defineAction({
    description:"只读查看项目列表中的推理板原始快照；不会写项目、展开逆向分析或启动 AI。",
    request:z.strictObject({group_id:id}),
    response:z.object({group_id:id,name,board:creativePathBoardSchema}),
    async handler(ctx,{group_id}){
      const table=schema.creativePathGroups;
      const row=ctx.db<typeof schema>().select().from(table).where(eq(table.id,group_id)).get();
      if(!row)throw new BusinessError("找不到这张推理板。");
      return {group_id,name:row.name,board:creativePathBoardSchema.parse(JSON.parse(row.boardJson))};
    },
  }),
} satisfies ActionsModule;
