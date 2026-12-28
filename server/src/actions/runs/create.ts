import { freezeStoryEventTrack } from "../../../../shared/story-event-track";
import { requiredHandoff } from "../../../../shared/creative-guidance.mjs";
import { bindings, freezeShots } from "../lib/shot-controls";
import { makeChainSummary } from "../lib/creative-chain";
import { keywordHints, keywordHintReceipt, keywordHintRequest } from "../lib/keyword-bridge";
import { freezePerformancePlan } from "../../../../shared/performance-assets";
import { verifyPerformanceAssets } from "../lib/performance-assets";
import { deliverySelection } from "../../../../shared/production-handoff";
import { selectDelivery } from "../lib/delivery";
import { recommend } from "../lib/resource-push";
import { resourcePushSchema } from "../../../../shared/execution";
import { compareDirections, directionSchema } from "../lib/visual-intent";
import { fixedRegionSchema } from "../../../../shared/style-observation";
import { regionCheck } from "../lib/fixed-region";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, desc, eq, sql } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { parsePreferences } from "../../../../shared/preferences";
import { freezeRenderRelations } from "../lib/render-relations";
import { readDesignLatest } from "../../design-space";
import * as schema from "../../schema";
import { audited } from "../lib/audit";
import { asRecord } from "../lib/parse";
import { getRunRow } from "../lib/run";
import { buildPackObject, type TaskPackObject } from "../lib/task-pack";

import { newSelfChecks, selfCheckProfile } from "../lib/self-check";
import { chainSummaryReceipt, isSketchRun, keywordGoal } from "./shared";

