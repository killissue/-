// Forma — 数据模型
// projects / project_versions（只增不改）/ scenes / capabilities / reviews / lessons

import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const ts = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const creativePathGroups=sqliteTable("creative_path_groups",{
  id:integer("id").primaryKey({autoIncrement:true}),
  name:text("name").notNull(),
  boardJson:text("board_json").notNull(),
  outputsJson:text("outputs_json").notNull().default("[]"),
});

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  goal: text("goal").notNull().default(""),
  // 项目级帧率：场景时长以帧为主存储，按此 fps 换算秒显示
  fps: integer("fps").notNull().default(30),
  // 项目级格式列表 JSON（字符串数组）：事件按格式逐个计算再保守合并
  formatsJson: text("formats_json").notNull().default('["wide","vertical"]'),
  // 选中的设计系统 id（OpenDesign 设计系统库内置索引，"" = 未选）：任务包按此真实引用契约文件
  designSystemId: text("design_system_id").notNull().default(""),
  // 项目类型（shared/film-types.ts，"" = 未选）：按类型推荐风格、标准和特效分寸
  filmType: text("film_type").notNull().default(""),
  semanticCategoryId: text("semantic_category_id").notNull().default(""),
  scriptStyle: text("script_style").notNull().default(""),
  projectMode: text("project_mode",{enum:["production","reverse"]}).notNull().default("production"),
  stageStyleJson: text("stage_style_json").notNull().default(""),
  collaborationJson:text("collaboration_json").notNull().default(""),
  imaginationJson:text("imagination_json").notNull().default(""),
  diffusionJson:text("diffusion_json").notNull().default(""),
  creativePathJson:text("creative_path_json").notNull().default(""),
  creativePathStarted:integer("creative_path_started",{mode:"boolean"}).notNull().default(false),
  creativePathGroupId:integer("creative_path_group_id").references(()=>creativePathGroups.id,{onDelete:"set null"}),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
},table=>[uniqueIndex("creative_path_group_role_unique").on(table.creativePathGroupId,table.projectMode)]);

// Editable story stage, with a revision independent from the design canvas.
export const projectStoryStages = sqliteTable("project_story_stages", {
  projectId: integer("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  stageJson: text("stage_json").notNull(),
});

export const projectVersions = sqliteTable("project_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  versionNo: integer("version_no").notNull(),
  script: text("script").notNull(),
  changeReason: text("change_reason").notNull(),
  sourceVersionNo: integer("source_version_no"),
  createdAt: ts(),
});

export const designRevisions = sqliteTable("design_revisions", {
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  at: text("at").notNull(),
  eventJson: text("event_json").notNull(),
  stateJson: text("state_json").notNull(),
}, table => [primaryKey({ columns: [table.projectId, table.revision] })]);

export const textReviewNotes = sqliteTable("text_review_notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  stateJson: text("state_json").notNull(),
});

