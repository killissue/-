import { getReverseClip, reverseVideoDir } from "../reverse-video";
import { readPerformanceHandoff } from "../../../shared/performance-handoff";
// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { asc, eq } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { findGuide } from "../guides";
import { parseAssetRef } from "../../../shared/route-decision";
import { designResourceRecords } from "./design-library";
import * as schema from "../schema";
import { audited, diffSummary, logOp } from "./lib/audit";
import { recordPickerUse } from "./lib/picker-stats";
import { okResponse } from "./lib/parse";
import { parseGuideIds } from "./lib/project";
import { ensureSceneSlugs, layerMomentNames, MARK_NAME_RE, parseCarry, parseCues, parseFormats, parseLayers, parseMarks, sceneInput, sceneDraftRevision, sceneOut, sceneOutSchema, SLUG_RE } from "./lib/scene";
import { carryWithSceneTransitions, parseSceneTransitions } from "./lib/scene-transitions";
import { loadStyleNodes } from "./lib/style-tree";
import { readDiffusion } from "../../../shared/creative-chain";

function resolveGuideOrResourceId(raw: string, library: string, dataDir?: string): string | null {
  const parsed = parseAssetRef(raw);
  if (parsed.kind === "guide") {
    return findGuide(parsed.id) ? parsed.id : null;
  }
  if (parsed.kind === "resource") {
    const exists = designResourceRecords(library, undefined, dataDir).some((r) => r.id === parsed.id);
    return exists ? parsed.canonical : null;
  }
  if (parsed.kind === "bare") {
    if (findGuide(parsed.id)) return parsed.id;
    const exists = designResourceRecords(library, undefined, dataDir).some((r) => r.id === parsed.id);
    return exists ? `resource:${parsed.id}` : null;
  }
  return null;
}

