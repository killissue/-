import { defineAction, z } from "../../../runtime/actions";
import {
  AUDIO_PROVIDER_PRESET_LIST,
  IMAGE_PROVIDER_PRESET_LIST,
  MEDIA_PROVIDER_PRESET_LIST,
  externalAudioGenerateRequestSchema,
  externalAudioSettingsPatchSchema,
  externalAudioSettingsViewSchema,
  externalImageGenerateRequestSchema,
  externalImageSettingsPatchSchema,
  externalImageSettingsViewSchema,
  externalSyncProbeResultSchema,
  externalVideoProbeResultSchema,
  externalVideoSettingsPatchSchema,
  externalVideoSettingsViewSchema,
  externalMediaGenerateResultSchema,
  mediaJobRecordSchema,
  mediaJobStatusSchema,
  mediaJobSubmitRequestSchema,
  mediaProviderPresetMetaSchema,
  syncMediaPresetMetaSchema,
} from "../../../shared/media-provider";
import {
  readExternalVideoSettingsView,
  saveExternalVideoSettings,
} from "../../../runtime/media-provider-config";
import {
  cancelMediaJob,
  getMediaJob,
  getMediaRuntimeStats,
  listMediaJobs,
  pollMediaJob,
  probeExternalVideoProvider,
  submitMediaJob,
} from "../../../runtime/media-jobs";
import { clearReadinessCache } from "../../../runtime/readiness-probe";
import {
  saveExternalAudioSettings,
  saveExternalImageSettings,
} from "../../../runtime/sync-media-config";
import {
  generateExternalAudio,
  generateExternalImage,
  getSyncMediaRuntimeStats,
  probeExternalAudioProvider,
  probeExternalImageProvider,
  readAudioSettingsViewWithStats,
  readImageSettingsViewWithStats,
} from "../../../runtime/media-generate";
import { audited, BusinessError } from "./lib/audit";

const presetCatalog = MEDIA_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
  env_keys: [...p.env_keys],
  supported_modes: [...p.supported_modes],
}));

const audioPresetCatalog = AUDIO_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
  env_keys: [...p.env_keys],
}));

const imagePresetCatalog = IMAGE_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
  env_keys: [...p.env_keys],
}));

