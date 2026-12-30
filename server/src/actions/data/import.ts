import {semanticRegistrySchema,emptySemanticRegistry,semanticRegistryKey} from "../../../../shared/semantic-categories";
import { chainRecord, diffusionState } from "../../../../shared/creative-chain";
import { boardSchema } from "../../../../shared/collaboration";
import { imaginationState } from "../../../../shared/project-imagination";
import { capabilityContractsSchema } from "../../../../shared/capability-match";
import { creativePathBoardSchema, creativePathOutputsSchema } from "../../../../shared/creative-path-brief";
import { directorNoteSchema, directorReferenceSchema } from "../../../../shared/director-reference";
import { annotationPaperSchema } from "../../../../shared/annotation-paper";
import { sourceMarkSchema } from "../../../../shared/reverse-engineering";
import { projectStageStyleRecordSchema, styleStageSchema } from "../../../../shared/stage-style";
import { customTransitionsSchema, transitionRegistryKey, transitionStatsKey, transitionStatsSchema } from "../../../../shared/script-transitions";
import { audioAnchorSchema } from "../../../../shared/review-audio";
// 由 server/src/actions.ts 原样迁出（拆分第 8 组，2026-11-22），逻辑未改。
import { asc, sql } from "drizzle-orm";
import { type BatchItem } from "drizzle-orm/batch";
import { defineAction, z } from "../../../../runtime/actions";
import { annotationDesignResourcesSchema } from "../../../../shared/annotation-resources";
import { normalizeProjectPalette } from "../../../../shared/project-palette";
import { parseBackup } from "../../../../shared/backup-format";
import { runStepsSchema } from "../../../../shared/execution";
import { lciEventSchema } from "../../../../shared/lci-event.mjs";
import { preferencesSchema, storedPreferences } from "../../../../shared/preferences";
import { filmTypeSchema } from "../../../../shared/film-types";
import { scriptStyleSchema } from "../../../../shared/script-styles";
import { textNoteBackupSchema } from "../../../../shared/text-review";
import { designBackupSchema } from "../../design-space";
import { loadVendoredIndex } from "../../design-registry";
import { findGuide } from "../../guides";
import { parseAssetRef } from "../../../../shared/route-decision";
import { designResourceRecords } from "../design-library";
import { lciStoredEvent } from "../../lci";
import * as schema from "../../schema";
import { BACKUP_RECORD_KEYS, BACKUP_RECORD_TABLES } from "../lib/backup-tables";
import { audited, pruneLogs } from "../lib/audit";
import { libraryFavoritesBackupSchema, libraryFavoritesKey } from "../library-favorites";
import { hashRecipeJsonString } from "../lib/hash";
import { designSystemsDir } from "../lib/design-unit-lookup";
import { normalizeTriggers, okResponse } from "../lib/parse";
import { deletePickerStats, pickerStatsSchema, restorePickerStats } from "../lib/picker-stats";
import { parseRunBatches, restoredRunTitle, storedRunBatch, visualAnchorSchema } from "../lib/run";
import { carrySchema, EMPTY_CARRY, parseFormats } from "../lib/scene";
import { carryWithSceneTransitions, sceneTransitionsFromBackup } from "../lib/scene-transitions";