export const sceneActions = {
  listScenes: defineAction({
    readOnly: true,
    description:
      "列出某项目的全部视觉规划场景卡（含图层/标记/声音 cue 与派生地址、时刻清单），按排序返回；旧场景自动补齐稳定地址 id。同时返回项目 fps。",
    request: z.object({ project_id: z.number().int().positive(), read_only:z.boolean().optional() }),
    response: z.object({
      fps: z.number(),
      formats: z.array(z.string()),
      scenes: z.array(sceneOutSchema),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [p] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.project_id))
        .limit(1);
      const fps = p?.fps ?? 30;
      const formats = p ? parseFormats(p.formatsJson) : ["wide", "vertical"];
      const rows = args.read_only
        ? await db.select().from(schema.scenes).where(eq(schema.scenes.projectId,args.project_id))
          .orderBy(asc(schema.scenes.sortOrder),asc(schema.scenes.id))
        : await ensureSceneSlugs(ctx, args.project_id);
      return { fps, formats, scenes: rows.map((r) => sceneOut(r, fps, formats, ctx.paths.library, ctx.paths.data)) };
    },
  }),

  setProjectFormats: defineAction({
    description:
      "设置项目级格式列表（如 wide 横屏 / vertical 竖屏，至少一项、名称唯一）：场景事件按格式逐个计算再保守合并。",
    request: z.object({
      project_id: z.number().int().positive(),
      formats: z.array(z.string()).min(1).max(8),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let detail = "";
      return audited(
        ctx,
        {
          module: "project",
          action: "设置格式列表",
          targetType: "project",
          targetId: args.project_id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const formats = args.formats.map((f) => f.trim());
          for (const f of formats) {
            if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(f)) {
              throw new Error(
                `格式名「${f}」须以英文字母开头，只含字母、数字、下划线与连字符（如 wide、vertical）`,
              );
            }
          }
          if (new Set(formats).size !== formats.length) {
            throw new Error("格式名不能重复");
          }
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, args.project_id))
            .limit(1);
          await db
            .update(schema.projects)
            .set({ formatsJson: JSON.stringify(formats), updatedAt: new Date() })
            .where(eq(schema.projects.id, args.project_id));
          detail = `格式列表：${old ? parseFormats(old.formatsJson).join("、") : "—"} → ${formats.join("、")}`;
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ detail }),
      );
    },
  }),

  setProjectFps: defineAction({
    description: "设置编辑帧率（1–120），不是出片帧率。已有场景时，需明确确认按新帧率重新解释帧号。",
    request: z.object({
      project_id: z.number().int().positive(),
      fps: z.number().int().min(1).max(120),
      reinterpret_existing: z.literal(true).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let detail = "";
      return audited(
        ctx,
        {
          module: "project",
          action: "设置帧率",
          targetType: "project",
          targetId: args.project_id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, args.project_id))
            .limit(1);
          if (!old) throw new Error("项目不存在");
          if (old.fps === args.fps) return { ok: true as const };
          if (!args.reinterpret_existing) {
            const [scene] = await db.select({ id: schema.scenes.id }).from(schema.scenes).where(eq(schema.scenes.projectId, args.project_id)).limit(1);
            if (scene) throw new Error("已有场景。更改编辑帧率会改变现有场景秒数；若只想出片，请用审片页的出片规格");
          }
          await db
            .update(schema.projects)
            .set({ fps: args.fps, updatedAt: new Date() })
            .where(eq(schema.projects.id, args.project_id));
          detail = `帧率 fps：${old?.fps ?? "—"} → ${args.fps}`;
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ detail }),
      );
    },
  }),

  upsertScene: defineAction({
    description:
      "新增或更新一张场景规划卡。新建须传 project_id 和非空表达意图 intent。标题留空自动生成「场景 N」，地址 slug 留空自动生成项目内唯一的 scene-序号。更新须传 project_id、场景数字 id 和改动字段，省略保留，明确传空清除可清项。支持时长帧 dur_frames、语义树风格 style_ref（候选见扩散 style_options，不填回执提示项目风格供继承）、图层、时刻标记、声音 cue、指南库中的 guide_ids 和衔接 carry（接入、留给下一场、静止帧数）。未知顶层字段会被拒绝。",
    request: sceneInput,
    response: z.object({ id: z.number(),
      style_ref: z.string().optional(), style_name: z.string().optional(),
      project_style: z.object({ ref: z.string(), name: z.string(), note: z.string() }).optional() }),
    async handler(ctx, input) {
      let logDetail = "";
      const guideDeltaBox: {
        v: { added: string[]; removed: string[] } | null;
      } = { v: null };
      const result = await audited(
        ctx,
        {
          module: "scene",
          action: input.id ? "更新场景" : "新建场景",
          targetType: "scene",
          targetId: input.id ?? null,
          targetLabel: input.title?.trim() || "（自动命名场景）",
        },
        async () => {
      const db = ctx.db<typeof schema>();
      const siblings = await db.select().from(schema.scenes).where(eq(schema.scenes.projectId, input.project_id));
      const existing = siblings.find(scene => scene.id === input.id);
      if (input.id && !existing) throw new Error("场景不存在或不属于该项目");
      if(input.expected_scene_revision!==undefined&&(!existing||sceneDraftRevision(existing)!==input.expected_scene_revision))
        throw new Error("分镜已有变化，请重新读取后再保存");
      const args = {
        id: input.id, project_id: input.project_id,
        title: input.title ?? existing?.title ?? "",
        slug: input.slug ?? existing?.slug ?? "",
        dur_frames: input.dur_frames ?? existing?.durFrames ?? 0,
        intent: input.intent ?? existing?.intent ?? "",
        style: input.style ?? existing?.style ?? "",
        style_ref: input.style_ref ?? existing?.styleRef ?? "",
        camera: input.camera ?? existing?.camera ?? "",
        motion: input.motion ?? existing?.motion ?? "",
        material: input.material ?? existing?.material ?? "",
        sound: input.sound ?? existing?.sound ?? "",
        keep: input.keep ?? existing?.keep ?? "",
        avoid: input.avoid ?? existing?.avoid ?? "",
        layers: input.layers ?? (existing ? parseLayers(existing.layersJson) : []),
        marks: input.marks ?? (existing ? parseMarks(existing.marksJson) : []),
        cues: input.cues ?? (existing ? parseCues(existing.cuesJson) : []),
        guide_ids: input.guide_ids ?? (existing ? parseGuideIds(existing.guidesJson) : []),
        carry: { ...parseCarry(existing?.carryJson), ...input.carry },
      };
      let slug = args.slug.trim();
      // 新建场景的标题与地址 slug 留空时在下方自动生成；
      // 编辑既有场景仍要求标题非空（与此前口径一致）。
      if (args.id && !args.title.trim()) throw new Error("场景标题不能为空");
      if (!args.id && !args.intent.trim()) {
        throw new Error(
          "新建场景必须填写表达意图（intent）。标题、地址 slug 和时长等可建后再补",
        );
      }
      if (slug && !SLUG_RE.test(slug)) {
        throw new Error(
          "场景地址须以英文字母开头，只含字母、数字、下划线与连字符（如 hook、scene-2）",
        );
      }
      // 图层 id / 标记名 / cue id 在场景内唯一；标记名不得与派生时刻名冲突
      const layerIds = args.layers.map((l) => l.id);
      if (new Set(layerIds).size !== layerIds.length) {
        throw new Error("同一场景内图层 id 不能重复");
      }
      const derived = new Set(
        args.layers.flatMap((l) => layerMomentNames(l)),
      );
      const markNames = args.marks.map((m) => m.name);
      if (new Set(markNames).size !== markNames.length) {
        throw new Error("同一场景内标记名不能重复");
      }
      for (const name of markNames) {
        if (!MARK_NAME_RE.test(name)) {
          throw new Error(`标记名「${name}」须以英文字母开头，只含字母、数字、下划线与连字符`);
        }
        if (derived.has(name)) {
          throw new Error(`标记名「${name}」与图层派生时刻名冲突，请换名`);
        }
      }
      const cueIds = args.cues.map((c) => c.id);
      if (new Set(cueIds).size !== cueIds.length) {
        throw new Error("同一场景内声音 cue id 不能重复");
      }
      // 参考指南或设计资料 id 必须在指南库或设计资料库索引内（统一存为指南 id 或 resource:<id>，去重保序）
      const guideIds: string[] = [];
      for (const gid of args.guide_ids) {
        let normalized = gid;
        if (input.guide_ids !== undefined) {
          const resolved = resolveGuideOrResourceId(gid, ctx.paths.library, ctx.paths.data);
          if (!resolved) {
            throw new Error(`指南库与设计资料库中均没有 id「${gid}」（可用 resources --id <id> 查询设计资料）`);
          }
          normalized = resolved;
        }
        if (!guideIds.includes(normalized)) guideIds.push(normalized);
      }
      // 标记载荷的着重技能 skillId 必须引用能力中心真实存在的 slug（悬空拒绝并点名到标记）
      for (const m of input.marks ?? []) {
        const sid = (m.skillId ?? "").trim();
        if (!sid) continue;
        const [cap] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, sid))
          .limit(1);
        if (!cap) {
          throw new Error(
            `标记「${m.name}」的着重技能 skillId「${sid}」在能力中心不存在，已拒绝保存场景（请从已登记的 slug 中选）`,
          );
        }
      }

      // 新建且未填地址 id：自动生成 scene-序号（避开同项目已占用），保证唯一
      if (!slug && !args.id) {
        const usedSlugs = new Set(
          siblings.map((s) => s.slug).filter((x) => x !== ""),
        );
        let n = siblings.length + 1;
        while (usedSlugs.has(`scene-${n}`)) n += 1;
        slug = `scene-${n}`;
      }
      const performance = args.carry.performance_handoff ?? parseCarry(existing?.carryJson).performance_handoff;
      const { in: carryIn, out, hold_frames } = args.carry;
      const reverseSource = args.carry.reverse_source ?? parseCarry(existing?.carryJson).reverse_source;
      if (input.carry?.reverse_source) {
        const source = input.carry.reverse_source;
        const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id,input.project_id)).limit(1);
        const clip = project?.projectMode==="reverse"
          ? await getReverseClip(reverseVideoDir(ctx.paths.data,input.project_id,+project.createdAt),source.id) : null;
        if (!clip || source.end > clip.duration) throw new Error("片段须来自本逆向工程的参考视频，并落在视频时长内");
      }
      const carry = { in: carryIn, out, hold_frames, ...(performance ? { performance_handoff: true } : {}),
        ...(reverseSource && {reverse_source:reverseSource}) };
      if (performance && !readPerformanceHandoff(args.intent, args.motion, out)) {
        throw new Error("表演交接须填写 intent（观众读出什么）、motion（靠什么动作看出来，各最多 500 字）、carry.out（留给下一镜什么）。最后一镜可填收束画面。");
      }
      const title = args.title.trim() || `场景 ${siblings.length + 1}`;
      const clash = siblings.find(
        (s) => s.slug === slug && slug !== "" && s.id !== args.id,
      );
      if (clash) {
        throw new Error(`场景地址「${slug}」已被同项目其他场景占用`);
      }

      const previousMarks = new Map(parseMarks(existing?.marksJson ?? "[]").map(mark => [mark.name,mark]));
      const [sourceProject] = reverseSource && input.marks !== undefined
        ? await db.select({fps:schema.projects.fps}).from(schema.projects).where(eq(schema.projects.id,input.project_id)).limit(1) : [];
      const normalizedMarks = args.marks.map((m) => {
        const old=previousMarks.get(m.name);
        // Editing a caption or changing project FPS cannot move a saved media reference.
        // If the mark itself moved, derive a new position unless explicitly pointed at a source time.
        const anchor=reverseSource ? (() => {
          const explicit=input.marks !== undefined && m.source_mark?.basis === "media" ? m.source_mark : undefined;
          const historic=old?.frame===m.frame ? old.source_mark : undefined;
          const inferred=reverseSource.start+m.frame/(sourceProject?.fps ?? 30);
          const selected=explicit ?? historic ?? (input.marks!==undefined && m.frame>=0 && inferred<reverseSource.end
            ? {id:reverseSource.id,second:inferred,basis:"timeline" as const} : undefined);
          if (selected && (selected.id!==reverseSource.id || selected.second<reverseSource.start || selected.second>=reverseSource.end)) {
            if (explicit || historic) throw new Error(`标记「${m.name}」的原片时间不在参考片段内，请重新定位`);
            return undefined;
          }
          return selected;
        })() : undefined;
        if (!reverseSource && m.source_mark) throw new Error("只有参考片段才能记录原片标记");
        return {
        name: m.name,
        frame: m.frame,
        note: m.note,
        prompt: (m.prompt ?? "").trim(),
        skillId: (m.skillId ?? "").trim(),
        ...(anchor && {source_mark:anchor}),
      }; });
      // 风格 ref 校验同扩散格：必须是已挂语义树的风格单元，假 ref 拒绝并指路候选。
      const styleNodes = (() => { try { return loadStyleNodes(ctx); } catch { return []; } })();
      if (args.style_ref && !styleNodes.some((node) => node.ref === args.style_ref))
        throw new Error("style_ref 不是已挂语义树的风格单元：" + args.style_ref + "（候选见 getProjectDiffusion 的 style_options）");
      const [styleProject] = await db.select({ diffusionJson: schema.projects.diffusionJson })
        .from(schema.projects).where(eq(schema.projects.id, input.project_id)).limit(1);
      const projectStyleRef = (() => { try { return readDiffusion(styleProject?.diffusionJson ?? "")?.fields.style?.ref; } catch { return undefined; } })();
      const projectStyleNode = projectStyleRef ? styleNodes.find((node) => node.ref === projectStyleRef) : undefined;
      const styleReceipt = {
        ...(args.style_ref ? { style_ref: args.style_ref, style_name: styleNodes.find((n) => n.ref === args.style_ref)?.name } : {}),
        ...(!args.style_ref && projectStyleNode ? { project_style: { ref: projectStyleNode.ref, name: projectStyleNode.name,
          note: "本场未填 style_ref；传此 ref 继承项目风格，传不同 ref 单场覆盖，候选见扩散 style_options" } } : {}),
      };
      const values = {
        projectId: args.project_id,
        title,
        slug,
        durFrames: args.dur_frames,
        intent: args.intent,
        style: args.style,
        styleRef: args.style_ref,
        camera: args.camera,
        motion: args.motion,
        material: args.material,
        sound: args.sound,
        keep: args.keep,
        avoid: args.avoid,
        layersJson: input.layers === undefined && existing ? existing.layersJson : JSON.stringify(args.layers),
        marksJson: input.marks === undefined && existing ? existing.marksJson : JSON.stringify(normalizedMarks),
        cuesJson: input.cues === undefined && existing ? existing.cuesJson : JSON.stringify(args.cues),
        guidesJson: input.guide_ids === undefined && existing ? existing.guidesJson : JSON.stringify(guideIds),
        carryJson: JSON.stringify(carry),
      };
      // 日志详情：与旧场景做字段级 diff（新建则记计数摘要）；指南挂载变化另行单独成条
      {
        const counts = `图层 ${args.layers.length} 个、标记 ${args.marks.length} 个、cue ${args.cues.length} 个、指南 ${guideIds.length} 篇`;
        if (args.id) {
          const [oldRow] = await db
            .select()
            .from(schema.scenes)
            .where(eq(schema.scenes.id, args.id))
            .limit(1);
          if (oldRow) {
            const d = diffSummary(
              {
                title: oldRow.title, slug: oldRow.slug, dur: oldRow.durFrames,
                intent: oldRow.intent, style: oldRow.style, camera: oldRow.camera,
                motion: oldRow.motion, material: oldRow.material, sound: oldRow.sound,
                keep: oldRow.keep, avoid: oldRow.avoid,
              },
              {
                title, slug, dur: args.dur_frames,
                intent: args.intent, style: args.style, camera: args.camera,
                motion: args.motion, material: args.material, sound: args.sound,
                keep: args.keep, avoid: args.avoid,
              },
              [
                ["title", "标题"], ["slug", "地址"], ["dur", "时长帧"],
                ["intent", "意图"], ["style", "风格"], ["camera", "运镜"],
                ["motion", "运动"], ["material", "材质"], ["sound", "声音"],
                ["keep", "保留"], ["avoid", "避免"],
              ],
            );
            const oldGuides = parseGuideIds(oldRow.guidesJson);
            const added = guideIds.filter((g) => !oldGuides.includes(g));
            const removed = oldGuides.filter((g) => !guideIds.includes(g));
            if (added.length > 0 || removed.length > 0) {
              guideDeltaBox.v = { added, removed };
            }
            const structParts = [
              oldRow.layersJson !== values.layersJson ? "图层有变更" : "",
              oldRow.marksJson !== values.marksJson ? "标记有变更" : "",
              oldRow.cuesJson !== values.cuesJson ? "cue 有变更" : "",
              input.carry !== undefined && JSON.stringify(parseCarry(oldRow.carryJson)) !== JSON.stringify(carry) ? "衔接有变更" : "",
            ].filter(Boolean);
            logDetail =
              [d, ...structParts, counts].filter(Boolean).join("；") || "无变化";
          } else {
            logDetail = counts;
          }
        } else {
          logDetail = `新建场景；${counts}`;
          if (guideIds.length > 0) guideDeltaBox.v = { added: guideIds, removed: [] };
        }
      }
      if (args.id) {
        const id = args.id;
        db.transaction(tx => {
          const previous = tx.select().from(schema.scenes).where(eq(schema.scenes.id, id)).get();
          if (previous?.projectId !== args.project_id) throw new Error("场景不存在或不属于该项目");
          if (JSON.stringify(previous) !== JSON.stringify(existing)) throw new Error("场景已变化，请刷新后保存");
          const old = new Set(parseGuideIds(previous.guidesJson));
          tx.update(schema.scenes).set({ ...values, carryJson: input.carry === undefined
            ? previous.carryJson : carryWithSceneTransitions(carry, parseSceneTransitions(previous.carryJson)),
            updatedAt: new Date() }).where(eq(schema.scenes.id, id)).run();
          recordPickerUse(tx, "guide", guideIds.filter(guide => !old.has(guide)));
        });
        ctx.invalidateQueries();
        return { id: args.id, ...styleReceipt };
      }
      const row = db.transaction(tx => {
        const inserted = tx.insert(schema.scenes).values({ ...values, sortOrder: siblings.length }).returning({ id: schema.scenes.id }).get();
        if (!inserted) throw new Error("upsertScene: insert returned no rows");
        recordPickerUse(tx, "guide", guideIds);
        return inserted;
      });
      ctx.invalidateQueries();
      return { id: row.id, ...styleReceipt };
        },
        (r) => ({ targetId: r.id, detail: logDetail }),
      );
      // 指南挂载变化单独记一条（模块=指南），便于按模块筛选定位
      const gd = guideDeltaBox.v;
      if (gd && (gd.added.length > 0 || gd.removed.length > 0)) {
        const parts: string[] = [];
        if (gd.added.length > 0) {
          parts.push(`挂载：${gd.added.join("、")}`);
        }
        if (gd.removed.length > 0) {
          parts.push(`移除：${gd.removed.join("、")}`);
        }
        await logOp(
          ctx,
          {
            module: "guide",
            action: "变更场景指南挂载",
            targetType: "scene",
            targetId: result.id,
            targetLabel: input.title?.trim() || undefined,
            detail: parts.join("；"),
          },
          "success",
        );
      }
      return result;
    },
  }),

  deleteScene: defineAction({
    description: "删除一张场景规划卡。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "scene",
          action: "删除场景",
          targetType: "scene",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.scenes)
            .where(eq(schema.scenes.id, args.id))
            .limit(1);
          label = old ? `${old.title}（${old.slug}）` : "";
          const siblings = old ? await db.select().from(schema.scenes).where(eq(schema.scenes.projectId, old.projectId)) : [];
          const clearTransitions = siblings.flatMap(scene => {
            const transitions = parseSceneTransitions(scene.carryJson);
            if (!transitions.some(item => item.to_scene_id === args.id)) return [];
            return [db.update(schema.scenes).set({ carryJson: carryWithSceneTransitions(parseCarry(scene.carryJson),
              transitions.filter(item => item.to_scene_id !== args.id)) }).where(eq(schema.scenes.id, scene.id))];
          });
          await db.batch([
            ...clearTransitions,
            db
              .delete(schema.comparisonScenes)
              .where(eq(schema.comparisonScenes.sceneId, args.id)),
            db.delete(schema.scenes).where(eq(schema.scenes.id, args.id)),
          ]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;

const sceneGuideRequest = z.object({ project_id: z.number().int().positive(), scene_id: z.number().int().positive(), guide_id: z.string().min(1) });

function changeSceneGuide(ctx: Ctx, { project_id, scene_id, guide_id }: z.infer<typeof sceneGuideRequest>, attach: boolean) {
  const action = attach ? "挂载场景指南" : "取消挂载场景指南";
  return audited(ctx, { module: "guide", action, targetType: "scene", targetId: scene_id, detail: guide_id }, async () => {
    let targetId = guide_id;
    if (attach) {
      const resolved = resolveGuideOrResourceId(guide_id, ctx.paths.library, ctx.paths.data);
      if (!resolved) throw new Error(`该指南或设计资料「${guide_id}」不在目录中（可用 resources --id <id> 查询设计资料）`);
      targetId = resolved;
    } else {
      const parsed = parseAssetRef(guide_id);
      if (parsed.kind === "bare") {
        // Detach accepts either bare resource ID or canonical resource:<id>
        targetId = guide_id;
      }
    }
    const changed = ctx.db<typeof schema>().transaction(tx => {
      const scene = tx.select({ projectId: schema.scenes.projectId, guides: schema.scenes.guidesJson })
        .from(schema.scenes).where(eq(schema.scenes.id, scene_id)).get();
      if (!scene || scene.projectId !== project_id) throw new Error("场景不存在或不属于当前项目");
      const ids = parseGuideIds(scene.guides);
      const detachCandidates = attach ? [targetId] : [targetId, `resource:${targetId}`];
      const hasTarget = detachCandidates.some(candidate => ids.includes(candidate));
      if (hasTarget === attach) return false;
      const next = attach ? [...ids, targetId] : ids.filter(id => !detachCandidates.includes(id));
      tx.update(schema.scenes).set({ guidesJson: JSON.stringify(next), updatedAt: new Date() })
        .where(eq(schema.scenes.id, scene_id)).run();
      if (attach) recordPickerUse(tx, "guide", [targetId]);
      return true;
    });
    if (changed) ctx.invalidateQueries();
    return { ok: true as const };
  });
}

export const sceneGuideActions = {
  attachSceneGuide: defineAction({
    description: "将目录中的一篇指南挂载到当前项目的指定场景，重复挂载不重复计数。",
    request: sceneGuideRequest,
    response: okResponse,
    handler(ctx, args) {
      return changeSceneGuide(ctx, args, true);
    },
  }),
  detachSceneGuide: defineAction({
    description: "取消当前项目指定场景的一篇指南挂载。",
    request: sceneGuideRequest,
    response: okResponse,
    handler(ctx, args) {
      return changeSceneGuide(ctx, args, false);
    },
  }),
} satisfies ActionsModule;