export const mediaProviderActions = {
  getExternalVideoSettings: defineAction({
    description:
      "读取外部视频模型设置（脱敏只读视图，永不返回明文 API Key）及可用供应商预设清单、今日预算占用与并发状态。",
    readOnly: true,
    request: z.strictObject({}),
    response: z.strictObject({
      settings: externalVideoSettingsViewSchema,
      presets: z.array(mediaProviderPresetMetaSchema),
    }),
    handler: (ctx) => {
      const stats = getMediaRuntimeStats(ctx.paths.data);
      const settings = readExternalVideoSettingsView(ctx.paths.data, stats);
      return { settings, presets: presetCatalog };
    },
  }),

  updateExternalVideoSettings: defineAction({
    description:
      "更新外部视频模型配置与本机隔离密钥（api_key 写入本机 0o600 密钥文件（data/video-provider.secrets 与 data/secrets.json），永不写入 SQLite/日志/备份；不传 api_key 则保留原密钥，传 clear_api_key: true 清除）。",
    request: externalVideoSettingsPatchSchema,
    response: externalVideoSettingsViewSchema,
    handler: async (ctx, args) => {
      const keyAction = args.clear_api_key
        ? "清除密钥"
        : args.api_key?.trim()
          ? "更新密钥"
          : "保留密钥";
      return audited(
        ctx,
        {
          module: "settings",
          action: "更新外部视频模型设置",
          targetType: "media-provider",
          detail: `preset=${args.preset ?? "unchanged"}, enabled=${args.enabled ?? "unchanged"}, ${keyAction}`,
        },
        async () => {
          try {
            const stats = getMediaRuntimeStats(ctx.paths.data);
            const view = saveExternalVideoSettings(ctx.paths.data, args, stats);
            clearReadinessCache();
            ctx.invalidateQueries(["external-video-settings"]);
            return view;
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  probeExternalVideoProvider: defineAction({
    description:
      "探测当前已配置的外部视频模型端点连通性与鉴权状态，返回延迟与就绪度（不触发计费生成）。",
    request: z.strictObject({}),
    response: externalVideoProbeResultSchema,
    handler: async (ctx) => {
      return probeExternalVideoProvider(ctx.paths.data);
    },
  }),

  submitExternalVideoJob: defineAction({
    description:
      "幂等提交外部视频生成任务（受并发与每日预算熔断保护；同一 idempotency_key 获得 remote_job_id 后绝不重复提交计费）。",
    request: mediaJobSubmitRequestSchema,
    response: mediaJobRecordSchema,
    handler: async (ctx, args) => {
      return audited(
        ctx,
        {
          module: "media-provider",
          action: "提交外部视频生成任务",
          targetType: "media-job",
          detail: `idempotency_key=${args.idempotency_key}`,
        },
        async () => {
          try {
            return await submitMediaJob(ctx.paths.data, args, {
              deliverablesDir: ctx.paths.deliverables,
            });
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  getExternalVideoJob: defineAction({
    description:
      "读取外部视频生成任务状态；传 poll: true 时主动向远端轮询并在完成后安全下载产物。",
    request: z.strictObject({
      job_id: z.string().trim().min(1),
      poll: z.boolean().default(false),
    }),
    response: mediaJobRecordSchema,
    handler: async (ctx, args) => {
      try {
        if (args.poll) {
          return await pollMediaJob(ctx.paths.data, args.job_id, {
            deliverablesDir: ctx.paths.deliverables,
          });
        }
        const job = getMediaJob(ctx.paths.data, args.job_id);
        if (!job) throw new BusinessError(`未找到外部视频任务：${args.job_id}`);
        return job;
      } catch (err) {
        if (err instanceof BusinessError) throw err;
        throw new BusinessError(err instanceof Error ? err.message : String(err));
      }
    },
  }),

  listExternalVideoJobs: defineAction({
    description: "列出外部视频生成任务历史及今日预算占用与活跃并发数。",
    readOnly: true,
    request: z.strictObject({
      status: mediaJobStatusSchema.optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    response: z.strictObject({
      jobs: z.array(mediaJobRecordSchema),
      daily_spend_usd: z.number().min(0),
      active_jobs: z.number().int().min(0),
    }),
    handler: (ctx, args) => {
      const jobs = listMediaJobs(ctx.paths.data, { status: args.status, limit: args.limit });
      const stats = getMediaRuntimeStats(ctx.paths.data);
      return { jobs, ...stats };
    },
  }),

  cancelExternalVideoJob: defineAction({
    description: "取消进行中的外部视频生成任务（若已有 remote_job_id 会尽力通知远端并标记本地已取消）。",
    request: z.strictObject({
      job_id: z.string().trim().min(1),
    }),
    response: mediaJobRecordSchema,
    handler: async (ctx, args) => {
      return audited(
        ctx,
        {
          module: "media-provider",
          action: "取消外部视频生成任务",
          targetType: "media-job",
          detail: `job_id=${args.job_id}`,
        },
        async () => {
          try {
            return await cancelMediaJob(ctx.paths.data, args.job_id, {
              deliverablesDir: ctx.paths.deliverables,
            });
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  getExternalAudioSettings: defineAction({
    description:
      "读取外部配音（TTS）设置（脱敏只读视图，永不返回明文 API Key）及可用供应商预设清单、今日与本会话请求占用。",
    readOnly: true,
    request: z.strictObject({}),
    response: z.strictObject({
      settings: externalAudioSettingsViewSchema,
      presets: z.array(syncMediaPresetMetaSchema),
    }),
    handler: (ctx) => {
      const settings = readAudioSettingsViewWithStats(ctx.paths.data);
      return { settings, presets: audioPresetCatalog };
    },
  }),

  updateExternalAudioSettings: defineAction({
    description:
      "更新外部配音配置与本机隔离密钥（api_key 写入本机 0o600 密钥文件，永不写入 SQLite/日志/备份；不传 api_key 则保留原密钥，传 clear_api_key: true 清除）。",
    request: externalAudioSettingsPatchSchema,
    response: externalAudioSettingsViewSchema,
    handler: async (ctx, args) => {
      const keyAction = args.clear_api_key ? "清除密钥" : args.api_key?.trim() ? "更新密钥" : "保留密钥";
      return audited(
        ctx,
        {
          module: "settings",
          action: "更新外部配音设置",
          targetType: "media-provider",
          detail: `preset=${args.preset ?? "unchanged"}, enabled=${args.enabled ?? "unchanged"}, ${keyAction}`,
        },
        async () => {
          try {
            const view = saveExternalAudioSettings(ctx.paths.data, args, getSyncMediaRuntimeStats(ctx.paths.data, "audio"));
            ctx.invalidateQueries(["external-audio-settings"]);
            return view;
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  probeExternalAudioProvider: defineAction({
    description: "探测当前已配置的外部配音端点连通性与鉴权状态，返回延迟与就绪度（不触发计费生成）。",
    request: z.strictObject({}),
    response: externalSyncProbeResultSchema,
    handler: async (ctx) => probeExternalAudioProvider(ctx.paths.data),
  }),

  generateExternalAudio: defineAction({
    description:
      "调用已启用的外部配音接口生成音频。受超时、并发与每日/会话请求上限保护；相同规范化参数命中本地 sha256 缓存时不重复外呼。本地限定素材默认禁止外传。",
    request: externalAudioGenerateRequestSchema,
    response: externalMediaGenerateResultSchema,
    handler: async (ctx, args) => {
      return audited(
        ctx,
        {
          module: "media-provider",
          action: "生成外部配音",
          targetType: "media-audio",
          detail: `idempotency_key=${args.idempotency_key}`,
        },
        async () => {
          try {
            return await generateExternalAudio(ctx.paths.data, args, { deliverablesDir: ctx.paths.deliverables });
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  getExternalImageSettings: defineAction({
    description:
      "读取外部图片生成设置（脱敏只读视图，永不返回明文 API Key）及可用供应商预设清单、今日与本会话请求占用。",
    readOnly: true,
    request: z.strictObject({}),
    response: z.strictObject({
      settings: externalImageSettingsViewSchema,
      presets: z.array(syncMediaPresetMetaSchema),
    }),
    handler: (ctx) => {
      const settings = readImageSettingsViewWithStats(ctx.paths.data);
      return { settings, presets: imagePresetCatalog };
    },
  }),

  updateExternalImageSettings: defineAction({
    description:
      "更新外部图片生成配置与本机隔离密钥（api_key 写入本机 0o600 密钥文件，永不写入 SQLite/日志/备份；不传 api_key 则保留原密钥，传 clear_api_key: true 清除）。",
    request: externalImageSettingsPatchSchema,
    response: externalImageSettingsViewSchema,
    handler: async (ctx, args) => {
      const keyAction = args.clear_api_key ? "清除密钥" : args.api_key?.trim() ? "更新密钥" : "保留密钥";
      return audited(
        ctx,
        {
          module: "settings",
          action: "更新外部图片生成设置",
          targetType: "media-provider",
          detail: `preset=${args.preset ?? "unchanged"}, enabled=${args.enabled ?? "unchanged"}, ${keyAction}`,
        },
        async () => {
          try {
            const view = saveExternalImageSettings(ctx.paths.data, args, getSyncMediaRuntimeStats(ctx.paths.data, "image"));
            ctx.invalidateQueries(["external-image-settings"]);
            return view;
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),

  probeExternalImageProvider: defineAction({
    description: "探测当前已配置的外部图片生成端点连通性与鉴权状态，返回延迟与就绪度（不触发计费生成）。",
    request: z.strictObject({}),
    response: externalSyncProbeResultSchema,
    handler: async (ctx) => probeExternalImageProvider(ctx.paths.data),
  }),

  generateExternalImage: defineAction({
    description:
      "调用已启用的外部图片接口生成静帧。受超时、并发与每日/会话请求上限保护；相同规范化参数命中本地 sha256 缓存时不重复外呼。返回的下载 URL 必须通过 SSRF 校验。本地限定素材默认禁止外传。",
    request: externalImageGenerateRequestSchema,
    response: externalMediaGenerateResultSchema,
    handler: async (ctx, args) => {
      return audited(
        ctx,
        {
          module: "media-provider",
          action: "生成外部图片",
          targetType: "media-image",
          detail: `idempotency_key=${args.idempotency_key}`,
        },
        async () => {
          try {
            return await generateExternalImage(ctx.paths.data, args, { deliverablesDir: ctx.paths.deliverables });
          } catch (err) {
            throw new BusinessError(err instanceof Error ? err.message : String(err));
          }
        },
      );
    },
  }),
};