export const collectionEntries = sqliteTable("collection_entries", {
  id: text("id").primaryKey().notNull(),
  createdAt: text("created_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 审查池案件（docs/审查池系统归因与能力进化机制.md）：缺陷、趋势、优势三类。完整记录存 record_json，
// 列只放检索字段。执行单、批次、批注按 id 引用、不设外键：删除执行单后案件仍保留证据链与结案记录。
export const reviewCases = sqliteTable("review_cases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["defect", "trend", "strength"] }).notNull(),
  status: text("status", { enum: ["open", "awaiting_approval", "confirmed", "rejected", "closed"] }).notNull(),
  projectId: integer("project_id"),
  fingerprint: text("fingerprint").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 意图契约（意图内核 P0）：完整记录存 record_json，列只放检索字段。按 id 引用项目，不设外键，删除项目后保留历史。
export const intentContracts = sqliteTable("intent_contracts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  target: text("target").notNull(),
  version: integer("version").notNull(),
  status: text("status", { enum: ["proposed", "confirmed", "superseded", "rejected"] }).notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 受控修改（意图内核 P0）：修改前登记 target / change / preserve / allowed_files，修改后回报保留项与检查结果。
export const changeRequests = sqliteTable("change_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  runId: integer("run_id"),
  intentId: integer("intent_id"),
  status: text("status", { enum: ["planned", "needs_approval", "verified", "failed", "cancelled"] }).notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 能力沉淀建议（双模式第四阶段）：AI 从调试成果提出，用户确认后吸纳为设计单元。按 id 引用执行单，不设外键，删除执行单后保留历史。
export const capabilityProposals = sqliteTable("capability_proposals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  runId: integer("run_id").notNull(),
  status: text("status", { enum: ["proposed", "accepted", "rejected"] }).notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 项目设计系统栈（综合体第 4 期）：每个项目一行，record_json 存有序的栈、用法和钉选。删除项目时随之删除。
export const projectDesignStacks = sqliteTable("project_design_stacks", {
  projectId: integer("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 执行模式（双模式第一阶段）：每张执行单一行，记录当前模式、策略、检查点与切换记录。删除执行单时随之删除。
export const runModes = sqliteTable("run_modes", {
  runId: integer("run_id").primaryKey().references(() => runs.id, { onDelete: "cascade" }),
  projectId: integer("project_id").notNull(),
  mode: text("mode", { enum: ["debug", "production"] }).notNull(),
  updatedAt: text("updated_at").notNull(),
  recordJson: text("record_json").notNull(),
});

// 批注分类标签（审查池 V0.2）：问题指纹或优势特征，整体替换。删除批注时随之删除。
export const annotationTags = sqliteTable("annotation_tags", {
  annotationId: integer("annotation_id").primaryKey().references(() => annotations.id, { onDelete: "cascade" }),
  tagsJson: text("tags_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const scenes = sqliteTable("scenes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull(),
  // 稳定地址 id：场景内唯一，一切值以 <scene>.<layer>.<路径> 寻址
  slug: text("slug").notNull().default(""),
  // 场景时长：帧数为主存储（0 = 未设定），秒由项目 fps 换算
  durFrames: integer("dur_frames").notNull().default(0),
  intent: text("intent").notNull().default(""),
  style: text("style").notNull().default(""),
  // 语义树风格单元 ref（styles/<slug>）；空=未选，可继承项目扩散风格，单场传不同 ref 即覆盖
  styleRef: text("style_ref").notNull().default(""),
  camera: text("camera").notNull().default(""),
  motion: text("motion").notNull().default(""),
  material: text("material").notNull().default(""),
  sound: text("sound").notNull().default(""),
  keep: text("keep").notNull().default(""),
  avoid: text("avoid").notNull().default(""),
  // 图层列表 JSON: [{id, type, content, at:{x,y}, in:{preset,at,dur}|null, out:{preset,at,dur}|null}]
  layersJson: text("layers_json").notNull().default("[]"),
  // 自定义时刻标记 JSON: [{name, frame, note}]（frame 为相对场景起点的帧偏移）
  marksJson: text("marks_json").notNull().default("[]"),
  // 声音 cue JSON: [{id, kind: music|sfx|voice, file, at, gain, fadeOut}]
  cuesJson: text("cues_json").notNull().default("[]"),
  // 挂载的参考指南 id JSON（字符串数组）：Modern Web Guidance 指南库索引 id（如 css/fluid-scaling），任务包按 guides/<id>.md 引用全文
  guidesJson: text("guides_json").notNull().default("[]"),
  // 衔接 JSON: {in, out, hold_frames}：从上一场带进来什么、留给下一场什么、本场计划的静止帧数（借鉴 feitangyuan/onetake 的交接设计）
  carryJson: text("carry_json").notNull().default("{}"),
  directorReferenceJson: text("director_reference_json").notNull().default(""),
  directorNote: text("director_note").notNull().default(""),
  directorSoundResourcesJson: text("director_sound_resources_json").notNull().default("[]"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sceneResourcePlans = sqliteTable("scene_resource_plans", {
  sceneId: integer("scene_id").primaryKey().references(() => scenes.id, { onDelete: "cascade" }),
  recordJson: text("record_json").notNull(),
});

export const projectResourceWorkflows = sqliteTable("project_resource_workflows", {
  projectId: integer("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  recordJson: text("record_json").notNull(),
});

export const capabilities = sqliteTable("capabilities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  version: text("version").notNull().default(""),
  repoUrl: text("repo_url").notNull().default(""),
  license: text("license").notNull().default(""),
  attribution: text("attribution").notNull().default(""),
  kind: text("kind").notNull().default(""),
  // 接口面数组，JSON: [{face, note}]
  interfacesJson: text("interfaces_json").notNull().default("[]"),
  inputs: text("inputs").notNull().default(""),
  outputs: text("outputs").notNull().default(""),
  // 验收法与触发关键词，JSON string 数组
  checksJson: text("checks_json").notNull().default("[]"),
  triggersJson: text("triggers_json").notNull().default("[]"),
  contractsJson: text("contracts_json"),
  status: text("status", { enum: ["registered-manual", "wired"] })
    .notNull()
    .default("registered-manual"),
  notes: text("notes").notNull().default(""),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 执行单（run）：任务包快照 + 领取/执行状态机 + 完成回写（产物与逐项验收结果）
export const runs = sqliteTable("runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull(),
  // 创建时的完整任务包 JSON 快照：创建后再改规划不影响它
  taskPackJson: text("task_pack_json").notNull().default("{}"),
  status: text("status", {
    enum: ["pending", "claimed", "running", "done", "failed"],
  })
    .notNull()
    .default("pending"),
  claimedBy: text("claimed_by").notNull().default(""),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  summary: text("summary").notNull().default(""),
  // 产物引用 JSON: [{label, ref}]
  outputsJson: text("outputs_json").notNull().default("[]"),
  // 验收结果 JSON: [{check, result: pass|fail, note}]
  checkResultsJson: text("check_results_json").notNull().default("[]"),
  // 分批交付批次 JSON: [{id, at, note, outputs:[{label,ref}], covers:[地址], respondsTo:[annotationId]}]
  // 只能在 claimed/running 时追加；AI 做完一部分就交付一批，人随即批注，不必等整单完成
  batchesJson: text("batches_json").notNull().default("[]"),
  // AI 主动推进的小目标树；完成一项立即回写，父组进度从子目标派生。
  stepsJson: text("steps_json").notNull().default("[]"),
  chainJson:text("chain_json").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const shotRevisions=sqliteTable("shot_revisions",{
  runId:integer("run_id").notNull().references(()=>runs.id,{onDelete:"cascade"}),
  sceneId:text("scene_id").notNull(),
  sequence:integer("sequence").notNull(),
  requestKey:text("request_key").notNull(),
  recordJson:text("record_json").notNull(),
  archiveJson:text("archive_json"),
},t=>[primaryKey({columns:[t.runId,t.sceneId,t.sequence]}),
  uniqueIndex("shot_revision_request").on(t.runId,t.sceneId,t.requestKey)]);

export const shotJudgmentReviews = sqliteTable("shot_judgment_reviews", {
  runId: integer("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  sceneId: text("scene_id").notNull(),
  reviewJson: text("review_json").notNull(),
}, t => [primaryKey({ columns: [t.runId, t.sceneId] })]);

export const lciEvents = sqliteTable("lci_events", {
  id: text("id").primaryKey(),
  runId: integer("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["tool_started", "tool_finished"] }).notNull(),
  at: text("at").notNull(),
  payloadJson: text("payload_json").notNull(),
});

// 时刻验证收据：某个场景时刻地址被实际执行过一条，带验证状态
export const executionReceipts = sqliteTable("execution_receipts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  // 场景时刻地址，如 hook.lineSettled
  moment: text("moment").notNull(),
  executedBy: text("executed_by", { enum: ["ai", "human", "tool"] })
    .notNull()
    .default("ai"),
  note: text("note").notNull().default(""),
  verified: text("verified", { enum: ["passed", "failed", "unverified"] })
    .notNull()
    .default("unverified"),
  // 可选关联：同项目的三维配方 id（recipes3d 表定义在本文件后段，故此处不写 drizzle 外键引用，
  // 关联完整性由服务端校验与导入置空逻辑保证）；手工收据可空，导入执行证据时指向该配方
  recipeId: integer("recipe_id"),
  // 执行证据的产物引用 JSON: [{label, ref}]（导入执行证据时写入，手工收据为空数组）
  outputsJson: text("outputs_json").notNull().default("[]"),
  // 执行证据的工具链原文（字符串或数组 JSON 化后的可读文本，手工收据为空）
  toolChain: text("tool_chain").notNull().default(""),
  // 执行证据的执行者原文（executor 自由文本；executed_by 为其归一化枚举，手工收据为空）
  executorText: text("executor_text").notNull().default(""),
  // 漂移标记（0/1）：导入执行证据时若传入的 recipe_hash 与配方当前 content_hash 不一致则置 1；
  // 手工收据恒为 0。纯标记，不拦截任何操作。
  evidenceDrift: integer("evidence_drift").notNull().default(0),
  createdAt: ts(),
});

export const reviews = sqliteTable("reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  // 可选关联：本项目一张已完成的执行单（runs）
  runId: integer("run_id").references(() => runs.id),
  nextSceneId: integer("next_scene_id").references(() => scenes.id, { onDelete: "set null" }),
  sceneLabel: text("scene_label").notNull(),
  moment: text("moment").notNull().default(""),
  scoreVisual: real("score_visual").notNull(),
  scoreExpression: real("score_expression").notNull(),
  scoreEngineering: real("score_engineering").notNull(),
  problem: text("problem").notNull(),
  changeNeeded: text("change_needed").notNull(),
  keep: text("keep").notNull(),
  // 时刻地址解析快照 JSON（保存评价时若 moment 可解析则写入结论对象，不可解析为空串；旧行默认空）
  momentResolved: text("moment_resolved").notNull().default(""),
  // 评价标准：评价所属场景在某个对比中时，服务端取该对比的 criterion 写入；否则存表单传入值（默认空）
  criterion: text("criterion").notNull().default(""),
  // 锚定截图 JSON: [{label, ref}]（引用式锚定，与执行单 outputs 同口径：ref 为工作区相对路径或文件名，不存二进制；整表可为空）
  shotsJson: text("shots_json").notNull().default("[]"),
  createdAt: ts(),
});

// 对比（V0.4 实验室半自动比较）：一组场景的横向比较，场景可跨项目、可重复引同一场景。
// criterion 是建对比时定的评价标准文本（如「第一次尝试最好的版本」），仅作展示与评价取值来源，不做服务端长度限制。
export const comparisons = sqliteTable("comparisons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  criterion: text("criterion").notNull().default(""),
  createdAt: ts(),
});

// 对比-场景关联：同一 scene_id 可在同一对比中出现多次（多行），顺序由 sort_order 决定
export const comparisonScenes = sqliteTable("comparison_scenes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  comparisonId: integer("comparison_id")
    .notNull()
    .references(() => comparisons.id),
  sceneId: integer("scene_id")
    .notNull()
    .references(() => scenes.id),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts(),
});

// 统一操作日志（测试阶段维护排障用）：所有写操作与关键动作各记一条，
// 校验拒绝与服务端错误必须带原因入日志。只记摘要与计数，不记全文
// （任务包全文、导入文件全文、指南全文不入日志）。滚动保留上限存 settings.log_cap，默认值见 shared/log-cap。
export const opLogs = sqliteTable("op_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // 模块键：project/version/scene/guide/capability/lesson/review/run/receipt/taskpack/data/system/log
  module: text("module").notNull(),
  // 动作（中文短语，如 新建项目 / 更新场景 / 领取执行单 / 生成任务包）
  action: text("action").notNull(),
  // 对象类型 + id + 标题（标题为当时的显示名快照）
  targetType: text("target_type").notNull().default(""),
  targetId: integer("target_id"),
  targetLabel: text("target_label").notNull().default(""),
  result: text("result", { enum: ["success", "rejected", "failed"] })
    .notNull()
    .default("success"),
  // 详情：变更摘要（字段级 from→to，单值截断 120 字）或被拒/失败原因原文
  detail: text("detail").notNull().default(""),
  createdAt: ts(),
});

// 键值设置（log_cap 为日志滚动保留上限）
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

// 旧影棚档案：表和原始配方保留，用于全量备份及历史收据；不参与现行影棚或新任务包。
export const recipes3d = sqliteTable("recipes3d", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull(),
  recipeJson: text("recipe_json").notNull().default("{}"),
  // 内容哈希（服务端生成）：对配方规范化 JSON（键递归排序后序列化）算 SHA-256，
  // 保存/更新/导入时刷新；旧行为空串，读取时按配方全文即时补算。用于漂移检测。
  contentHash: text("content_hash").notNull().default(""),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 协同批注（实时协同回路）：人对执行单已交付批次的产物即时标记/批注，
// AI 按批注追加新批次重渲回应。status: open 待处理 / addressed 已被重渲批次回应待确认 / resolved 人已确认解决。
// 终态（done/failed）执行单的批注只读为历史；新一轮开新执行单。
export const annotations = sqliteTable("annotations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  runId: integer("run_id")
    .notNull()
    .references(() => runs.id),
  // 批注落在哪一批（批次 id 为 runs.batches_json 内的字符串 id）；可空 = 针对整单
  batchId: text("batch_id"),
  // 批注落在哪件产物（批次 outputs 的 label）；可空
  outputLabel: text("output_label").notNull().default(""),
  // 画面相对坐标、绝对帧和媒体引用。空串兼容原有纯地址批注。
  anchorJson: text("anchor_json").notNull().default(""),
  // 时刻地址文本（如 hook.lineIn+6）；可空
  address: text("address").notNull().default(""),
  kind: text("kind", { enum: ["problem", "change", "keep"] })
    .notNull()
    .default("problem"),
  text: text("text").notNull(),
  // 时间线点选插入的可选载荷：prompt = 提示词（重渲指令，多行文本）；skillId = 着重技能（能力中心 slug，如 viz3d）
  prompt: text("prompt").notNull().default(""),
  skillId: text("skill_id").notNull().default(""),
  designResourcesJson: text("design_resources_json").notNull().default("[]"),
  designPaperJson: text("design_paper_json").notNull().default(""),
  directorReferenceJson: text("director_reference_json").notNull().default(""),
  // 来源：live = 执行中实时批注；preset = 生成执行单时由带载荷的规划标记转成的预置批注（sourceMark 为来源标记名）
  origin: text("origin", { enum: ["live", "preset"] })
    .notNull()
    .default("live"),
  sourceMark: text("source_mark").notNull().default(""),
  status: text("status", { enum: ["open", "addressed", "resolved"] })
    .notNull()
    .default("open"),
  // 要求版本（requestVersion）：
  // reqVersion 新建（含预置）为 1，修改要求时递增；handledReqVersion 记录最近一次
  // addressed/resolved 所针对的要求版本，0 = 当前要求从未被处理过。
  // 针对旧版本的处理/确认不算数：handled < req 且已 addressed/resolved 视为过期处理。
  reqVersion: integer("req_version").notNull().default(1),
  handledReqVersion: integer("handled_req_version").notNull().default(0),
  addressedAt: integer("addressed_at", { mode: "timestamp_ms" }),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  createdAt: ts(),
});

export const annotationComments = sqliteTable("annotation_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  annotationId: integer("annotation_id").notNull().references(() => annotations.id, { onDelete: "cascade" }),
  author: text("author").notNull(),
  body: text("body").notNull(),
  designResourcesJson: text("design_resources_json").notNull().default("[]"),
  designPaperJson: text("design_paper_json").notNull().default(""),
  directorReferenceJson: text("director_reference_json").notNull().default(""),
  kind: text("kind", { enum: ["note", "previous_requirement"] }).notNull().default("note"),
  reqVersion: integer("req_version").notNull(),
  createdAt: ts(),
});

// 新色板存为版本化角色表；老色板的 seed / variant / light / dark 原样保留。
export const colorSchemes = sqliteTable("color_schemes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id),
  seed: text("seed").notNull(),
  variant: text("variant").notNull().default(""),
  lightJson: text("light_json").notNull().default("{}"),
  darkJson: text("dark_json").notNull().default("{}"),
  paletteJson: text("palette_json").notNull().default(""),
  isSelected: integer("is_selected", { mode: "boolean" }).notNull().default(false),
  createdAt: ts(),
}, table => [uniqueIndex("color_schemes_one_selected_per_project").on(table.projectId).where(sql`${table.isSelected} = 1`)]);

export const lessons = sqliteTable("lessons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  rule: text("rule").notNull(),
  why: text("why").notNull(),
  checkText: text("check_text").notNull(),
  // 触发词 JSON（字符串数组）：任务包组包时用项目场景文本与之匹配，
  // 已验证命中 → lessons 段、失败命中 → knownFailures 段、候选不自动带入
  triggersJson: text("triggers_json").notNull().default("[]"),
  status: text("status", { enum: ["candidate", "verified", "failed"] })
    .notNull()
    .default("candidate"),
  failReason: text("fail_reason").notNull().default(""),
  reverseCaseId: integer("reverse_case_id"),
  styleStage: text("style_stage", { enum: ["script", "visual", "direction", "production"] }),
  sourceProject: text("source_project").notNull().default(""),
  createdAt: ts(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
}, table => [index("lessons_style_stage_status_idx").on(table.styleStage,table.status)]);

export const reviewLearning = sqliteTable("review_learning", {
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete:"cascade" }),
  nodeId: text("node_id").notNull(),
  detector: text("detector").notNull(),
  model: text("model").notNull(),
  pending: integer("pending").notNull(),
  topic: text("topic").notNull(),
  sampleJson: text("sample_json").notNull(),
}, t=>[primaryKey({columns:[t.projectId,t.nodeId,t.detector,t.model,t.pending]}),
  index("review_learning_topic").on(t.topic,t.pending)]);

export const creativeTrials=sqliteTable("creative_trials",{
  id:text("id").primaryKey(),
  projectId:integer("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  profile:text("profile").notNull(),
  recordJson:text("record_json").notNull(),
},t=>[index("creative_trials_profile").on(t.profile),index("creative_trials_project").on(t.projectId)]);

// Existing tables from migrations 0054–0055, shared with JSON backup and restore.
export const formaContext=sqliteTable("forma_context",{
  projectId:integer("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  scope:integer("scope").notNull(),revision:integer("revision").notNull(),config:text("config").notNull(),
},t=>[primaryKey({columns:[t.projectId,t.scope]})]);
export const formaSnapshots=sqliteTable("forma_snapshots",{
  id:integer("id").primaryKey({autoIncrement:true}),
  projectId:integer("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  scope:integer("scope").notNull(),saved:text("saved").notNull(),digest:text("digest").notNull(),payload:text("payload").notNull(),
},t=>[index("forma_snapshot_lookup").on(t.projectId,t.scope,t.id)]);
export const sketchBaselines=sqliteTable("sketch_baselines",{
  projectId:integer("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  sketchId:text("sketch_id").notNull(),version:integer("version").notNull(),baseline:text("baseline").notNull(),
},t=>[primaryKey({columns:[t.projectId,t.sketchId]})]);

export const projectProductSpecs = sqliteTable("project_product_specs", {
  projectId: integer("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  specJson: text("spec_json").notNull(),
  artifactsJson: text("artifacts_json"),
});
