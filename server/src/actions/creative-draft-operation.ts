import { createHash } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { defineAction, type ActionsModule } from "../../../runtime/actions";
import { creativeDraftRequestSchema, creativeDraftResultSchema, type CreativeDraftResult } from "../../../shared/creative-draft-operation";
import { applyDesignSpaceEdit, readDesignLatest } from "../design-space";
import * as schema from "../schema";
import { BusinessError } from "./lib/audit";
import { parseFormats, sceneDraftRevision, sceneOut } from "./lib/scene";
import { projectActions } from "./projects";
import { sceneActions } from "./scenes";
import { storyboardActions } from "./storyboard";
import { readStoryStage, storyStageActions } from "./story-stage";

export const creativeDraftActions={
 operateCreativeDraft:defineAction({
  description:"AI 脚本直接读取或编辑 Forma 现有稿件、分镜、设计画布和剧情影棚。单次只读或修改一个目标，必须指定已存在的项目与精确的当前版本。不允许新建/删除项目、执行 shell、发布、出片或外部访问。",
  request:creativeDraftRequestSchema,response:creativeDraftResultSchema,
  async handler(ctx,args):Promise<CreativeDraftResult>{
   const db=ctx.db<typeof schema>(), p=schema.projects, v=schema.projectVersions, s=schema.scenes;
   const project=db.select({id:p.id,fps:p.fps,formats:p.formatsJson,brief:p.creativePathJson,started:p.creativePathStarted}).from(p).where(eq(p.id,args.project_id)).get();
   if(!project)throw new BusinessError("项目不存在");
   const at={project_id:project.id};
   const manuscriptVersion=(versionNo?:number)=>db.select({id:v.id,version_no:v.versionNo,script:v.script,change_reason:v.changeReason})
    .from(v).where(and(eq(v.projectId,project.id),versionNo!==undefined?eq(v.versionNo,versionNo):undefined)).orderBy(desc(v.versionNo)).limit(1).get();
   const currentManuscript=()=>manuscriptVersion();
   const sceneById=(id:number)=>db.select().from(s).where(and(eq(s.projectId,project.id),eq(s.id,id))).get();
   const sceneRows=(sceneId?:number)=>db.select().from(s).where(and(eq(s.projectId,project.id),sceneId?eq(s.id,sceneId):undefined))
    .orderBy(asc(s.sortOrder),asc(s.id)).all();
   const hashBoard=(rows:ReturnType<typeof sceneRows>)=>createHash("sha256")
    .update(JSON.stringify([project.fps,project.formats,rows.map(sceneDraftRevision)])).digest("hex");
   const result:CreativeDraftResult={...at,target:args.target,revision:0,locator:{fps:project.fps},applied:false};
   const resultOfVersion=(version:ReturnType<typeof currentManuscript>)=>{
    result.revision=version?.version_no??0;
    result.locator.version_id=version?.id??null;
    result.locator.version_no=result.revision;
    return result;
   };
   if(args.intent==="read"){
    switch(args.target){
     case "manuscript": {
      const version=currentManuscript();
      result.state=version??{id:null,version_no:0,script:"",change_reason:""};
      return resultOfVersion(version);
     }
     case "storyboard": {
      const rows=sceneRows(args.scene_id);
      if(!args.scene_id)result.locator.storyboard_hash=hashBoard(rows);
      if(args.scene_id&&!rows.length)throw new BusinessError("指定分镜不属于当前项目或不存在");
      if(rows.length===1){
       result.locator.scene_id=rows[0]!.id;
       result.locator.scene_revision=sceneDraftRevision(rows[0]!);
      }
      result.state={scenes:rows.map(row=>({...sceneOut(row,project.fps,parseFormats(project.formats)),scene_revision:sceneDraftRevision(row)}))};
      return resultOfVersion(currentManuscript());
     }
     case "canvas": {
      const {revision,state}=await readDesignLatest(ctx,project.id);
      const sketches=(state.sketches??[]).filter(item=>!args.sketch_id||item.id===args.sketch_id);
      if(args.sketch_id&&!sketches.length)throw new BusinessError("指定画布不属于当前项目或不存在");
      if(sketches.length===1){
       result.locator.sketch_id=sketches[0]!.id;
       result.locator.sketch_revision=sketches[0]!.revision;
      }
      result.revision=revision;
      result.state={sketches};
      return result;
     }
     case "studio": {
      const {revision,stage}=await readStoryStage(ctx,project.id);
      result.revision=revision;
      result.locator.stage_revision=revision;
      result.state={stage};
      return result;
     }
    }
   }
   if(project.brief&&!project.started)throw new BusinessError("这是待启动项目。先读取创作指引，并在用户明确要求后启动。");
   if(!args.edit)throw new BusinessError("缺少创作修改");
   const {edit}=args;
   result.applied=true;
   switch(edit.kind){
    case "save_version": {
     const saved=await projectActions.saveVersion.handler(ctx,{...at,expected_version_id:edit.expected_version_id,script:edit.script,change_reason:edit.change_reason});
     const version=manuscriptVersion(saved.version_no);
     if(!version)throw new BusinessError("无法读取保存的文稿版本");
     return resultOfVersion(version);
    }
    case "sync_storyboard": {
     const saved=await storyboardActions.syncProjectStoryboard.handler(ctx,{...at,fps:project.fps,version_no:edit.expected_version_no,markdown:edit.markdown});
     result.applied=saved.created;
     result.locator.storyboard_hash=hashBoard(sceneRows());
     return resultOfVersion(edit.expected_version_no===null?undefined:manuscriptVersion(edit.expected_version_no));
    }
    case "update_scene": {
     const saved=await sceneActions.upsertScene.handler(ctx,{...at,id:edit.scene_id,expected_scene_revision:edit.expected_scene_revision,...edit.changes});
     const row=sceneById(saved.id);
     if(!row)throw new BusinessError("无法读取保存后的分镜");
     result.locator.scene_id=row.id;
     result.locator.scene_revision=sceneDraftRevision(row);
     return resultOfVersion(currentManuscript());
    }
    case "put_sketch": {
     const saved=await applyDesignSpaceEdit(ctx,{...at,actor:"ai",expected_revision:edit.expected_revision,
      operation:{kind:"sketch",sketch_id:edit.sketch_id,sketch:edit.sketch}},edit.expected_sketch_revision);
     result.revision=saved.revision;
     result.locator.sketch_id=edit.sketch_id;
     result.locator.sketch_revision=saved.revision;
     return result;
    }
    case "build_environment": {
     const saved=await storyStageActions.buildStoryStageEnvironment.handler(ctx,{...at,apply:true,expected_revision:edit.expected_revision,
      preset:edit.preset,title:edit.title,lighting:edit.lighting,props:edit.props});
     result.applied=saved.applied;
     result.revision=result.locator.stage_revision=saved.revision;
     return result;
    }
    case "patch_stage": {
     const saved=await storyStageActions.patchStoryStage.handler(ctx,{...at,expected_revision:edit.expected_revision,operations:edit.operations});
     result.revision=result.locator.stage_revision=saved.revision;
     result.applied=saved.revision!==edit.expected_revision;
     return result;
    }
   }
  },
 }),
} satisfies ActionsModule;
