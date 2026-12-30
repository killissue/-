import {backupRevision,checkJournal} from "./shot-journal";
import {contextConfig} from "../../../../runtime/context-hub";
import {rulesSchema} from "../../../../shared/consistency";
import {sketchDocumentSchema} from "../../../../shared/design-sketch";
import {sha256Hex} from "./hash";
import { trialRow,type TrialRow } from "../../../../shared/creative-trial";
import { trainingRow, type Sample } from "../../../../shared/review-learning";
import { shotJudgmentReview } from "../../../../shared/shot-judgment";
// 全量备份的「按表登记」：以记录 JSON 存放的表在这里登记一次，导出、导入、备份格式校验都从这份清单生成。
// 新增这类表时只需在 BACKUP_RECORD_TABLES 里加一项；tests/backup-tables.test.ts 会检查数据库里的每张表
// 都已登记在这里，或列在 LEGACY_BACKUP_TABLES（由 data.ts 逐表手写导入导出的老表）。
import { asc, getTableName } from "drizzle-orm";
import { type BatchItem } from "drizzle-orm/batch";
import { type LocalDatabase, z } from "../../../../runtime/actions";
import { annotationTagBackupSchema } from "../../../../shared/annotation-tags";
import { capabilityProposalSchema } from "../../../../shared/capability-proposal";
import { collectionEntry } from "../../../../shared/collection";
import { designStackRecordSchema } from "../../../../shared/design-stack";
import { changeRecordSchema, intentRecordSchema } from "../../../../shared/intent";
import { reviewCaseRecordSchema } from "../../../../shared/review-case";
import { runModeRecordSchema } from "../../../../shared/run-mode";
import { projectResourceWorkflow, sceneResourcePlan } from "../../../../shared/scene-resources";
import { storyStageRecordSchema } from "../../../../shared/story-stage";
import { productSpecRecordSchema } from "../../../../shared/product-spec/record.ts";
import * as schema from "../../schema";

type Db = LocalDatabase<typeof schema>;
type Data = Record<string, unknown>;
type Statement = BatchItem<"sqlite">;

export interface BackupTable {
  // 备份 JSON 里的键名
  key: string;
  // 数据库表名
  table: string;
  exportRows(db: Db): Promise<unknown[]>;
  // 备份里没有这个键时返回空数组（不动现有数据）；有就先清空再按块写入
  importStatements(db: Db, data: Data): Statement[];
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) out.push(items.slice(offset, offset + size));
  return out;
}

// 备份里某张老表的 id 集合：外键随删除级联的表，只恢复仍存在的父记录对应的行
export function backupIds(data: Data, key: string): Set<number> {
  const rows = Array.isArray(data[key]) ? (data[key] as unknown[]) : [];
  return new Set(rows.flatMap(row => {
    const id = row && typeof row === "object" ? (row as Record<string, unknown>)["id"] : undefined;
    return typeof id === "number" ? [id] : [];
  }));
}

function recordTable<T, Row>(def: {
  key: string;
  table: Parameters<typeof getTableName>[0];
  schema: z.ZodType<T>;
  chunk?: number;
  select(db: Db): Promise<Row[]>;
  fromRow(row: Row): unknown;
  remove(db: Db): Statement;
  insert(db: Db, records: T[]): Statement;
  keep?(record: T, data: Data): boolean;
  validate?(records:T[],data:Data):void;
}): BackupTable {
  return {
    key: def.key,
    table: getTableName(def.table),
    async exportRows(db) { return (await def.select(db)).map(def.fromRow); },
    importStatements(db, data) {
      if (!Object.hasOwn(data, def.key)) return [];
      const records = z.array(def.schema).parse(data[def.key]).filter(record => def.keep?.(record, data) ?? true);
      def.validate?.(records,data);
      return [def.remove(db), ...chunks(records, def.chunk ?? 50).map(part => def.insert(db, part))];
    },
  };
}

const parseJson = (raw: string): unknown => JSON.parse(raw);

export function sampleValues(r:Sample) {
  return {projectId:r.project,nodeId:r.node,detector:r.detector,model:r.model,pending:Number(r.outcome==="pending"),topic:r.topic,sampleJson:JSON.stringify(r)};
}

