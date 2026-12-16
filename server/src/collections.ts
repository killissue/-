import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { lstat, mkdir, realpath, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { desc, eq } from "drizzle-orm";
import { defineAction, z, type Ctx } from "../../runtime/actions";
import { collectedShapes, collectionEntry, collectionEntryView, collectionFields, collectionId, collectionKind,
  mediaCollectionFormat, type CollectionEntry } from "../../shared/collection";
import * as schema from "./schema";
import { analyzeMotionVideo, probeMotionVideo } from "./motion-analysis";
import { motionAnalysisSchema, motionRange } from "../../shared/motion-reference";

const table=schema.collectionEntries;
const rowFor=(record:CollectionEntry)=>({id:record.id,createdAt:record.created_at,recordJson:JSON.stringify(record)});
const parseRecord=(row:typeof table.$inferSelect)=>collectionEntry.parse(JSON.parse(row.recordJson));
const dbFor=(ctx:Ctx)=>ctx.db<typeof schema>();
const storage=(ctx:Ctx)=>resolve(ctx.paths.data,"collection-media");
const fold=(value:string)=>value.normalize("NFKC").toLocaleLowerCase();
const keys=["collections","logs"];
const readAll=(ctx:Ctx)=>dbFor(ctx).select().from(table).orderBy(desc(table.createdAt),desc(table.id)).all().map(parseRecord);
const looksInside=(base:string,target:string)=>{
  const diff=relative(base,target);
  return diff!=="" && !isAbsolute(diff) && diff!==".." && !/^\.\.[\\/]/.test(diff);
};
const available=(ctx:Ctx,entry:CollectionEntry)=>entry.kind==="shapes"||existsSync(resolve(storage(ctx),entry.media.file));

export async function readCollectionEntry(ctx:Ctx,id:string) {
  const row=dbFor(ctx).select().from(table).where(eq(table.id,id)).get();
  if(!row) throw new Error("找不到这项收藏");
  return parseRecord(row);
}

async function readMotionSource(ctx:Ctx,id:string) {
  const record=await readCollectionEntry(ctx,id);
  if(record.kind!=="video") throw new Error("只有视频收藏可以拆解动作");
  const directory=await realpath(storage(ctx)).catch(()=>null);
  const file=directory && await realpath(resolve(directory,record.media.file)).catch(()=>null);
  if(!file||!directory||!looksInside(directory,file)||!(await stat(file)).isFile()) {
    throw new Error("本机收藏视频已移走");
  }
  return {record,file};
}

function entryView(ctx:Ctx,item:CollectionEntry) {
  const isAvailable=available(ctx,item);
  if(item.kind!=="video") return {...item,available:isAvailable};
  const {motion,...media}=item;
  return {...media,available:isAvailable,motion_ready:!!motion};
}

async function copyMedia(ctx:Ctx,reference:string,extension:string) {
  const mapped=reference.replace(/^(?:~|\/home\/hatch)?\/workspace\/creative-harness\//, "").replace(/^\.?\//, "");
  const prefix=mapped.startsWith("deliverables/") ? "deliverables/" : mapped.startsWith("viz3d-run/") ? "viz3d-run/" : "";
  if(!prefix) throw new Error("收藏需要 Forma 内可读取的本地交付文件");
  const base=await realpath(prefix==="deliverables/" ? ctx.paths.deliverables : resolve(ctx.paths.root,"library/试跑证据")).catch(()=>null);
  const original=base && await realpath(resolve(base,mapped.slice(prefix.length))).catch(()=>null);
  if(!base||!original||!looksInside(base,original)) throw new Error("交付文件已移走或无法读取");
  const before=await stat(original);
  if(!before.isFile()||!before.size) throw new Error("交付文件为空或格式无效");
  const directory=storage(ctx);
  await mkdir(directory,{recursive:true});
  const temporary=resolve(directory,`.partial-${randomUUID()}`);
  const hash=createHash("sha256");
  const meter=new Transform({transform(chunk,_encoding,finish){hash.update(chunk);finish(null,chunk);}});
  try {
    await pipeline(createReadStream(original),meter,createWriteStream(temporary,{flags:"wx"}));
    const after=await stat(original);
    if(before.size!==after.size||before.mtimeMs!==after.mtimeMs) throw new Error("交付文件正在变更，请等导出完成后再收录");
    const digest=hash.digest("hex");
    const existing=readAll(ctx).find(item=>item.kind!=="shapes"&&item.media.file.startsWith(`${digest}.`));
    const file=existing && existing.kind!=="shapes" ? existing.media.file : `${digest}.${extension}`;
    const destination=resolve(directory,file);
    if(!existsSync(destination)) await rename(temporary,destination);
    else if(!(await lstat(destination)).isFile()) throw new Error("收藏存储路径异常");
    return {file,bytes:before.size};
  } finally { await rm(temporary,{force:true}).catch(()=>undefined); }
}

type Output={label:string;ref:string};
type Batch={id:string;outputs:Output[]};
type Audit=<T>(ctx:Ctx,meta:{module:string;action:string;targetType:string;targetLabel?:string},fn:()=>Promise<T>)=>Promise<T>;
const projectId=z.number().int().positive();
const done=z.object({id:collectionId});

export function makeCollectionActions(parseBatches:(s:string)=>Batch[],parseOutputs:(s:string)=>Output[],audit:Audit) {
  async function add(ctx:Ctx,record:CollectionEntry) {
    await dbFor(ctx).insert(table).values(rowFor(record));
    ctx.invalidateQueries(keys);
    return {id:record.id};
  }
  return {
    listCollections:defineAction({
      description:"检索用户收藏的成片、图片和可复用的画布元素组，按名称、标签、笔记、来源及元素名称过滤。",
      request:z.object({query:z.string().max(200).default(""),kind:collectionKind.optional(),
        offset:z.number().int().nonnegative().default(0),limit:z.number().int().min(1).max(50).default(12)}),
      response:z.object({items:z.array(collectionEntryView),total:z.number()}),
      async handler(ctx,args){
        const terms=fold(args.query).trim().split(/[\s,，、]+/u).filter(Boolean);
        const eligible=readAll(ctx).filter(item=>{
          if(args.kind&&args.kind!==item.kind) return false;
          const content=fold([item.title,item.note,...item.tags,item.source.project_name,
            ...(item.kind==="shapes" ? item.design.shapes.flatMap(shape=>[shape.name,shape.text,shape.note]) : [item.media.label])].join(" "));
          return terms.every(term=>content.includes(term));
        });
        return {total:eligible.length,items:eligible.slice(args.offset,args.offset+args.limit).map(item=>entryView(ctx,item))};
      },
    }),
    getCollection:defineAction({
      description:"读取一个收藏的媒体或可插入草图的完整元素参数。",
      request:done,response:collectionEntryView,
      async handler(ctx,args){return entryView(ctx,await readCollectionEntry(ctx,args.id));},
    }),
    getCollectionMotion:defineAction({
      description:"读取收藏视频的最近一次动作拆解及关键帧。固定每秒取样 24 次。",
      request:done,response:z.object({analysis:motionAnalysisSchema.nullable()}),
      async handler(ctx,args){
        const item=await readCollectionEntry(ctx,args.id);
        if(item.kind!=="video") throw new Error("此收藏没有视频");
        return {analysis:item.motion??null};
      },
    }),
    probeCollectionMotion:defineAction({
      description:"用本机 FFprobe 读取收藏视频的长度、画幅，供选取动作区间使用。",
      request:done,response:z.object({duration:z.number().positive(),aspect:z.number().positive()}),
      async handler(ctx,args){
        const {file}=await readMotionSource(ctx,args.id);
        return probeMotionVideo(ctx.paths.root,file);
      },
    }),
    analyzeCollectionMotion:defineAction({
      description:"在指定视频区间及画面百分比观察框内，用 FFmpeg 取样并计算起势、动作峰值、可能的回弹与趋稳。输出关键帧与可追溯版本；不含分析依据的标记留空。",
      request:done.extend({range:motionRange}),response:motionAnalysisSchema,
      async handler(ctx,args){
        return audit(ctx,{module:"collection",action:"拆解收藏动作",targetType:"collection",targetLabel:args.id},async()=>{
          const {record,file}=await readMotionSource(ctx,args.id);
          const motion=await analyzeMotionVideo(ctx.paths.root,file,args.range);
          dbFor(ctx).update(table).set({recordJson:JSON.stringify({...record,motion})}).where(eq(table.id,args.id)).run();
          ctx.invalidateQueries(["collections","collection-motion","logs"]);
          return motion;
        });
      },
    }),
    collectReviewMedia:defineAction({
      description:"从执行单已交付的本地视频或静帧收录一项收藏。按文件内容去重，原项目删除后仍可打开。offset 为视频参考秒数。",
      request:collectionFields.extend({run_id:projectId,batch_id:z.string().min(1).max(160),ref:z.string().min(1).max(2000),offset:z.number().nonnegative().default(0)}),
      response:done,
      async handler(ctx,args){
        return audit(ctx,{module:"collection",action:"收录审片媒体",targetType:"collection",targetLabel:args.title},async()=>{
          const db=dbFor(ctx);
          const run=db.select().from(schema.runs).where(eq(schema.runs.id,args.run_id)).get();
          if(!run) throw new Error("找不到执行单");
          const source=args.batch_id==="final" ? parseOutputs(run.outputsJson) : parseBatches(run.batchesJson).find(batch=>batch.id===args.batch_id)?.outputs;
          const output=source?.find(item=>item.ref===args.ref);
          const format=output&&mediaCollectionFormat(output.ref);
          if(!output||!format) throw new Error("选择此批次中的本地视频或图片");
          const project=db.select({name:schema.projects.name}).from(schema.projects).where(eq(schema.projects.id,run.projectId)).get();
          const fields=collectionFields.parse(args);
          const media={...await copyMedia(ctx,output.ref,format.extension),run_id:run.id,batch_id:args.batch_id,label:output.label.slice(0,300),offset:args.offset};
          const record=collectionEntry.parse({...fields,id:randomUUID(),kind:format.kind,media,
            source:{project_id:run.projectId,project_name:project?.name.slice(0,200)??""},created_at:new Date().toISOString()});
          return add(ctx,record);
        });
      },
    }),
    collectSketchShapes:defineAction({
      description:"把当前草图帧选中的元素及其叠放顺序另存为独立收藏，草图可以尚未保存。",
      request:collectionFields.extend({project_id:projectId,design:collectedShapes}),response:done,
      async handler(ctx,args){
        return audit(ctx,{module:"collection",action:"收录草图元素",targetType:"collection",targetLabel:args.title},async()=>{
          const project=dbFor(ctx).select({name:schema.projects.name}).from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
          if(!project) throw new Error("找不到来源项目");
          return add(ctx,{...collectionFields.parse(args),id:randomUUID(),created_at:new Date().toISOString(),kind:"shapes",
            source:{project_id:args.project_id,project_name:project.name.slice(0,200)},design:args.design});
        });
      },
    }),
    updateCollection:defineAction({
      description:"修改收藏的名称、标签和用途说明。来源及已收录的内容保留。",
      request:collectionFields.extend({id:collectionId}),response:done,
      async handler(ctx,args){
        return audit(ctx,{module:"collection",action:"编辑收藏",targetType:"collection",targetLabel:args.title},async()=>{
          const record={...await readCollectionEntry(ctx,args.id),...collectionFields.parse(args)};
          await dbFor(ctx).update(table).set({recordJson:JSON.stringify(record)}).where(eq(table.id,args.id));
          ctx.invalidateQueries(keys);
          return {id:args.id};
        });
      },
    }),
    removeCollection:defineAction({
      description:"移除一项收藏。媒体文件在最后一条对应收藏移除时清理。",
      request:done,response:z.object({removed:z.boolean(),file_retained:z.boolean()}),
      async handler(ctx,args){
        return audit(ctx,{module:"collection",action:"移除收藏",targetType:"collection"},async()=>{
          const record=await readCollectionEntry(ctx,args.id);
          const db=dbFor(ctx);
          const shared=record.kind!=="shapes" && readAll(ctx).some(item=>item.id!==record.id&&item.kind!=="shapes"&&item.media.file===record.media.file);
          await db.delete(table).where(eq(table.id,args.id));
          let file_retained=shared;
          if(record.kind!=="shapes"&&!shared) {
            file_retained=await rm(resolve(storage(ctx),record.media.file),{force:true}).then(()=>false,()=>true);
          }
          ctx.invalidateQueries([...keys,"collection-motion"]);
          return {removed:true,file_retained};
        });
      },
    }),
  };
}
