import { directorReferencePointerSchema, parsedDirectorReference, sameDirectorSource } from "../../../shared/director-reference";
import { resolveDirectorReference } from "./director-reference";
import {annotationPaperPointerSchema, paperPointer, parsedAnnotationPaper} from "../../../shared/annotation-paper";
import {readDesignSketch,resolveAnnotationPaper} from "../design-space";
import {motionPointerSchema} from "../../../shared/design-sketch";
import {motionReferences} from "../../../shared/sketch-motion";
import { audioAnchorSchema, findAudioClip } from "../../../shared/review-audio";
import { contiguousReviewSpan, frameAddress, parseTimeline } from "../../../shared/review-timeline";
import { reviewVideoAudioInfo } from "../review-audio-probe";
import { canCreateReviewAnnotation, canEditReviewAnnotation } from "../../../shared/execution";
// 由 server/src/actions.ts 原样迁出（拆分第 6 组，2026-11-22），逻辑未改。
import { and, asc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { annotationDesignResourceIdsSchema } from "../../../shared/annotation-resources";
import * as schema from "../schema";
import { resolveAnnotationResources } from "./design-library";
import { sketchVideoFrames } from "./batches";
import { audited, truncVal } from "./lib/audit";
import { capabilityNameBySlug } from "./lib/capability";
import { okResponse } from "./lib/parse";
import { annotationOut, annotationOutSchema, commentOut, getRunRow, parsedAnnotationResources, parsedAudioAnchor, reviewSourceBatches, visualAnchorSchema } from "./lib/run";

export const annotationActions = {
  listAnnotations: defineAction({
    readOnly: true,
    description:
      "列出协同批注（可按执行单或项目筛选），按时间正序（回路时间线口径）；含状态与 addressed/resolved 时间戳。",
    request: z.object({
      run_id: z.number().int().positive().optional(),
      project_id: z.number().int().positive().optional(),
    }),
    response: z.object({ annotations: z.array(annotationOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.annotations)
        .where(and(args.run_id ? eq(schema.annotations.runId, args.run_id) : undefined, args.project_id ? eq(schema.annotations.projectId, args.project_id) : undefined))
        .orderBy(asc(schema.annotations.id));
      const nameBySlug = await capabilityNameBySlug(ctx);
      const comments = rows.length ? await db.select().from(schema.annotationComments).where(inArray(schema.annotationComments.annotationId, rows.map((r) => r.id))).orderBy(asc(schema.annotationComments.id)) : [];
      return {
        annotations: rows.map((r) =>
          annotationOut(r, r.skillId ? (nameBySlug.get(r.skillId) ?? null) : null, comments.filter((c) => c.annotationId === r.id).map(commentOut)),
        ),
      };
    },
  }),

  createAnnotation: defineAction({
    description:
      "对已领取、执行中或制作已完成的执行单新建协同批注。可按批次、最终交付、时刻和画面位置定位。画面锚点支持点、划线和矩形，坐标相对画面归一化为 0–1。kind 为 problem 问题 / change 修改 / keep 保留，text 必填。保存前校验着重技能和设计资料。执行中的待处理批注会拦住结单。",
    request: z.object({
      project_id: z.number().int().positive(),
      run_id: z.number().int().positive(),
      batch_id: z.string().nullable().optional(),
      output_label: z.string().default(""),
      address: z.string().default(""),
      anchor: visualAnchorSchema.omit({motion_reference:true}).nullable().optional(),
      motion_source:motionPointerSchema.optional(),
      audio_anchor:audioAnchorSchema.optional(),
      kind: z.enum(["problem", "change", "keep"]),
      text: z.string(),
      prompt: z.string().default(""),
      skill_id: z.string().default(""),
      design_resource_ids: annotationDesignResourceIdsSchema.optional(),
      design_paper_source: annotationPaperPointerSchema.nullable().optional(),
      director_source: directorReferencePointerSchema.nullable().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "annotation",
          action: "新建批注",
          targetType: "annotation",
          targetLabel: args.text.trim().slice(0, 60),
        },
        async () => {
          if (!args.text.trim()) {
            throw new Error("批注内容 text 不能为空");
          }
          const row = await getRunRow(ctx, args.run_id);
          runTitle = row.title;
          if (row.projectId !== args.project_id) {
            throw new Error(
              `执行单「${row.title}」不属于项目 #${args.project_id}，不能在其下建批注`,
            );
          }
          if (!canCreateReviewAnnotation(row.status)) {
            throw new Error(
              `执行单当前状态是「${row.status}」，已领取、执行中或制作已完成的执行单可以新建批注`,
            );
          }
          if (args.anchor && args.audio_anchor) throw new Error("音频批注与画面位置批注必须独立");
          if (args.director_source && args.audio_anchor) throw new Error("导演数据用于画面批注，不适用于音频批注。");
          let address=args.address.trim();
          const batchId = args.batch_id?.trim() ? args.batch_id.trim() : null;
          const batches = batchId === null ? [] : reviewSourceBatches(row);
          const batch = batches.find(item => item.id === batchId);
          if (batchId !== null && !batch) {
            throw new Error(
              `批次 ${batchId} 不存在于执行单「${row.title}」的批次中（已有批次：${batches.map((b) => b.id).join("、") || "无"}）`,
            );
          }
          if (args.anchor) {
            if (!batch || !batch.outputs.some((o) => o.ref === args.anchor?.output_ref && o.label === args.output_label.trim())) {
              throw new Error("画面批注必须指向所选批次中的真实产物（output_ref / output_label）");
            }
            const snapshot = JSON.parse(row.taskPackJson) as { purpose?: string; fps?: number; scenes?: { dur?: number }[] };
            const total = (snapshot.scenes ?? []).reduce((sum, scene) => sum + Math.max(0, scene.dur ?? 0), 0);
            if (args.anchor.frame >= total) {
              const videoEnd = snapshot.purpose === "sketch"
                ? await sketchVideoFrames(ctx, batch, args.anchor.output_ref, snapshot.fps ?? 30) : 0;
              const end = Math.max(total, videoEnd);
              if (args.anchor.frame >= end) throw new Error(`批注帧 ${args.anchor.frame} 超出审片范围（${end} 帧）`);
            }
          }
          if (args.audio_anchor) {
            const sound=args.audio_anchor;
            if (!batch || !/\.(mp4|webm|mov|m4v|ogv)$/i.test(sound.output_ref) ||
                !batch.outputs.some(output=>output.ref===sound.output_ref && output.label===args.output_label.trim()))
              throw new Error("音频批注必须对应所选批次的真实成片");
            const timeline=parseTimeline(row.taskPackJson);
            const report=batch.audio_timeline?.asset_ref===sound.output_ref ? batch.audio_timeline : undefined;
            const isSketch=JSON.parse(row.taskPackJson).purpose==="sketch";
            const extended=isSketch && sound.frame>=timeline.total ? await sketchVideoFrames(ctx,batch,sound.output_ref,timeline.fps) : 0;
            const span=contiguousReviewSpan(timeline,batch,extended);
            if (!span || sound.frame<span.start || sound.frame>=span.end)
              throw new Error("该音频帧超出批次范围或批次覆盖不连续");
            if (sound.kind==="clip") {
              const picked=findAudioClip(report,sound);
              if (!picked || sound.frame!==picked.clip.start_frame)
                throw new Error("音效片段不属于所选批次或起始位置不一致");
            } else if (report) {
              if (sound.frame<report.media_start_frame || sound.frame>=report.media_start_frame+report.media_frames)
                throw new Error("该音频帧超出已登记音轨范围");
            } else {
              const info=await reviewVideoAudioInfo(sound.output_ref);
              if(!info.has_audio || (info.duration_seconds!==null && (sound.frame-span.start)/timeline.fps>=info.duration_seconds))
                throw new Error("这个位置没有可标记的音频");
            }
            address=frameAddress(sound.frame,timeline);
          }
          const db = ctx.db<typeof schema>();
          // 着重技能校验：skill_id 非空时必须是能力中心真实存在的 slug
          const skillId = args.skill_id.trim();
          let skillName = "";
          if (skillId) {
            const [cap] = await db
              .select()
              .from(schema.capabilities)
              .where(eq(schema.capabilities.slug, skillId))
              .limit(1);
            if (!cap) {
              throw new Error(
                `着重技能 skillId「${skillId}」在能力中心不存在，已拒绝保存批注（请从能力中心已登记的 slug 中选）`,
              );
            }
            skillName = cap.name;
          }
          let anchor=args.anchor as z.infer<typeof visualAnchorSchema>|null|undefined;
          if(args.motion_source){
            if(!anchor||args.audio_anchor)throw Error("运动参考需要标记画面位置");
            const {sketch_id,design_revision,shape_id,end_id}=args.motion_source;
            const {sketch}=await readDesignSketch(ctx,args.project_id,sketch_id,design_revision);
            const reference=motionReferences(sketch,sketch_id,design_revision).find(m=>m.shape_id===shape_id&&m.end_id===end_id);
            if(!reference)throw Error("找不到该元素的运动区间，请重新选择");
            anchor={...anchor,motion_reference:reference};
          }
          if(args.design_paper_source&&args.audio_anchor)throw new Error("音频批注请引用音效包；设计稿用于画面批注。");
          const designPaper=args.design_paper_source?await resolveAnnotationPaper(ctx,row.projectId,args.design_paper_source):undefined;
          const directorReference = args.director_source ? await resolveDirectorReference(ctx, row.projectId, args.director_source) : undefined;
          const resources = resolveAnnotationResources(ctx.paths.library, args.design_resource_ids ?? [], [], ctx.paths.data);
          const [ins] = await db
            .insert(schema.annotations)
            .values({
              projectId: args.project_id,
              runId: args.run_id,
              batchId,
              outputLabel: args.output_label.trim(),
              anchorJson: args.audio_anchor || anchor ? JSON.stringify(args.audio_anchor ?? anchor) : "",
              address,
              kind: args.kind,
              text: args.text.trim(),
              prompt: args.prompt.trim(),
              skillId,
              designResourcesJson: JSON.stringify(resources),
              designPaperJson: designPaper?JSON.stringify(designPaper):"",
              directorReferenceJson: directorReference ? JSON.stringify(directorReference) : "",
              status: "open",
              reqVersion: 1,
              handledReqVersion: 0,
            })
            .returning({ id: schema.annotations.id });
          if (!ins) throw new Error("createAnnotation: insert returned no rows");
          ctx.invalidateQueries();
          if (resources.length) ctx.invalidateQueries(["design-resource-usage"]);
          return { id: ins.id, skillName, resourceCount: resources.length };
        },
        (r) => ({
          targetId: r.id,
          detail: `执行单「${runTitle}」；类型 ${args.kind}；状态 open${args.batch_id ? `；批次 ${args.batch_id}` : ""}${args.output_label.trim() ? `；产物 ${truncVal(args.output_label.trim())}` : ""}${args.address.trim() ? `；地址 ${truncVal(args.address.trim())}` : ""}${args.prompt.trim() ? `；带提示词 prompt（${args.prompt.trim().length} 字）` : ""}${args.skill_id.trim() ? `；着重技能 ${args.skill_id.trim()}（${r.skillName}）` : ""}${r.resourceCount ? `；引用 ${r.resourceCount} 个设计资源` : ""}；内容：${truncVal(args.text.trim())}`,
        }),
      ).then(({ id }) => ({ id }));
    },
  }),

  addAnnotationComment: defineAction({
    description: "给批注追加跟进讨论，保留作者与所针对的要求版本。讨论本身不代表完成，也不改变要求；实质改要求使用 updateAnnotationRequirement。",
    request: z.object({ annotation_id: z.number().int().positive(), body: z.string().trim().min(1).max(10000), author: z.string().trim().min(1).max(80).default("用户"), req_version: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "annotation", action: "跟进批注", targetType: "annotation", targetId: args.annotation_id }, async () => {
        const db = ctx.db<typeof schema>();
        const [annotation] = await db.select().from(schema.annotations).where(eq(schema.annotations.id, args.annotation_id));
        if (!annotation) throw new Error("批注不存在");
        const run = await getRunRow(ctx, annotation.runId);
        if (!canEditReviewAnnotation(run.status, annotation.status)) throw new Error("该批注的讨论只读。制作已完成的执行单可以继续跟进待处理批注。");
        if (args.req_version !== annotation.reqVersion) throw new Error(`批注要求已变为 v${annotation.reqVersion}，请刷新后跟进`);
        const [comment] = await db.insert(schema.annotationComments).values({ annotationId: annotation.id, author: args.author, body: args.body, reqVersion: annotation.reqVersion, kind: "note" }).returning({ id: schema.annotationComments.id });
        if (!comment) throw new Error("保存跟进失败");
        ctx.invalidateQueries();
        return { id: comment.id };
      }, () => ({ detail: `批注 #${args.annotation_id} · 要求 v${args.req_version} · ${args.author}（${args.body.length} 字）` }));
    },
  }),

  updateAnnotationRequirement: defineAction({
    description:
      "修改协同批注要求。已领取或执行中的执行单可以修改要求，制作已完成的执行单可以修改待处理批注。可修改文字、技能、资料或 design_paper_source。省略设计稿字段保留原引用，传 null 移除。须有实际变化。省略设计资源字段保留原引用，传空数组移除全部引用。director_source 省略保留导演数据引用，传 null 移除，指定新来源时按当前已保存的影棚修订号生成快照。保存后递增 req_version、设为 open 并保留历史。非空技能与新引用须存在。",
    request: z.object({
      id: z.number().int().positive(),
      text: z.string().optional(),
      prompt: z.string().optional(),
      skill_id: z.string().optional(),
      design_resource_ids: annotationDesignResourceIdsSchema.optional(),
      design_paper_source: annotationPaperPointerSchema.nullable().optional(),
      director_source: directorReferencePointerSchema.nullable().optional(),
      expected_req_version: z.number().int().positive().optional(),
    }),
    response: z.object({ id: z.number(), req_version: z.number() }),
    async handler(ctx, args) {
      let annText = "";
      let oldVersion = 0;
      let newVersion = 0;
      let changedFields: string[] = [];
      return audited(
        ctx,
        {
          module: "annotation",
          action: "修改批注要求",
          targetType: "annotation",
          targetId: args.id,
        },
        async () => {
          const db = ctx.db<typeof schema>();
          const [ann] = await db
            .select()
            .from(schema.annotations)
            .where(eq(schema.annotations.id, args.id))
            .limit(1);
          if (!ann) throw new Error(`批注 #${args.id} 不存在`);
          if (args.expected_req_version !== undefined && args.expected_req_version !== ann.reqVersion) throw new Error(`批注要求已变为 v${ann.reqVersion}，请刷新后再修改`);
          annText = ann.text;
          oldVersion = ann.reqVersion;
          const run = await getRunRow(ctx, ann.runId);
          if (!canEditReviewAnnotation(run.status, ann.status)) {
            throw new Error(
              "该批注的要求只读。制作已完成的执行单可以修改待处理批注。",
            );
          }
          const newText =
            args.text !== undefined ? args.text.trim() : ann.text;
          if (args.text !== undefined && !newText) {
            throw new Error("批注内容 text 不能为空");
          }
          const newPrompt =
            args.prompt !== undefined ? args.prompt.trim() : ann.prompt;
          const newSkillId =
            args.skill_id !== undefined ? args.skill_id.trim() : ann.skillId;
          const previousResources = parsedAnnotationResources(ann.designResourcesJson);
          const newResources = args.design_resource_ids === undefined
            ? previousResources
            : resolveAnnotationResources(ctx.paths.library, args.design_resource_ids, previousResources, ctx.paths.data);
          const previousPaper=parsedAnnotationPaper(ann.designPaperJson);
          const keepPaper=args.design_paper_source===undefined||(
            !!previousPaper&&JSON.stringify(paperPointer(previousPaper))===JSON.stringify(args.design_paper_source));
          if(!keepPaper&&args.design_paper_source&&parsedAudioAnchor(ann.anchorJson))throw new Error("音频批注请引用音效包。");
          const nextPaper=keepPaper?previousPaper:args.design_paper_source?
            await resolveAnnotationPaper(ctx,run.projectId,args.design_paper_source):undefined;
          const paperChanged=JSON.stringify(previousPaper)!==JSON.stringify(nextPaper);
          const previousDirector = parsedDirectorReference(ann.directorReferenceJson);
          const keepDirector = args.director_source === undefined ||
            (previousDirector && args.director_source && sameDirectorSource(previousDirector, args.director_source));
          if (!keepDirector && args.director_source && parsedAudioAnchor(ann.anchorJson)) throw new Error("导演数据用于画面批注，不适用于音频批注。");
          const nextDirector = keepDirector ? previousDirector : args.director_source
            ? await resolveDirectorReference(ctx, run.projectId, args.director_source) : undefined;
          const directorChanged = JSON.stringify(previousDirector) !== JSON.stringify(nextDirector);
          const previousIds = new Set(previousResources.map(item => item.id));
          changedFields = [];
          if (paperChanged) changedFields.push("design_paper_source");
          if (directorChanged) changedFields.push("director_source");
          if (newText !== ann.text) changedFields.push("text");
          if (newPrompt !== ann.prompt) changedFields.push("prompt");
          if (newSkillId !== ann.skillId) changedFields.push("skill_id");
          if (previousIds.size !== newResources.length || newResources.some(item => !previousIds.has(item.id))) {
            changedFields.push("design_resource_ids");
          }
          if (changedFields.length === 0) {
            throw new Error(
              `修改被拒：批注 #${args.id} 没有实际变化，未递增要求版本（当前 v${ann.reqVersion}）`,
            );
          }
          if (newSkillId) {
            const [cap] = await db
              .select()
              .from(schema.capabilities)
              .where(eq(schema.capabilities.slug, newSkillId))
              .limit(1);
            if (!cap) {
              throw new Error(
                `着重技能 skillId「${newSkillId}」在能力中心不存在，已拒绝修改批注要求（请从能力中心已登记的 slug 中选）`,
              );
            }
          }
          newVersion = ann.reqVersion + 1;
          db.transaction(tx => {
            const updated = tx.update(schema.annotations)
              .set({
                text: newText,
                prompt: newPrompt,
                skillId: newSkillId,
                designResourcesJson: changedFields.includes("design_resource_ids") ? JSON.stringify(newResources) : ann.designResourcesJson,
                designPaperJson: paperChanged ? nextPaper?JSON.stringify(nextPaper):"" : ann.designPaperJson,
                directorReferenceJson: directorChanged ? nextDirector ? JSON.stringify(nextDirector) : "" : ann.directorReferenceJson,
                reqVersion: newVersion,
                status: "open",
                addressedAt: null,
                resolvedAt: null,
              })
              .where(and(eq(schema.annotations.id, args.id), eq(schema.annotations.reqVersion, ann.reqVersion)))
              .returning({ id: schema.annotations.id }).get();
            if (!updated) throw new Error("批注已有新版本，请刷新后再修改");
            tx.insert(schema.annotationComments).values({
              annotationId: ann.id, author: "系统", body: `${ann.text}${ann.prompt ? `\n\n修改指令：${ann.prompt}` : ""}`,
              kind: "previous_requirement", reqVersion: ann.reqVersion, designResourcesJson: ann.designResourcesJson, designPaperJson: ann.designPaperJson,
              directorReferenceJson: ann.directorReferenceJson,
            }).run();
          });
          ctx.invalidateQueries();
          // 历史要求保留原引用，因此新增当前版本有引用时才改变计数。
          if (newResources.length) ctx.invalidateQueries(["design-resource-usage"]);
          return { id: args.id, req_version: newVersion };
        },
        () => ({
          targetLabel: annText.slice(0, 60),
          detail: `要求版本：v${oldVersion} → v${newVersion}；变更字段：${changedFields.join("、")}；状态回退 open（清 addressedAt/resolvedAt，旧版本处理/确认不算数）`,
        }),
      );
    },
  }),

  setAnnotationStatus: defineAction({
    description:
      "人工确认批注状态：action=resolve 把 addressed（已重渲）批注标为 resolved（确认已解决，记 resolvedAt，并把 handled_req_version 盖为当前 req_version——确认针对的是当前要求版本）；action=reopen 把 resolved 批注重新打开为 open（重渲没修好时用，清 resolvedAt/addressedAt，重新拦住完成）。其余流转拒绝并点名当前状态。",
    request: z.object({
      id: z.number().int().positive(),
      action: z.enum(["resolve", "reopen"]),
      expected_req_version: z.number().int().positive().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let annText = "";
      return audited(
        ctx,
        {
          module: "annotation",
          action: args.action === "resolve" ? "确认批注已解决" : "重新打开批注",
          targetType: "annotation",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [ann] = await db
            .select()
            .from(schema.annotations)
            .where(eq(schema.annotations.id, args.id))
            .limit(1);
          if (!ann) throw new Error(`批注 #${args.id} 不存在`);
          annText = ann.text;
          if (args.action === "reopen") {
            const run = await getRunRow(ctx, ann.runId);
            if (run.status === "done" || run.status === "failed") throw new Error("终态执行单的批注不能重新打开，请创建新执行单继续修改；历史确认保持只读");
          }
          if (args.expected_req_version !== undefined && args.expected_req_version !== ann.reqVersion) throw new Error(`批注要求已变为 v${ann.reqVersion}，旧版本确认无效，请刷新后重看画面`);
          if (args.action === "resolve" && ann.handledReqVersion !== ann.reqVersion) throw new Error("当前要求尚未被处理，不能用旧版本的回应确认解决");
          if (args.action === "resolve") {
            if (ann.status !== "addressed") {
              throw new Error(
                `批注 #${args.id} 当前状态是「${ann.status}」，只有已重渲（addressed）的批注可以确认解决；open 的要先由 AI 追加批次回应`,
              );
            }
            await db
              .update(schema.annotations)
              .set({
                status: "resolved",
                resolvedAt: new Date(),
                handledReqVersion: ann.reqVersion,
              })
              .where(eq(schema.annotations.id, args.id));
          } else {
            if (ann.status !== "resolved") {
              throw new Error(
                `批注 #${args.id} 当前状态是「${ann.status}」，只有已确认解决（resolved）的批注可以重新打开`,
              );
            }
            await db
              .update(schema.annotations)
              .set({ status: "open", resolvedAt: null, addressedAt: null })
              .where(eq(schema.annotations.id, args.id));
          }
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({
          targetLabel: annText.slice(0, 60),
          detail:
            args.action === "resolve"
              ? "状态：addressed → resolved（人工确认重渲已解决）"
              : "状态：resolved → open（重渲未修好，重新打开待 AI 处理）",
        }),
      );
    },
  }),
} satisfies ActionsModule;