export function trialValues(r:TrialRow){
  return {id:r.id,projectId:r.project,profile:JSON.stringify([r.model,r.topic,r.role]),recordJson:JSON.stringify(r)};
}
const positive=z.number().int().positive();
const scoped=z.object({projectId:positive,scope:z.number().int().nonnegative()});
const restoreContext=scoped.extend({revision:positive,config:z.string()}).refine(r=>{
  try{return contextConfig.safeParse(JSON.parse(r.config)).success;}catch{return false;}
},"创作上下文格式不正确");
const restoreSnapshot=scoped.extend({id:positive,saved:z.iso.datetime(),digest:z.string(),payload:z.string()}).refine(r=>{
  try{
    const brief=JSON.parse(r.payload);
    return brief.project===r.projectId&&(brief.run??0)===r.scope&&sha256Hex(r.payload)===r.digest;
  }catch{return false;}
},"上下文快照内容与项目、范围或摘要不一致");
const baselineDoc=z.object({version:positive,revision:positive,rules:rulesSchema,doc:sketchDocumentSchema});
const restoreBaseline=z.object({projectId:positive,sketchId:z.string().min(1),version:positive,baseline:z.string()}).refine(r=>{
  try{return baselineDoc.parse(JSON.parse(r.baseline)).version===r.version;}catch{return false;}
},"草图基准版本或内容不正确");
const keepProject=(r:{projectId:number},data:Data)=>backupIds(data,"projects").has(r.projectId);
export const BACKUP_RECORD_TABLES: BackupTable[] = [
  recordTable({
    key:"shotRevisions",table:schema.shotRevisions,schema:backupRevision,chunk:4,
    select:async db=>await db.select().from(schema.shotRevisions)
      .orderBy(schema.shotRevisions.runId,schema.shotRevisions.sceneId,schema.shotRevisions.sequence),
    fromRow:row=>backupRevision.parse(row),
    remove:db=>db.delete(schema.shotRevisions),
    insert:(db,rows)=>db.insert(schema.shotRevisions).values(rows),
    validate:checkJournal,
  }),
  recordTable({
    key:"formaContext",table:schema.formaContext,schema:restoreContext,
    select:async db=>await db.select().from(schema.formaContext).orderBy(schema.formaContext.projectId,schema.formaContext.scope),
    fromRow:r=>r,keep:(row,data)=>keepProject(row,data),remove:db=>db.delete(schema.formaContext),
    insert:(db,rows)=>db.insert(schema.formaContext).values(rows),
  }),
  recordTable({
    key:"formaSnapshots",table:schema.formaSnapshots,schema:restoreSnapshot,
    select:async db=>await db.select().from(schema.formaSnapshots).orderBy(schema.formaSnapshots.id),
    fromRow:r=>r,keep:(row,data)=>keepProject(row,data),remove:db=>db.delete(schema.formaSnapshots),
    insert:(db,rows)=>db.insert(schema.formaSnapshots).values(rows),
  }),
  recordTable({
    key:"sketchBaselines",table:schema.sketchBaselines,schema:restoreBaseline,
    select:async db=>await db.select().from(schema.sketchBaselines).orderBy(schema.sketchBaselines.projectId,schema.sketchBaselines.sketchId),
    fromRow:r=>r,keep:(row,data)=>keepProject(row,data),remove:db=>db.delete(schema.sketchBaselines),
    insert:(db,rows)=>db.insert(schema.sketchBaselines).values(rows),
  }),
  recordTable({
    key:"creativeTrials",table:schema.creativeTrials,schema:trialRow,
    select:async db=>await db.select().from(schema.creativeTrials).orderBy(asc(schema.creativeTrials.id)),
    fromRow:r=>trialRow.parse(parseJson(r.recordJson)),
    remove:db=>db.delete(schema.creativeTrials),
    insert:(db,records)=>db.insert(schema.creativeTrials).values(records.map(trialValues)),
    keep:(r,data)=>backupIds(data,"projects").has(r.project),
  }),
  recordTable({
    key:"reviewLearning",table:schema.reviewLearning,schema:trainingRow,
    select:async db=>await db.select().from(schema.reviewLearning).orderBy(
      asc(schema.reviewLearning.projectId),asc(schema.reviewLearning.nodeId),asc(schema.reviewLearning.detector),asc(schema.reviewLearning.model),asc(schema.reviewLearning.pending)),
    fromRow:row=>trainingRow.parse(parseJson(row.sampleJson)),
    remove:db=>db.delete(schema.reviewLearning),
    insert:(db,records)=>db.insert(schema.reviewLearning).values(records.map(sampleValues)),
    keep:(record,data)=>backupIds(data,"projects").has(record.project),
  }),
  recordTable({
    key: "shotJudgmentReviews",table:schema.shotJudgmentReviews,schema:shotJudgmentReview,
    select:async db=>await db.select().from(schema.shotJudgmentReviews)
      .orderBy(asc(schema.shotJudgmentReviews.runId),asc(schema.shotJudgmentReviews.sceneId)),
    fromRow:row=>shotJudgmentReview.parse(parseJson(row.reviewJson)),
    remove:db=>db.delete(schema.shotJudgmentReviews),
    insert:(db,records)=>db.insert(schema.shotJudgmentReviews).values(records.map(row=>({
      runId:row.run_id,sceneId:row.scene_id,reviewJson:JSON.stringify(row),
    }))),
    keep:(record,data)=>backupIds(data,"runs").has(record.run_id),
  }),
  recordTable({
    key:"projectProductSpecs", table:schema.projectProductSpecs, schema:productSpecRecordSchema,
    select:async db=>await db.select().from(schema.projectProductSpecs).orderBy(asc(schema.projectProductSpecs.projectId)),
    fromRow:row=>productSpecRecordSchema.parse({
      project_id:row.projectId,
      revision:row.revision,
      spec:parseJson(row.specJson),
      artifacts:row.artifactsJson ? parseJson(row.artifactsJson) : null,
    }),
    remove:db=>db.delete(schema.projectProductSpecs),
    insert:(db,records)=>db.insert(schema.projectProductSpecs).values(records.map(row=>({
      projectId:row.project_id, revision:row.revision, specJson:JSON.stringify(row.spec), artifactsJson:row.artifacts ? JSON.stringify(row.artifacts) : null,
    }))),
    keep:(record,data)=>backupIds(data,"projects").has(record.project_id),
  }),
  recordTable({
    key:"projectStoryStages", table:schema.projectStoryStages, schema:storyStageRecordSchema,
    select:async db=>await db.select().from(schema.projectStoryStages).orderBy(asc(schema.projectStoryStages.projectId)),
    fromRow:row=>storyStageRecordSchema.parse({project_id:row.projectId,revision:row.revision,stage:parseJson(row.stageJson)}),
    remove:db=>db.delete(schema.projectStoryStages),
    insert:(db,records)=>db.insert(schema.projectStoryStages).values(records.map(row=>({projectId:row.project_id,revision:row.revision,stageJson:JSON.stringify(row.stage)}))),
    keep:(record,data)=>backupIds(data,"projects").has(record.project_id),
  }),
  recordTable({
    key: "projectResourceWorkflows", table: schema.projectResourceWorkflows, schema: projectResourceWorkflow,
    select: async db => await db.select().from(schema.projectResourceWorkflows).orderBy(asc(schema.projectResourceWorkflows.projectId)),
    fromRow: row => projectResourceWorkflow.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.projectResourceWorkflows),
    insert: (db, records) => db.insert(schema.projectResourceWorkflows).values(records.map(record => ({
      projectId: record.project_id, recordJson: JSON.stringify(record) }))),
    keep: (record, data) => backupIds(data, "projects").has(record.project_id),
  }),
  recordTable({
    key: "sceneResourcePlans", table: schema.sceneResourcePlans, schema: sceneResourcePlan,
    select: async db => await db.select().from(schema.sceneResourcePlans).orderBy(asc(schema.sceneResourcePlans.sceneId)),
    fromRow: row => sceneResourcePlan.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.sceneResourcePlans),
    insert: (db, records) => db.insert(schema.sceneResourcePlans).values(records.map(record => ({
      sceneId: record.scene_id, recordJson: JSON.stringify(record) }))),
    keep: (record, data) => backupIds(data, "scenes").has(record.scene_id),
  }),
  recordTable({
    key: "collections", table: schema.collectionEntries, schema: collectionEntry,
    select: async db => await db.select().from(schema.collectionEntries).orderBy(asc(schema.collectionEntries.createdAt), asc(schema.collectionEntries.id)),
    fromRow: row => collectionEntry.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.collectionEntries),
    insert: (db, records) => db.insert(schema.collectionEntries).values(records.map(record => ({ id: record.id, createdAt: record.created_at, recordJson: JSON.stringify(record) }))),
  }),
  recordTable({
    key: "reviewCases", table: schema.reviewCases, schema: reviewCaseRecordSchema,
    select: async db => await db.select().from(schema.reviewCases).orderBy(asc(schema.reviewCases.id)),
    fromRow: row => reviewCaseRecordSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.reviewCases),
    insert: (db, records) => db.insert(schema.reviewCases).values(records.map(record => ({
      id: record.id, kind: record.kind, status: record.status, projectId: record.project_id, fingerprint: record.fingerprint,
      createdAt: record.created_at, updatedAt: record.updated_at, recordJson: JSON.stringify(record) }))),
  }),
  recordTable({
    key: "intentContracts", table: schema.intentContracts, schema: intentRecordSchema,
    select: async db => await db.select().from(schema.intentContracts).orderBy(asc(schema.intentContracts.id)),
    fromRow: row => intentRecordSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.intentContracts),
    insert: (db, records) => db.insert(schema.intentContracts).values(records.map(record => ({
      id: record.id, projectId: record.project_id, target: record.target, version: record.version, status: record.status,
      updatedAt: record.updated_at, recordJson: JSON.stringify(record) }))),
  }),
  recordTable({
    key: "changeRequests", table: schema.changeRequests, schema: changeRecordSchema,
    select: async db => await db.select().from(schema.changeRequests).orderBy(asc(schema.changeRequests.id)),
    fromRow: row => changeRecordSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.changeRequests),
    insert: (db, records) => db.insert(schema.changeRequests).values(records.map(record => ({
      id: record.id, projectId: record.project_id, runId: record.run_id, intentId: record.intent_id, status: record.status,
      updatedAt: record.updated_at, recordJson: JSON.stringify({ ...record, snapshot_key: null }) }))),
  }),
  recordTable({
    // 批注删除时标签随之级联删除；只恢复备份中仍存在的批注的标签
    key: "annotationTags", table: schema.annotationTags, schema: annotationTagBackupSchema,
    select: async db => await db.select().from(schema.annotationTags).orderBy(asc(schema.annotationTags.annotationId)),
    fromRow: row => ({ annotation_id: row.annotationId, tags: parseJson(row.tagsJson), updated_at: row.updatedAt }),
    remove: db => db.delete(schema.annotationTags),
    insert: (db, records) => db.insert(schema.annotationTags).values(records.map(row => ({ annotationId: row.annotation_id, tagsJson: JSON.stringify(row.tags), updatedAt: row.updated_at }))),
    keep: (record, data) => backupIds(data, "annotations").has(record.annotation_id),
  }),
  recordTable({
    // 删除执行单时执行模式随之级联删除；只恢复备份中仍存在的执行单的记录
    key: "runModes", table: schema.runModes, schema: runModeRecordSchema,
    select: async db => await db.select().from(schema.runModes).orderBy(asc(schema.runModes.runId)),
    fromRow: row => runModeRecordSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.runModes),
    insert: (db, records) => db.insert(schema.runModes).values(records.map(record => ({
      runId: record.run_id, projectId: record.project_id, mode: record.mode, updatedAt: record.updated_at, recordJson: JSON.stringify(record) }))),
    keep: (record, data) => backupIds(data, "runs").has(record.run_id),
  }),
  recordTable({
    // 删除项目时设计系统栈随之级联删除；只恢复备份中仍存在的项目的栈
    key: "projectDesignStacks", table: schema.projectDesignStacks, schema: designStackRecordSchema,
    select: async db => await db.select().from(schema.projectDesignStacks).orderBy(asc(schema.projectDesignStacks.projectId)),
    fromRow: row => designStackRecordSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.projectDesignStacks),
    insert: (db, records) => db.insert(schema.projectDesignStacks).values(records.map(record => ({
      projectId: record.project_id, version: record.version, updatedAt: record.updated_at, recordJson: JSON.stringify(record) }))),
    keep: (record, data) => backupIds(data, "projects").has(record.project_id),
  }),
  recordTable({
    key: "capabilityProposals", table: schema.capabilityProposals, schema: capabilityProposalSchema, chunk: 20,
    select: async db => await db.select().from(schema.capabilityProposals).orderBy(asc(schema.capabilityProposals.id)),
    fromRow: row => capabilityProposalSchema.parse(parseJson(row.recordJson)),
    remove: db => db.delete(schema.capabilityProposals),
    insert: (db, records) => db.insert(schema.capabilityProposals).values(records.map(record => ({
      id: record.id, projectId: record.project_id, runId: record.run_id, status: record.status, updatedAt: record.updated_at, recordJson: JSON.stringify(record) }))),
  }),
];

export const BACKUP_RECORD_KEYS = BACKUP_RECORD_TABLES.map(table => table.key);

export async function exportRecordTables(db: Db): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of BACKUP_RECORD_TABLES) out[table.key] = await table.exportRows(db);
  return out;
}

// 由 data.ts 逐表手写导入导出的老表（表名）；新表请登记到 BACKUP_RECORD_TABLES，不要加在这里
export const LEGACY_BACKUP_TABLES = [
  "creative_path_groups", "projects", "project_versions", "scenes", "capabilities", "reviews", "lessons", "runs", "execution_receipts", "recipes3d",
  "color_schemes", "comparisons", "comparison_scenes", "annotations", "annotation_comments", "op_logs", "settings",
  "lci_events", "design_revisions", "text_review_notes",
];
// 不进备份的内部表
export const UNBACKED_TABLES = ["__local_migrations", "sqlite_sequence"];