export const importDataActions = {
  importAll: defineAction({
    description:
      "导入一份全量 JSON 备份：清空现有全部数据后按备份重建（项目、场景与执行单 id 保持不变，执行单 batches 与批注 id 一并恢复，配色方案 colorSchemes 保留原 id 与明暗角色表，评价的 run_id 关联、时刻解析快照、执行单状态与快照不丢；收据的 recipe_id 在配方同批导入时保留，悬空的 recipe_id 置空并在导入日志中注明条数；对比按 scene_ids 恢复关联，悬空关联跳过并计数；批注的 run_id 悬空时整条跳过并计数）。操作日志不覆盖：备份中的 logs 与既有日志按时间合并追加（超上限滚动删最旧）。",
    request: z.object({ json: z.string().min(2) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let importDetail = "";
      return audited(
        ctx,
        { module: "data", action: "导入全量备份", targetType: "data" },
        async (): Promise<z.infer<typeof okResponse>> => {
      const data = parseBackup(args.json, BACKUP_RECORD_KEYS);
      const semanticRegistry=semanticRegistrySchema.parse(data["semanticRegistry"]??emptySemanticRegistry);
      const arr = (key: string): Record<string, unknown>[] => {
        const v = data[key];
        if (!Array.isArray(v)) return [];
        return v.filter(
          (x): x is Record<string, unknown> =>
            !!x && typeof x === "object",
        );
      };
      const str = (o: Record<string, unknown>, k: string): string =>
        typeof o[k] === "string" ? (o[k] as string) : "";
      const num = (o: Record<string, unknown>, k: string): number =>
        typeof o[k] === "number" ? (o[k] as number) : 0;
      // 本地恢复保留历史时间，不能把导入时间当成项目或执行单的创建时间。
      const importedTime = (o: Record<string, unknown>, key = "created_at"): Date => {
        const parsed = new Date(str(o, key));
        return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
      };
      // 备份内能力 slug 集合（场景 marks 的 skillId 悬空判定要用——场景导入早于能力导入，故先算）
      const backupCapSlugs = new Set<string>(
        arr("capabilities")
          .map((c) => str(c, "slug"))
          .filter((s) => s !== ""),
      );

      const db = ctx.db<typeof schema>();
      // 既有日志先读出：导入后与备份日志按时间合并追加，不覆盖
      const existingLogs = await db
        .select()
        .from(schema.opLogs)
        .orderBy(asc(schema.opLogs.id));
      const stmts: BatchItem<"sqlite">[] = [
        db.delete(schema.comparisonScenes),
        db.delete(schema.comparisons),
        db.delete(schema.reviews),
        db.delete(schema.annotationComments),
        db.delete(schema.annotations),
        db.delete(schema.executionReceipts),
        db.delete(schema.runs),
        db.delete(schema.recipes3d),
        db.delete(schema.colorSchemes),
        db.delete(schema.scenes),
        db.delete(schema.projectVersions),
        db.delete(schema.projects),
        db.delete(schema.creativePathGroups),
        db.delete(schema.capabilities),
        db.delete(schema.lessons),
        db.delete(schema.opLogs),
      ];
      const validPathGroupIds=new Set<number>();
      for(const group of arr("creativePathGroups")){
        const id=z.number().int().positive().parse(group["id"]);
        const board=creativePathBoardSchema.parse(group["board"]);
        validPathGroupIds.add(id);
        stmts.push(db.insert(schema.creativePathGroups).values({id,name:z.string().trim().min(1).max(160).parse(group["name"]),boardJson:JSON.stringify(board),outputsJson:JSON.stringify(creativePathOutputsSchema.parse(group["outputs"]??[]))}));
      }
      const importedProjects = arr("projects");
      const availableDesignSystems = new Set(importedProjects.some(p => str(p, "design_system_id"))
        ? loadVendoredIndex(designSystemsDir(ctx)).map(system => system.id)
        : []);
      for (const p of importedProjects) {
        stmts.push(
          db.insert(schema.projects).values({
            id: num(p, "id"),
            createdAt: importedTime(p),
            updatedAt: importedTime(p, str(p, "updated_at") ? "updated_at" : "created_at"),
            name: str(p, "name"),
            goal: str(p, "goal"),
            fps: num(p, "fps") > 0 ? num(p, "fps") : 30,
            formatsJson: JSON.stringify(
              parseFormats(
                JSON.stringify(
                  Array.isArray(p["formats"])
                    ? (p["formats"] as unknown[]).filter(
                        (x): x is string => typeof x === "string",
                      )
                    : [],
                ),
              ),
            ),
            // 旧备份无此字段时为空； id 不在当前索引中时同样清空，不留悬空引用
            designSystemId: availableDesignSystems.has(str(p, "design_system_id"))
              ? str(p, "design_system_id")
              : "",
            // 项目类型：旧导出没有此字段、或类型不认识时为空
            filmType: filmTypeSchema.safeParse(p["film_type"]).success ? str(p, "film_type") : "",
            semanticCategoryId:semanticRegistry.categories.some(c=>c.id.startsWith("custom-")&&c.id===p["semantic_category_id"]&&c.base_type===p["film_type"])?str(p,"semantic_category_id"):"",
            scriptStyle: scriptStyleSchema.safeParse(p["script_style"]).data ?? "",
            projectMode:p["project_mode"] === "reverse" ? "reverse" : "production",
            collaborationJson:p["collaboration"]===undefined?"":JSON.stringify(boardSchema.parse(p["collaboration"])),
            imaginationJson:p["imagination"]===undefined?"":JSON.stringify(imaginationState.parse(p["imagination"])),
            diffusionJson:p["diffusion"]===undefined?"":JSON.stringify(diffusionState.parse(p["diffusion"])),
            creativePathJson:p["creative_path"]===undefined?"":JSON.stringify(creativePathBoardSchema.parse(p["creative_path"])),
            creativePathStarted:p["creative_path"]!==undefined&&p["creative_path_started"]===true,
            creativePathGroupId:validPathGroupIds.has(num(p,"creative_path_group_id"))?num(p,"creative_path_group_id"):null,
            stageStyleJson:p["stage_style"] === undefined ? "" : JSON.stringify(projectStageStyleRecordSchema.parse(p["stage_style"])),
          }),
        );
      }
      const importedVersions = arr("versions").sort((left, right) => Number(num(right, "id") > 0) - Number(num(left, "id") > 0));
      for (const v of importedVersions) {
        stmts.push(
          db.insert(schema.projectVersions).values({
            id: num(v, "id") || undefined,
            projectId: num(v, "project_id"),
            createdAt: importedTime(v),
            versionNo: num(v, "version_no"),
            script: str(v, "script"),
            changeReason: str(v, "change_reason"),
            sourceVersionNo:
              typeof v["source_version_no"] === "number"
                ? (v["source_version_no"] as number)
                : null,
          }),
        );
      }
      // 场景保留原 id（新备份带 id；旧备份无 id 时自增），对比关联按 scene_ids 才能对上
      const importedSceneIds = new Set<number>();
      // 标记 skillId 悬空（能力不在备份中）置空计数，与 annotations 同口径
      let danglingMarkSkills = 0;
      for (const s of arr("scenes")) {
        const jsonArr = (k: string): string =>
          JSON.stringify(Array.isArray(s[k]) ? s[k] : []);
        // marks 单独归一化：skillId 悬空置空并计数
        const marksJson = JSON.stringify(
          (Array.isArray(s["marks"]) ? (s["marks"] as unknown[]) : []).flatMap(
            (v) => {
              if (!v || typeof v !== "object") return [];
              const o = v as Record<string, unknown>;
              const rawSid =
                typeof o.skillId === "string"
                  ? o.skillId
                  : typeof o.skill_id === "string"
                    ? o.skill_id
                    : "";
              let skillId = "";
              if (rawSid) {
                if (backupCapSlugs.has(rawSid)) skillId = rawSid;
                else danglingMarkSkills += 1;
              }
              return [
                {
                  name: typeof o.name === "string" ? o.name : "",
                  frame: typeof o.frame === "number" ? o.frame : 0,
                  note: typeof o.note === "string" ? o.note : "",
                  prompt: typeof o.prompt === "string" ? o.prompt : "",
                  skillId,
                  ...(() => { const anchor=sourceMarkSchema.safeParse(o.source_mark); return anchor.success ? {source_mark:anchor.data} : {}; })(),
                },
              ];
            },
          ),
        );
        const sid = num(s, "id");
        if (sid > 0) importedSceneIds.add(sid);
        stmts.push(
          db.insert(schema.scenes).values({
            ...(sid > 0 ? { id: sid } : {}),
            projectId: num(s, "project_id"),
            title: str(s, "title"),
            slug: str(s, "slug"),
            durFrames: num(s, "dur_frames"),
            intent: str(s, "intent"),
            style: str(s, "style"),
            camera: str(s, "camera"),
            motion: str(s, "motion"),
            material: str(s, "material"),
            sound: str(s, "sound"),
            keep: str(s, "keep"),
            avoid: str(s, "avoid"),
            layersJson: jsonArr("layers"),
            marksJson,
            cuesJson: jsonArr("cues"),
            // 指南与设计资料 id 导入时按索引过滤（保留有效指南与 resource:<id>，旧导出无此字段时为空）
            guidesJson: JSON.stringify(
              (Array.isArray(s["guide_ids"]) ? s["guide_ids"] : []).flatMap((x) => {
                if (typeof x !== "string") return [];
                if (findGuide(x)) return [x];
                const parsed = parseAssetRef(x);
                if (parsed.kind === "resource" || parsed.kind === "bare") {
                  const exists = designResourceRecords(ctx.paths.library, undefined, ctx.paths.data).some((r) => r.id === parsed.id);
                  if (!exists) return [];
                  return [parsed.kind === "resource" ? parsed.canonical : `resource:${parsed.id}`];
                }
                return [];
              }),
            ),
            // 衔接：旧导出没有此字段时为空
            carryJson: carryWithSceneTransitions(carrySchema.safeParse(s["carry"] ?? {}).data ?? EMPTY_CARRY,
              sceneTransitionsFromBackup(s["scene_transitions"])),
            directorReferenceJson: s["director_reference"] ? JSON.stringify(directorReferenceSchema.parse(s["director_reference"])) : "",
            directorNote: directorNoteSchema.parse(s["director_note"] ?? ""),
            directorSoundResourcesJson: JSON.stringify(annotationDesignResourcesSchema.max(12).default([]).parse(s["director_sound_resources"])),
            sortOrder: num(s, "sort_order"),
          }),
        );
      }
      // 对比：保留原 id；场景关联按 scene_ids 恢复（顺序即列序、可重复），
      // 指向未导入场景的关联跳过并计数（写进导入日志，与收据 recipe_id 同口径）
      let danglingComparisonScenes = 0;
      for (const c of arr("comparisons")) {
        const cid = num(c, "id");
        stmts.push(
          db.insert(schema.comparisons).values({
            ...(cid > 0 ? { id: cid } : {}),
            createdAt: importedTime(c),
            name: str(c, "name"),
            criterion: str(c, "criterion"),
          }),
        );
        const ids = Array.isArray(c["scene_ids"])
          ? (c["scene_ids"] as unknown[]).filter(
              (x): x is number => typeof x === "number",
            )
          : [];
        ids.forEach((sceneId, i) => {
          if (cid <= 0 || !importedSceneIds.has(sceneId)) {
            danglingComparisonScenes += 1;
            return;
          }
          stmts.push(
            db.insert(schema.comparisonScenes).values({
              comparisonId: cid,
              sceneId,
              sortOrder: i,
            }),
          );
        });
      }
      // 三维配方：保留原 id 与全文（recipe 为对象时直接存，旧备份无此段时为空数组、跳过）
      const importedRecipeIds = new Set<number>();
      for (const r of arr("recipes3d")) {
        const recipeVal = r["recipe"];
        const recipeJson =
          typeof recipeVal === "string"
            ? recipeVal
            : JSON.stringify(
                recipeVal && typeof recipeVal === "object" ? recipeVal : {},
              );
        const rid = num(r, "id");
        if (rid > 0) importedRecipeIds.add(rid);
        stmts.push(
          db.insert(schema.recipes3d).values({
            ...(rid > 0 ? { id: rid } : {}),
            createdAt: importedTime(r),
            updatedAt: importedTime(r, str(r, "updated_at") ? "updated_at" : "created_at"),
            projectId: num(r, "project_id"),
            title: str(r, "title"),
            recipeJson,
            // 内容哈希由服务端按导入的配方全文重新生成（不信任备份里的哈希值）
            contentHash: hashRecipeJsonString(recipeJson),
          }),
        );
      }
      // 兼容旧备份，原样保留旧明暗角色表，恢复新版色板及其选取状态。
      for (const cs of arr("colorSchemes")) {
        const csId = num(cs, "id");
        const roleJson = (k: string): string => {
          const v = cs[k];
          if (typeof v === "string") return v;
          return JSON.stringify(
            v && typeof v === "object" && !Array.isArray(v) ? v : {},
          );
        };
        stmts.push(
          db.insert(schema.colorSchemes).values({
            ...(csId > 0 ? { id: csId } : {}),
            createdAt: importedTime(cs),
            projectId: num(cs, "project_id"),
            seed: str(cs, "seed"),
            variant: str(cs, "variant"),
            lightJson: cs.palette === undefined ? roleJson("light") : "{}",
            darkJson: cs.palette === undefined ? roleJson("dark") : "{}",
            paletteJson: cs.palette === undefined ? "" : JSON.stringify(normalizeProjectPalette(cs.palette)),
            isSelected: cs.selected === true,
          }),
        );
      }
      const importedCapSlugs = new Set<string>();
      for (const c of arr("capabilities")) {
        if (str(c, "slug")) importedCapSlugs.add(str(c, "slug"));
        const ifaces = Array.isArray(c["interfaces"])
          ? (c["interfaces"] as unknown[])
          : [];
        const strArr = (k: string): string[] =>
          Array.isArray(c[k])
            ? (c[k] as unknown[]).filter(
                (x): x is string => typeof x === "string",
              )
            : [];
        stmts.push(
          db.insert(schema.capabilities).values({
            slug: str(c, "slug"),
            name: str(c, "name"),
            description: str(c, "description"),
            version: str(c, "version"),
            repoUrl: str(c, "repo_url"),
            license: str(c, "license"),
            attribution: str(c, "attribution"),
            kind: str(c, "kind"),
            interfacesJson: JSON.stringify(ifaces),
            inputs: str(c, "inputs"),
            outputs: str(c, "outputs"),
            checksJson: JSON.stringify(strArr("checks")),
            triggersJson: JSON.stringify(strArr("triggers")),
            contractsJson: c.contracts === undefined ? null : JSON.stringify(capabilityContractsSchema.parse(c.contracts)),
            status: c["status"] === "wired" ? "wired" : "registered-manual",
            notes: str(c, "notes"),
          }),
        );
      }
      // 执行单先于评价导入且保留原 id，评价的 run_id 关联才不丢；快照与状态原样恢复
      const importedRunIds = new Set<number>();
      for (const r of arr("runs")) {
        const runId = num(r, "id");
        if (runId > 0) importedRunIds.add(runId);
        const tsOrNull = (k: string): Date | null => {
          const v = r[k];
          if (typeof v !== "string") return null;
          const d = new Date(v);
          return Number.isNaN(d.getTime()) ? null : d;
        };
        const st = r["status"];
        const taskPackJson = str(r, "task_pack_json") || "{}";
        stmts.push(
          db.insert(schema.runs).values({
            ...(runId > 0 ? { id: runId } : {}),
            createdAt: importedTime(r),
            updatedAt: importedTime(r, str(r, "updated_at") ? "updated_at" : "created_at"),
            projectId: num(r, "project_id"),
            title: restoredRunTitle(str(r, "title"), taskPackJson),
            taskPackJson,
            status:
              st === "claimed" ||
              st === "running" ||
              st === "done" ||
              st === "failed"
                ? st
                : "pending",
            claimedBy: str(r, "claimed_by"),
            claimedAt: tsOrNull("claimed_at"),
            startedAt: tsOrNull("started_at"),
            finishedAt: tsOrNull("finished_at"),
            summary: str(r, "summary"),
            stepsJson: JSON.stringify(runStepsSchema.parse(r["steps"] ?? [])),
            chainJson:r["chain"]===undefined?"":JSON.stringify(chainRecord.parse(r["chain"])),
            outputsJson: JSON.stringify(
              Array.isArray(r["outputs"]) ? r["outputs"] : [],
            ),
            checkResultsJson: JSON.stringify(
              Array.isArray(r["check_results"]) ? r["check_results"] : [],
            ),
            // 分批交付批次随执行单恢复（旧备份无 batches 时为空数组）
            batchesJson: JSON.stringify(
              parseRunBatches(JSON.stringify(Array.isArray(r["batches"]) ? r["batches"] : [])).map(storedRunBatch),
            ),
            failureReason: str(r, "failure_reason"),
          }),
        );
      }
      // 协同批注：保留原 id（批次 respondsTo 按 id 引用）；run_id 悬空（执行单不在备份中）整条跳过并计数；
      // skill_id 悬空（能力不在备份中）置空并计数（批注本身保留）
      let danglingAnnotations = 0;
      let danglingAnnotationSkills = 0;
      const importedAnnotationIds = new Set<number>();
      for (const a of arr("annotations")) {
        const runId = num(a, "run_id");
        if (!importedRunIds.has(runId)) {
          danglingAnnotations += 1;
          continue;
        }
        const rawSkillId = str(a, "skill_id") || str(a, "skillId");
        let skillId = "";
        if (rawSkillId) {
          if (importedCapSlugs.has(rawSkillId)) {
            skillId = rawSkillId;
          } else {
            danglingAnnotationSkills += 1;
          }
        }
        const kind = a["kind"];
        const st = a["status"];
        const tsOrNullA = (k: string): Date | null => {
          const v = a[k];
          if (typeof v !== "string") return null;
          const d = new Date(v);
          return Number.isNaN(d.getTime()) ? null : d;
        };
        const annId = num(a, "id");
        if (annId > 0) importedAnnotationIds.add(annId);
        const annStatus =
          st === "addressed" || st === "resolved" ? st : "open";
        // 要求版本往返：旧备份无此二字段时按迁移规则补默认——req=1，addressed/resolved 的 handled=1、open 的 handled=0
        const rawReq =
          typeof a["req_version"] === "number"
            ? (a["req_version"] as number)
            : typeof a["reqVersion"] === "number"
              ? (a["reqVersion"] as number)
              : 0;
        const reqVersion =
          Number.isFinite(rawReq) && rawReq >= 1 ? Math.floor(rawReq) : 1;
        const rawHandled =
          typeof a["handled_req_version"] === "number"
            ? (a["handled_req_version"] as number)
            : typeof a["handledReqVersion"] === "number"
              ? (a["handledReqVersion"] as number)
              : -1;
        const handledReqVersion =
          Number.isFinite(rawHandled) && rawHandled >= 0
            ? Math.floor(rawHandled)
            : annStatus === "addressed" || annStatus === "resolved"
              ? reqVersion
              : 0;
        stmts.push(
          db.insert(schema.annotations).values({
            ...(annId > 0 ? { id: annId } : {}),
            createdAt: importedTime(a),
            projectId: num(a, "project_id"),
            runId,
            batchId:
              typeof a["batch_id"] === "string" && a["batch_id"]
                ? (a["batch_id"] as string)
                : null,
            outputLabel: str(a, "output_label"),
            anchorJson: a["audio_anchor"] ? JSON.stringify(audioAnchorSchema.parse(a["audio_anchor"]))
              : a["anchor"] ? JSON.stringify(visualAnchorSchema.parse(a["anchor"])) : "",
            address: str(a, "address"),
            kind: kind === "change" || kind === "keep" ? kind : "problem",
            text: str(a, "text"),
            prompt: str(a, "prompt"),
            skillId,
            designResourcesJson: JSON.stringify(annotationDesignResourcesSchema.default([]).parse(a["design_resources"])),
            designPaperJson: a["design_paper"] ? JSON.stringify(annotationPaperSchema.parse(a["design_paper"])) : "",
            directorReferenceJson: a["director_reference"] ? JSON.stringify(directorReferenceSchema.parse(a["director_reference"])) : "",
            origin: a["origin"] === "preset" ? "preset" : "live",
            sourceMark: str(a, "source_mark"),
            status: annStatus,
            reqVersion,
            handledReqVersion,
            addressedAt: tsOrNullA("addressed_at"),
            resolvedAt: tsOrNullA("resolved_at"),
          }),
        );
      }
      for (const comment of arr("annotationComments")) {
        const annotationId = num(comment, "annotation_id");
        if (!importedAnnotationIds.has(annotationId) || !str(comment, "body").trim()) continue;
        const commentId = num(comment, "id");
        stmts.push(db.insert(schema.annotationComments).values({
          ...(commentId > 0 ? { id: commentId } : {}), annotationId,
          author: str(comment, "author") || "用户", body: str(comment, "body"),
          designResourcesJson: JSON.stringify(annotationDesignResourcesSchema.default([]).parse(comment["design_resources"])),
          designPaperJson: comment["design_paper"] ? JSON.stringify(annotationPaperSchema.parse(comment["design_paper"])) : "",
          directorReferenceJson: comment["director_reference"] ? JSON.stringify(directorReferenceSchema.parse(comment["director_reference"])) : "",
          kind: comment["kind"] === "previous_requirement" ? "previous_requirement" : "note",
          reqVersion: Math.max(1, num(comment, "req_version")), createdAt: importedTime(comment),
        }));
      }
      // 收据的 recipe_id：备份里配方 id 集内才保留；悬空（配方不在备份中）置空，计数后写进导入日志
      let danglingRecipeIds = 0;
      for (const r of arr("receipts")) {
        const eb = r["executed_by"];
        const vf = r["verified"];
        const rawRecipeId =
          typeof r["recipe_id"] === "number"
            ? (r["recipe_id"] as number)
            : typeof r["recipeId"] === "number"
              ? (r["recipeId"] as number)
              : null;
        let recipeId: number | null = null;
        if (rawRecipeId !== null && rawRecipeId > 0) {
          if (importedRecipeIds.has(rawRecipeId)) {
            recipeId = rawRecipeId;
          } else {
            danglingRecipeIds += 1;
          }
        }
        stmts.push(
          db.insert(schema.executionReceipts).values({
            projectId: num(r, "project_id"),
            createdAt: importedTime(r),
            moment: str(r, "moment"),
            executedBy:
              eb === "human" || eb === "tool" ? eb : "ai",
            note: str(r, "note"),
            verified:
              vf === "passed" || vf === "failed" ? vf : "unverified",
            recipeId,
            outputsJson: JSON.stringify(
              Array.isArray(r["outputs"]) ? r["outputs"] : [],
            ),
            toolChain: str(r, "tool_chain"),
            executorText: str(r, "executor_text"),
            evidenceDrift: r["drift"] === true ? 1 : 0,
          }),
        );
      }
      for (const r of arr("reviews")) {
        const rawRunId =
          typeof r["run_id"] === "number" ? (r["run_id"] as number) : null;
        stmts.push(
          db.insert(schema.reviews).values({
            projectId: num(r, "project_id"),
            createdAt: importedTime(r),
            runId:
              rawRunId !== null && importedRunIds.has(rawRunId)
                ? rawRunId
                : null,
            sceneLabel: str(r, "scene_label"),
            nextSceneId: typeof r.next_scene_id === "number" && importedSceneIds.has(r.next_scene_id) ? r.next_scene_id : null,
            moment: str(r, "moment"),
            momentResolved:
              r["moment_resolved"] && typeof r["moment_resolved"] === "object"
                ? JSON.stringify(r["moment_resolved"])
                : typeof r["moment_resolved"] === "string"
                  ? (r["moment_resolved"] as string)
                  : "",
            criterion: str(r, "criterion"),
            shotsJson: JSON.stringify(
              (Array.isArray(r["shots"]) ? (r["shots"] as unknown[]) : [])
                .map((v) => {
                  if (v && typeof v === "object") {
                    const o = v as Record<string, unknown>;
                    return {
                      label: typeof o.label === "string" ? o.label : "",
                      ref: typeof o.ref === "string" ? o.ref : "",
                    };
                  }
                  return { label: "", ref: "" };
                })
                .filter((s) => s.label !== "" && s.ref !== ""),
            ),
            scoreVisual: num(r, "score_visual"),
            scoreExpression: num(r, "score_expression"),
            scoreEngineering: num(r, "score_engineering"),
            problem: str(r, "problem"),
            changeNeeded: str(r, "change_needed"),
            keep: str(r, "keep"),
          }),
        );
      }
      for (const l of arr("lessons").sort((a,b)=>Number(num(b,"id")>0)-Number(num(a,"id")>0))) {
        const st = l["status"];
        stmts.push(
          db.insert(schema.lessons).values({
            id:num(l,"id") || undefined,
            styleStage:styleStageSchema.safeParse(l["style_stage"]).data ?? null,
            reverseCaseId:z.number().int().positive().safeParse(l["reverse_case_id"]).data ?? null,
            rule: str(l, "rule"),
            createdAt: importedTime(l),
            updatedAt: importedTime(l, str(l, "updated_at") ? "updated_at" : "created_at"),
            why: str(l, "why"),
            checkText: str(l, "check_text"),
            // 旧备份无 triggers 时为空数组（不带入任务包，与未设触发词同口径）
            triggersJson: JSON.stringify(
              normalizeTriggers(
                (Array.isArray(l["triggers"]) ? l["triggers"] : []).filter(
                  (x): x is string => typeof x === "string",
                ),
              ),
            ),
            status:
              st === "verified" || st === "failed" ? st : "candidate",
            failReason: str(l, "fail_reason"),
            sourceProject: str(l, "source_project"),
          }),
        );
      }
      if (data["appPreferences"]) {
        const preferences = preferencesSchema.parse(storedPreferences(z.record(z.string(), z.unknown()).parse(data["appPreferences"])));
        stmts.push(db.insert(schema.settings).values({ key: "app_preferences", value: JSON.stringify(preferences) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(preferences) } }));
      }
      const lciRows = z.array(lciEventSchema).parse(data["lciEvents"] ?? []).map(lciStoredEvent);
      const byLciId = new Map(lciRows.map(row => [row.id, row]));
      if (byLciId.size !== lciRows.length || lciRows.some(row => row.kind === "tool_finished" && !byLciId.has(row.id.replace(/tool_finished$/, "tool_started")))) {
        throw new Error("诊断事件备份包含重复事件或结束事件缺少对应开始");
      }
      for (let offset = 0; offset < lciRows.length; offset += 50) stmts.push(db.insert(schema.lciEvents).values(lciRows.slice(offset, offset + 50)));
      const designRows = z.array(designBackupSchema).parse(data["designRevisions"] ?? []);
      for (let offset = 0; offset < designRows.length; offset += 20) stmts.push(db.insert(schema.designRevisions).values(designRows.slice(offset, offset + 20)
        .map(row => ({ projectId: row.project_id, revision: row.revision, at: row.at, eventJson: JSON.stringify(row.event), stateJson: JSON.stringify(row.state) }))));
      // 全量恢复不能携带目标库遗留的收藏或转场；旧备份缺字段表示没有可恢复的记录。
      const favorites = libraryFavoritesBackupSchema.parse(data["libraryFavorites"] ?? { resource_ids: [], capability_slugs: [] });
      const slugs = JSON.stringify([...new Set(favorites.capability_slugs)].filter(slug => importedCapSlugs.has(slug)));
      const favoriteValue = sql`json_object(
        'resource_ids', json(${JSON.stringify([...new Set(favorites.resource_ids)])}),
        'capability_ids', json((select json_group_array(id) from capabilities where slug in (select value from json_each(${slugs}))))
      )`;
      const restoreSettings = [
        {key:semanticRegistryKey,value:JSON.stringify(semanticRegistry)},
        { key: libraryFavoritesKey, value: favoriteValue },
        { key: transitionRegistryKey, value: JSON.stringify(customTransitionsSchema.parse(data["scriptTransitionResources"] ?? [])) },
        { key: transitionStatsKey, value: JSON.stringify(transitionStatsSchema.parse(data["scriptTransitionStats"] ?? [])) },
      ];
      for (const { key, value } of restoreSettings) stmts.push(db.insert(schema.settings).values({ key, value })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value } }));
      const pickerStats = pickerStatsSchema.parse(data["pickerStats"] ?? { guide: {}, palette: {} });
      const paletteIds = new Set(arr("colorSchemes").map(row => String(num(row, "id"))));
      for (const id of Object.keys(pickerStats.palette)) if (!paletteIds.has(id)) delete pickerStats.palette[id];
      stmts.push(deletePickerStats(db), ...restorePickerStats(db, pickerStats));
      const textNotes = z.array(textNoteBackupSchema).parse(data["textNotes"] ?? []);
      for (let offset = 0; offset < textNotes.length; offset += 50) stmts.push(db.insert(schema.textReviewNotes).values(textNotes.slice(offset, offset + 50)
        .map(note => ({id:note.id, projectId:note.project_id, stateJson:JSON.stringify(note.state)}))));
      // 以记录 JSON 存放的表按 lib/backup-tables.ts 的登记统一导入
      for (const table of BACKUP_RECORD_TABLES) stmts.push(...table.importStatements(db, data));
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      // 日志合并：既有 + 备份按 created_at 升序合并写回，超上限滚动删最旧
      {
        type LogInsert = typeof schema.opLogs.$inferInsert;
        const importedLogs: LogInsert[] = arr("logs").map((l) => {
          const res = l["result"];
          const rawDate =
            typeof l["created_at"] === "string"
              ? new Date(l["created_at"] as string)
              : new Date(0);
          return {
            module: str(l, "module") || "system",
            action: str(l, "action"),
            targetType: str(l, "target_type"),
            targetId:
              typeof l["target_id"] === "number"
                ? (l["target_id"] as number)
                : null,
            targetLabel: str(l, "target_label"),
            result: (res === "rejected" || res === "failed"
              ? res
              : "success") as "success" | "rejected" | "failed",
            detail: str(l, "detail"),
            createdAt: Number.isNaN(rawDate.getTime()) ? new Date(0) : rawDate,
          };
        });
        const merged: LogInsert[] = [
          ...existingLogs.map((l) => ({
            module: l.module,
            action: l.action,
            targetType: l.targetType,
            targetId: l.targetId,
            targetLabel: l.targetLabel,
            result: l.result,
            detail: l.detail,
            createdAt: l.createdAt,
          })),
          ...importedLogs,
        ].sort((a, b) => {
          const ta = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
          const tb = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
          return ta - tb;
        });
        const logStmts: BatchItem<"sqlite">[] = merged.map((m) =>
          db.insert(schema.opLogs).values(m),
        );
        for (let i = 0; i < logStmts.length; i += 200) {
          const chunk = logStmts.slice(i, i + 200);
          const [f, ...r] = chunk;
          if (f) await db.batch([f, ...r]);
        }
        await pruneLogs(ctx);
        importDetail = `导入计数：项目 ${arr("projects").length}、场景 ${arr("scenes").length}、能力 ${arr("capabilities").length}、执行单 ${arr("runs").length}、批注 ${arr("annotations").length - danglingAnnotations}、评价 ${arr("reviews").length}、经验 ${arr("lessons").length}、三维配方 ${arr("recipes3d").length}、配色方案 ${arr("colorSchemes").length}、对比 ${arr("comparisons").length}；日志合并 ${merged.length} 条（既有 ${existingLogs.length} + 导入 ${importedLogs.length}，不覆盖）${danglingRecipeIds > 0 ? `；收据悬空 recipeId 置空 ${danglingRecipeIds} 条（关联配方不在备份中）` : ""}${danglingComparisonScenes > 0 ? `；对比悬空场景关联跳过 ${danglingComparisonScenes} 条（关联场景不在备份中）` : ""}${danglingAnnotations > 0 ? `；批注悬空 runId 跳过 ${danglingAnnotations} 条（关联执行单不在备份中）` : ""}${danglingAnnotationSkills > 0 ? `；批注悬空 skillId 置空 ${danglingAnnotationSkills} 条（着重技能不在备份中）` : ""}${danglingMarkSkills > 0 ? `；标记悬空 skillId 置空 ${danglingMarkSkills} 条（着重技能不在备份中）` : ""}`;
      }
      ctx.invalidateQueries();
      return { ok: true };
        },
        () => ({ detail: importDetail }),
      );
    },
  }),
};