export const createRunActions = {
  buildTaskPack: defineAction({
    description:
      "把项目生成制作任务快照 JSON（结构：title / fps / formats / design / scenes[{id, dur, why, layers, cues, guides, constraints, eventsByFormat, moments}]，guides 为该场挂载的参考指南 [{id, title, path: guides/<id>.md}]、未挂为空数组；事件按格式计算再保守合并；项目有配色方案时 design 段带 colorSchemes [{id, seed, variant, light, dark}]（指定后仅带选中项，未指定则按旧规则全部带入；新版另带 palette）、无则不出现该段；项目选了设计系统时顶层带 designSystem 契约引用；另带 receipts 段汇总本项目已登记的时刻验证收据；经验自动带入：以项目全部场景文本（why/constraints/图层内容/cue 标识）匹配经验 triggers，命中的已验证经验进 lessons 段 [{id, rule, why, check, matchedBy}]、命中的失败经验进 knownFailures 段 [{id, rule, failureReason, matchedBy}] 作反模式警告，候选经验不带入），返回 JSON 字符串供预览/复制/下载。scenes 全文之前另有 index 索引段（渐进式披露）：项目名/fps/格式/场景清单（id+标题+时长+时刻名）/checks 总数与所属能力/能力 id 清单/配色种子清单，与全文同源生成、计数一致，执行者先读 index 再决定是否展开全文。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: z.object({ json: z.string() }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "taskpack",
          action: "生成任务包",
          targetType: "project",
          targetId: args.project_id,
        },
        async () => {
          const pack = await buildPackObject(ctx, args.project_id);
          return { json: JSON.stringify(pack, null, 2), pack };
        },
        (r) => ({
          targetLabel: r.pack.title,
          // 只记摘要与计数，任务包全文不入日志
          detail: `任务包：${r.pack.scenes.length} 场景、${r.pack.checks.length} 条 checks${r.pack.designSystem ? `、设计系统 ${r.pack.designSystem.name}` : ""}、经验带入 ${Array.isArray(r.pack.lessons) ? r.pack.lessons.length : 0} 条、失败警告 ${Array.isArray(r.pack.knownFailures) ? r.pack.knownFailures.length : 0} 条`,
        }),
      ).then(({ json }) => ({ json }));
    },
  }),

  createRun: defineAction({
    description:
      "已确认的协作成果随制作单冻结，明确要求自动加入验收。可用 getDeliveryBoard 预览，delivery 传版本与分类覆盖。以项目当前任务包的完整快照生成一张执行单（状态待领取）。需要先验收再结单时传 require_batch_review=true。标题可自定义，缺省为「项目名 · 执行单 #序号」。快照创建后冻结，之后再改规划不影响它。生成时遍历快照全部场景的 marks：带 prompt 或 skillId 的标记各转成一条预置批注挂到新执行单（origin=preset、address=场景.标记名、text=标记备注、kind=change、status=open），普通标记不生成。",
    request: z.object({
      project_id: z.number().int().positive(),
      title: z.string().default(""),
      scene_skip_reason: z.string().trim().max(500).optional()
        .describe("仅限确实无需分镜的制作。说明本次具体用途以及为什么不需要场景规划。已有分镜须先录入。"),
      require_batch_review: z.boolean().optional().describe("为 true 时，须由用户先验收最新交付批次才能结单。"),
      shot_bindings: bindings.optional().describe("将可信 Canvas 镜头与当前参数冻结到制作单，仅支持原速等长镜头"),
      delivery: deliverySelection.optional(),
      acceptance_checks: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
      voice_version_id: z.number().int().positive().optional(),
      self_check_profile: selfCheckProfile.optional(),
      fixed_region: fixedRegionSchema.optional(),
      keyword_hints:keywordHintRequest,
    }),
    response: z.object({ id: z.number(), title: z.string(), resource_push:resourcePushSchema, ...keywordHintReceipt,chain:chainSummaryReceipt }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "run",
          action: "生成执行单",
          targetType: "run",
          targetLabel: args.title.trim(),
        },
        async () => {
          const db = ctx.db<typeof schema>();
          const shell=db.select({brief:schema.projects.creativePathJson,started:schema.projects.creativePathStarted})
            .from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
          if(shell?.brief&&!shell.started)throw Error("请先按用户指引启动项目，再创建执行单");
          const basePack = await buildPackObject(ctx, args.project_id);
          const voice=args.voice_version_id!==undefined;
          if(voice&&args.delivery)throw Error("配音单不接收制作交接");
          const plan=voice?undefined:selectDelivery(basePack.production_handoff,args.delivery);
          const required=requiredHandoff(plan);
          const checks = [...new Set([...args.acceptance_checks,...required])];
          if(checks.length>50)throw Error("合并后的验收项超过 50 条，请核对分类并拆分执行单");
          if (args.fixed_region) {
            if (!basePack.scenes.length || args.voice_version_id !== undefined)
              throw Error("固定区域检查需要有分镜的制作任务");
            if (args.fixed_region.end_frame - args.fixed_region.first_frame > 3000)
              throw Error("固定区域检查窗口最多 3000 帧");
            if (checks.includes(regionCheck)) throw Error("固定区域检查由工作台生成，请移除同名验收项");
            checks.push(regionCheck);
          }
          if ((args.fixed_region || args.self_check_profile) && checks.length + (args.self_check_profile ? newSelfChecks().rules.length : 0) > 50)
            throw Error("含自动检查在内最多 50 条验收项");
          const [settingsRow] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app_preferences"));
          const runIntentDefault = parsePreferences(settingsRow?.value).default_run_intent;
          const pack: TaskPackObject = { ...basePack, checks, check_scope: "run",
            ...(args.require_batch_review && { require_batch_review: true }), index: {
            ...asRecord(basePack.index), checks_total: checks.length, checks_by_capability: [],
          }, run_intent: runIntentDefault };
          if(args.shot_bindings) {
            if(voice)throw Error("配音单不接收镜头绑定");
            pack.shot_bindings=await freezeShots(ctx.paths.root,pack,args.shot_bindings);
          }
          if(plan)pack.production_handoff=plan;
          else delete pack.production_handoff;
          // Only read a bounded projection of completed plans at creation.
          // Never let activity on other projects change a frozen handoff.
          const direction = directionSchema.safeParse(pack.visual_direction).data;
          const goal = String(asRecord(pack.project)?.goal ?? "");
          const styles = asRecord(pack.brief)?.styles;
          const pinned = Array.isArray(styles) && styles.some(item=>asRecord(item)?.source === "stack");
          if (direction && direction.axes.length >= 3 && pack.scenes.length && args.voice_version_id === undefined &&
              !pinned && !pack.stage_style && !pack.resource_workflow && !/同系列|沿用|延续|统一风格|固定栏目/.test(goal)) {
            const runs = schema.runs;
            const recent = await db.select({project_id:runs.projectId,
              raw:sql<string | null>`case when json_valid(${runs.taskPackJson}) then json_extract(${runs.taskPackJson}, '$.visual_direction') end`,
            }).from(runs).where(and(eq(runs.status,"done"),sql`${runs.projectId} <> ${args.project_id}`,
              sql`${runs.outputsJson} <> '[]'`,sql`not (${isSketchRun})`))
              .orderBy(desc(runs.finishedAt),desc(runs.id)).limit(12);
            const known = recent.flatMap(row => {
              if (!row.raw?.startsWith("{")) return [];
              let raw: unknown;
              try { raw = JSON.parse(row.raw); } catch { return []; }
              const parsed = directionSchema.safeParse(raw).data;
              return parsed ? [{project_id:row.project_id,direction:parsed}] : [];
            });
            const shots = pack.scenes.map(s=>({keep:String(asRecord(asRecord(s)?.constraints)?.keep ?? "")}));
            direction.repeated = compareDirections(direction,goal,shots,known);
            pack.visual_direction = direction;
            if (pack.brief) pack.brief = {...asRecord(pack.brief), direction};
          }
          if (args.fixed_region) pack.fixed_region = args.fixed_region;
          if (args.self_check_profile) {
            if (runIntentDefault !== "pretrain" || args.voice_version_id !== undefined || !basePack.scenes.length)
              throw new Error("新闻自检只可在带冻结分镜的调试制作单启用");
            pack.self_check = {...newSelfChecks(),run_key:crypto.randomUUID()};
          }
          if (args.voice_version_id !== undefined) {
            const versions = schema.projectVersions;
            const [version] = await db.select().from(versions).where(and(eq(versions.id, args.voice_version_id), eq(versions.projectId, args.project_id)));
            if (!version?.script.trim()) throw new Error("未找到可配音的文案版本");
            pack.voice_version_id = version.id;
            pack.project = { ...asRecord(basePack.project), version: version.versionNo, script: version.script };
            pack.scenes = [];
            delete pack.story_event_track;delete pack.story_event_track_warning;
            delete pack.review_feedback;
            pack.index = { ...asRecord(pack.index), scenes: [] };
          }
          if(args.voice_version_id===undefined&&pack.scenes.length){
            const {state}=await readDesignLatest(ctx,args.project_id);
            if(state.story_event_track){
              const sceneList=pack.scenes.map(raw=>{const s=asRecord(raw);return {id:String(s?.id??""),dur:Number(s?.dur)}});
              pack.story_event_track=freezeStoryEventTrack(state.story_event_track,
                typeof asRecord(pack.project)?.version==="number"?Number(asRecord(pack.project)?.version):undefined,
                Number(pack.fps),sceneList,state.script_relation_graph);
              delete pack.story_event_track_warning;
            }
            const graph=state.script_relation_graph;
            const render=graph&&freezeRenderRelations(graph,asRecord(pack.project)?.version,pack.fps,pack.scenes);
            if(render)pack.render_relations=render;
            if(state.performance_plan){
              await verifyPerformanceAssets(ctx,state.performance_plan);
              const planned=freezePerformancePlan(state.performance_plan,asRecord(pack.project)?.version,pack.fps,pack.scenes);
              pack.scenes=pack.scenes.map(raw=>{const s=asRecord(raw);return s&&typeof s.id==="string"&&Object.hasOwn(planned,s.id)?{...s,performance_assets:planned[s.id]}:raw;});
            }
          }
          if (!pack.scenes.length && args.voice_version_id === undefined) {
            const reason = args.scene_skip_reason?.trim();
            if (!reason || !/[\p{L}\p{N}]/u.test(reason) || /^(?:无|暂无|跳过|略|不需要|跳过场景规划|无需场景规划|test|none|n\/a)$/i.test(reason))
              throw new Error("项目还没有场景。请先录入分镜，确实无需分镜时请写明跳过场景规划的具体理由（scene_skip_reason）。");
            pack.scene_skip_reason = reason;
          }
          const [existing] = await db.select({ count: sql<number>`count(*)` })
            .from(schema.runs)
            .where(and(eq(schema.runs.projectId, args.project_id), sql`not (${isSketchRun})`));
          const productionCount = existing?.count ?? 0;
          const title = args.title.trim() || `${pack.title} · 执行单 #${productionCount + 1}`;
          // 冻结要求、领取一次性评价和生成批注必须同时成功。
          const { row, presetCount } = db.transaction(tx => {
            const row = tx
              .insert(schema.runs)
              .values({
                projectId: args.project_id,
                title,
                taskPackJson: JSON.stringify(pack),
                status: "pending",
              })
              .returning({ id: schema.runs.id }).get();
            if (!row) throw new Error("createRun: insert returned no rows");
            // 标记载荷转预置批注：遍历快照全部场景 marks，带 prompt 或 skillId 的各生成一条
            //（address=场景.标记名、text=标记备注、kind=change、status=open、origin=preset、sourceMark=标记名）；
            // 两个字段都没带的普通标记不生成批注
            let presetCount = 0;
            for (const scRaw of pack.scenes) {
              const sc = asRecord(scRaw);
              if (!sc || typeof sc.id !== "string") continue;
              const marksArr = Array.isArray(sc.marks) ? sc.marks : [];
              for (const mRaw of marksArr) {
                const m = asRecord(mRaw);
                if (!m || typeof m.name !== "string") continue;
                const prompt = typeof m.prompt === "string" ? m.prompt : "";
                const skillId = typeof m.skillId === "string" ? m.skillId : "";
                if (!prompt && !skillId) continue;
                tx.insert(schema.annotations).values({
                  projectId: args.project_id,
                  runId: row.id,
                  batchId: null,
                  outputLabel: "",
                  address: `${sc.id}.${m.name}`,
                  kind: "change",
                  text: typeof m.note === "string" ? m.note : "",
                  prompt,
                  skillId,
                  origin: "preset",
                  sourceMark: m.name,
                  status: "open",
                  reqVersion: 1,
                  handledReqVersion: 0,
                }).run();
                presetCount += 1;
              }
            }
            for (const item of pack.review_feedback ?? []) {
              const claimed = tx.update(schema.reviews).set({ nextSceneId: null })
                .where(and(eq(schema.reviews.id, item.review_id), eq(schema.reviews.projectId, args.project_id),
                  sql`${schema.reviews.nextSceneId} IS NOT NULL`)).returning({ id: schema.reviews.id }).get();
              if (!claimed) throw new Error("评价已更新，请刷新后再创建制作单");
              tx.insert(schema.annotations).values({
                projectId: args.project_id, runId: row.id, batchId: null, outputLabel: "",
                address: item.moment || item.scene_id, kind: "change", text: item.change_needed,
                prompt: [item.problem && "问题：" + item.problem, item.keep && "保留：" + item.keep,
                  "复核：" + item.verify].filter(Boolean).join("\n"),
                skillId: "", origin: "preset", sourceMark: "review-" + item.review_id,
                status: "open", reqVersion: 1, handledReqVersion: 0,
              }).run();
            }
            return { row, presetCount };
          });
          ctx.invalidateQueries();
          return { id: row.id, title, pack, presetCount };
        },
        (r) => ({
          targetId: r.id,
          targetLabel: r.title,
          // 只记快照摘要与计数，任务包全文不入日志
          detail: `任务包快照：${r.pack.scenes.length} 场景、${r.pack.checks.length} 条 checks、经验带入 ${Array.isArray(r.pack.lessons) ? r.pack.lessons.length : 0} 条、失败警告 ${Array.isArray(r.pack.knownFailures) ? r.pack.knownFailures.length : 0} 条${r.presetCount > 0 ? `、带载荷标记转预置批注 ${r.presetCount} 条` : ""}；状态：待领取` +
            (r.pack.scene_skip_reason ? "；跳过场景规划：" + r.pack.scene_skip_reason : ""),
        }),
      ).then(async ({ id, title, pack }) => ({ id, title, resource_push:recommend(ctx,args.project_id,JSON.stringify(pack)),
        ...(args.keyword_hints ? await keywordHints(ctx,args.project_id,keywordGoal(pack,title),args.keyword_hints) : {}),
        ...(pack.diffusion?{chain:makeChainSummary(await getRunRow(ctx,id))}:{}) }));
    },
  }),
};
