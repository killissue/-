import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { reviewEditId, reviewEditOutput } from "../../../shared/review-video-edit";
import { parseTimeline } from "../../../shared/review-timeline";
import { localReviewMedia, reviewEditReceipt, reviewEditReceiptPath } from "../review-video-edit";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { getRunRow, reviewEditTitle, reviewSourceBatches, runProgressQueries, storedRunBatch } from "./lib/run";

export const reviewVideoEditActions = {
  publishReviewVideoEdit: defineAction({
    description: "将审片剪刀已渲染并验证的成片登记为同项目的新执行单。只读取服务生成的剪辑凭据，按剪辑编号幂等保存。",
    request: z.object({ edit_id: reviewEditId }),
    response: z.object({ run_id: z.number().int().positive(), project_id: z.number().int().positive(), ref: z.string() }),
    async handler(ctx, { edit_id }) {
      return audited(ctx, { module: "run", action: "另存审片剪辑", targetType: "run" }, async () => {
        const path = reviewEditReceiptPath(ctx.paths.data, edit_id);
        const content = await readFile(path, "utf8").catch(error => {
          if (error.code !== "ENOENT") throw error;
          throw new BusinessError("剪辑还未导出或验证");
        });
        const receipt = reviewEditReceipt.parse(JSON.parse(content));
        const { request, video, segments, project_id, audio_package } = receipt;
        if (request.edit_id !== edit_id) throw new BusinessError("剪辑凭据与成片不一致");
        const ref = reviewEditOutput(edit_id);
        const full = await localReviewMedia(ref, { deliverables: ctx.paths.deliverables, viz3d: resolve(ctx.paths.root, "library/试跑证据") });
        if ((await stat(full)).size !== video.bytes) throw new BusinessError("已导出的剪辑文件发生变化");
        const db = ctx.db<typeof schema>();
        const [existing] = await db.select({ id: schema.runs.id }).from(schema.runs).where(and(
          eq(schema.runs.projectId, project_id),
          sql`(CASE WHEN json_valid(${schema.runs.taskPackJson}) THEN json_extract(${schema.runs.taskPackJson}, '$.review_edit.id') END) = ${edit_id}`,
        )).limit(1);
        if (existing) return { run_id: existing.id, project_id, ref };
        const sourceRun = await getRunRow(ctx, request.run_id);
        if (sourceRun.projectId !== project_id) throw new BusinessError("剪辑与原执行单不属于同一项目");
        const sources = reviewSourceBatches(sourceRun);
        for (const source of [request.base, ...request.clips.flatMap(clip => clip.source.kind === "asset" ? [clip.source] : [])]) {
          if (!sources.some(batch => batch.id === source.batch_id && batch.outputs.some(output => output.ref === source.ref))) {
            throw new BusinessError("原视频批次发生变化，请回到原片重新编辑");
          }
        }
        const title = audio_package ? `声音分轨 · 来源 #${sourceRun.id}` : reviewEditTitle(sourceRun.title);
        const now = new Date();
        const outputs = [{ label: audio_package ? "分轨混音成片" : "剪辑成片", ref }, ...(audio_package?.outputs ?? [])];
        const checks = [{ check: "剪辑成片完整解码", result: "pass" as const, evidence: ref,
          note: `${video.width}×${video.height}，${request.fps} fps，${video.frames} 帧。已核验画面和音轨。` }];
        if (audio_package) checks.push({ check: "音效分轨与原画面", result: "pass", evidence: audio_package.mix_ref,
          note: "已核对原片画面流一致、混音的采样长度和逐条音效试听文件。" });
        const origin = { run_id: sourceRun.id, ...request.base };
        const summary = audio_package ? `从执行单 #${sourceRun.id} 的指定批次另存声音分轨版。`
          : `从执行单 #${sourceRun.id} 的指定批次另存剪辑 · ${segments.length} 段。`;
        let audioFrame = 0;
        const audioClips = segments.map(({title,frames}, index) => {
          const start_frame = audioFrame;
          audioFrame += frames;
          return { id: `edit-sound-${index+1}`, label: title.slice(0,120), start_frame, end_frame: audioFrame };
        });
        const batch = storedRunBatch({ id: "cut-1", at: now.toISOString(), note: summary, outputs,
          covers: [], responds_to: [], response_versions: {}, full_timeline: true, checks,
          audio_timeline: audio_package?.audio_timeline ?? { version: 1, asset_ref: ref, fps: request.fps, media_start_frame: 0, media_frames: video.frames,
            tracks: [{ id: "edit-audio", label: "剪辑混合音轨", kind: "mix", clips: audioClips }] },
        });
        const sourceTimeline = audio_package ? parseTimeline(sourceRun.taskPackJson) : null;
        const scenes = sourceTimeline?.total === video.frames && sourceTimeline.fps === request.fps
          ? JSON.parse(sourceRun.taskPackJson).scenes
          : segments.map(({ title, frames }, index) => ({ id: `clip-${index+1}`, title, dur: frames, moments: {} }));
        const taskPack = {
          format: "creative-harness/mograph-pack@1", title, fps: request.fps, formats: [video.width < video.height ? "vertical" : "wide"],
          generated_at: now.toISOString(),
          scenes,
          checks: checks.map(check => check.check),
          project: { id: project_id, goal: audio_package ? "声音分轨交付" : "审片剪辑另存" },
          review_edit: { id: edit_id, origin, clips: request.clips, video },
        };
        const [run] = await db.insert(schema.runs).values({
          projectId: project_id, title, taskPackJson: JSON.stringify(taskPack), status: "done",
          startedAt: now, finishedAt: now, updatedAt: now, summary, outputsJson: JSON.stringify(outputs),
          batchesJson: JSON.stringify([batch]), checkResultsJson: JSON.stringify(checks),
        }).returning({ id: schema.runs.id });
        if (!run) throw new Error("剪辑成片登记失败");
        ctx.invalidateQueries([...runProgressQueries, "projects"]);
        return { run_id: run.id, project_id, ref };
      }, result => ({ targetId: result.run_id, detail: result.ref }));
    },
  }),
} satisfies ActionsModule;
