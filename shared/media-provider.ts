import { z } from "zod";

export const MEDIA_PROVIDER_PRESET_IDS = [
  "disabled",
  "openai-compatible",
  "kling",
  "runway",
  "veo",
  "seedance",
  "custom-http",
] as const;

export const mediaProviderPresetIdSchema = z.enum(MEDIA_PROVIDER_PRESET_IDS);
export type MediaProviderPresetId = z.infer<typeof mediaProviderPresetIdSchema>;

export const MEDIA_GENERATION_MODES = ["i2v", "t2v", "first_last_frame"] as const;
export const mediaGenerationModeSchema = z.enum(MEDIA_GENERATION_MODES);
export type MediaGenerationMode = z.infer<typeof mediaGenerationModeSchema>;

export const mediaProviderReadinessSchema = z.enum([
  "ready",
  "unconfigured",
  "disabled",
  "degraded",
]);
export type MediaProviderReadiness = z.infer<typeof mediaProviderReadinessSchema>;

export interface MediaProviderPresetMeta {
  id: MediaProviderPresetId;
  name: string;
  description: string;
  default_base_url: string;
  default_model: string;
  env_keys: readonly string[];
  supported_modes: readonly MediaGenerationMode[];
  submit_path: string;
  poll_path_template: string;
  cancel_path_template?: string;
  probe_path: string;
}

export const MEDIA_PROVIDER_PRESETS: Record<MediaProviderPresetId, MediaProviderPresetMeta> = {
  disabled: {
    id: "disabled",
    name: "未启用（纯本地路线）",
    description: "不调用外部视频模型，仅使用本机代码动效、分层 2.5D 或 3D 舞台路线。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v"],
    submit_path: "/videos/generations",
    poll_path_template: "/videos/generations/{id}",
    cancel_path_template: "/videos/generations/{id}/cancel",
    probe_path: "/models",
  },
  "openai-compatible": {
    id: "openai-compatible",
    name: "OpenAI 兼容视频网关",
    description: "支持标准 Bearer 鉴权与 /videos/generations 接口的聚合网关或自建代理。",
    default_base_url: "https://api.openai.com/v1",
    default_model: "sora-2",
    env_keys: ["FORMA_VIDEO_API_KEY", "OPENAI_API_KEY"],
    supported_modes: ["i2v", "t2v", "first_last_frame"],
    submit_path: "/videos/generations",
    poll_path_template: "/videos/generations/{id}",
    cancel_path_template: "/videos/generations/{id}/cancel",
    probe_path: "/models",
  },
  kling: {
    id: "kling",
    name: "可灵 Kling",
    description: "适合角色表演与图生视频（I2V）关键镜头，支持首尾帧控制。",
    default_base_url: "https://api.klingai.com/v1",
    default_model: "kling-v2-master",
    env_keys: ["KLING_API_KEY", "FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v", "t2v", "first_last_frame"],
    submit_path: "/videos/image2video",
    poll_path_template: "/videos/image2video/{id}",
    probe_path: "/videos/image2video",
  },
  runway: {
    id: "runway",
    name: "Runway Gen",
    description: "电影感高动态镜头与首帧锚定表演。",
    default_base_url: "https://api.dev.runwayml.com/v1",
    default_model: "gen4_turbo",
    env_keys: ["RUNWAYML_API_SECRET", "RUNWAY_API_KEY", "FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v", "t2v"],
    submit_path: "/image_to_video",
    poll_path_template: "/tasks/{id}",
    cancel_path_template: "/tasks/{id}",
    probe_path: "/organization",
  },
  veo: {
    id: "veo",
    name: "Google Veo（兼容网关）",
    description: "通过 HTTPS 兼容网关接入 Veo 图生视频 / 文生视频能力。",
    default_base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
    default_model: "veo-3.0-generate-preview",
    env_keys: ["GEMINI_API_KEY", "GOOGLE_API_KEY", "FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v", "t2v"],
    submit_path: "/videos/generations",
    poll_path_template: "/videos/generations/{id}",
    probe_path: "/models",
  },
  seedance: {
    id: "seedance",
    name: "即梦 / Seedance（方舟兼容）",
    description: "适合多主体动态与首尾帧过渡镜头。",
    default_base_url: "https://ark.cn-beijing.volces.com/api/v3",
    default_model: "doubao-seedance-1-0-pro",
    env_keys: ["ARK_API_KEY", "SEEDANCE_API_KEY", "FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v", "t2v", "first_last_frame"],
    submit_path: "/contents/generations/tasks",
    poll_path_template: "/contents/generations/tasks/{id}",
    cancel_path_template: "/contents/generations/tasks/{id}",
    probe_path: "/models",
  },
  "custom-http": {
    id: "custom-http",
    name: "自定义 OpenAI 兼容端点",
    description: "手动填写 HTTPS 基础地址与模型名，按标准 Bearer JSON 协议调用。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_VIDEO_API_KEY"],
    supported_modes: ["i2v", "t2v", "first_last_frame"],
    submit_path: "/videos/generations",
    poll_path_template: "/videos/generations/{id}",
    cancel_path_template: "/videos/generations/{id}/cancel",
    probe_path: "/models",
  },
};

export const MEDIA_PROVIDER_PRESET_LIST: readonly MediaProviderPresetMeta[] =
  MEDIA_PROVIDER_PRESET_IDS.map((id) => MEDIA_PROVIDER_PRESETS[id]);

export const mediaProviderPresetMetaSchema = z.object({
  id: mediaProviderPresetIdSchema,
  name: z.string(),
  description: z.string(),
  default_base_url: z.string(),
  default_model: z.string(),
  env_keys: z.array(z.string()),
  supported_modes: z.array(mediaGenerationModeSchema),
});

export const externalVideoSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  preset: mediaProviderPresetIdSchema.default("disabled"),
  base_url: z.string().max(500).default(""),
  model: z.string().max(200).default(""),
  default_mode: mediaGenerationModeSchema.default("i2v"),
  timeout_sec: z.number().int().min(5).max(600).default(120),
  max_concurrency: z.number().int().min(1).max(5).default(2),
  daily_budget_usd: z.number().min(0).max(10_000).default(10),
  estimated_cost_per_clip_usd: z.number().min(0).max(500).default(0.5),
  prefer_route_auto: z.boolean().default(true),
});

export type ExternalVideoSettings = z.infer<typeof externalVideoSettingsSchema>;

export const DEFAULT_EXTERNAL_VIDEO_SETTINGS: ExternalVideoSettings =
  externalVideoSettingsSchema.parse({});

export const externalVideoSettingsPatchSchema = z.strictObject({
  enabled: z.boolean().optional(),
  preset: mediaProviderPresetIdSchema.optional(),
  base_url: z.string().max(500).optional(),
  model: z.string().max(200).optional(),
  default_mode: mediaGenerationModeSchema.optional(),
  timeout_sec: z.number().int().min(5).max(600).optional(),
  max_concurrency: z.number().int().min(1).max(5).optional(),
  daily_budget_usd: z.number().min(0).max(10_000).optional(),
  estimated_cost_per_clip_usd: z.number().min(0).max(500).optional(),
  prefer_route_auto: z.boolean().optional(),
  api_key: z.string().max(512).optional(),
  clear_api_key: z.boolean().optional(),
});

export type ExternalVideoSettingsPatch = z.infer<typeof externalVideoSettingsPatchSchema>;

export const apiKeySourceSchema = z.enum(["env", "secrets-file", "none"]);
export type ApiKeySource = z.infer<typeof apiKeySourceSchema>;

export const externalVideoSettingsViewSchema = externalVideoSettingsSchema.extend({
  has_api_key: z.boolean(),
  api_key_source: apiKeySourceSchema,
  api_key_masked: z.string().nullable(),
  daily_spend_usd: z.number().min(0),
  active_jobs: z.number().int().min(0),
  readiness: mediaProviderReadinessSchema,
  readiness_detail: z.string(),
});

export type ExternalVideoSettingsView = z.infer<typeof externalVideoSettingsViewSchema>;

export const externalVideoProbeResultSchema = z.object({
  ok: z.boolean(),
  status: mediaProviderReadinessSchema,
  latency_ms: z.number().int().nonnegative(),
  http_status: z.number().int().optional(),
  detail: z.string(),
  endpoint: z.string().optional(),
});

export type ExternalVideoProbeResult = z.infer<typeof externalVideoProbeResultSchema>;

export const MEDIA_JOB_STATUSES = [
  "queued",
  "submitting",
  "submitted",
  "polling",
  "downloading",
  "succeeded",
  "failed",
  "canceled",
] as const;

export const mediaJobStatusSchema = z.enum(MEDIA_JOB_STATUSES);
export type MediaJobStatus = z.infer<typeof mediaJobStatusSchema>;

export const mediaJobRecordSchema = z.object({
  job_id: z.string().min(1),
  idempotency_key: z.string().min(1),
  provider_preset: mediaProviderPresetIdSchema,
  model: z.string(),
  mode: mediaGenerationModeSchema,
  status: mediaJobStatusSchema,
  remote_job_id: z.string().optional(),
  remote_status: z.string().optional(),
  download_url: z.string().optional(),
  output_path: z.string().optional(),
  estimated_cost_usd: z.number().min(0),
  created_at: z.string(),
  updated_at: z.string(),
  error: z.string().optional(),
  attempts: z.number().int().nonnegative(),
});

export type MediaJobRecord = z.infer<typeof mediaJobRecordSchema>;

export const mediaJobSubmitRequestSchema = z.strictObject({
  idempotency_key: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(4000),
  mode: mediaGenerationModeSchema.optional(),
  image_url: z.string().trim().max(2000).optional(),
  last_frame_url: z.string().trim().max(2000).optional(),
  duration_sec: z.number().min(1).max(30).optional(),
  aspect_ratio: z.string().trim().max(32).optional(),
  model: z.string().trim().max(200).optional(),
  output_dir: z.string().trim().max(400).optional(),
  estimated_cost_usd: z.number().min(0).max(500).optional(),
});

export type MediaJobSubmitRequest = z.infer<typeof mediaJobSubmitRequestSchema>;

export const MEDIA_MODALITIES = ["video", "audio", "image"] as const;
export const mediaModalitySchema = z.enum(MEDIA_MODALITIES);
export type MediaModality = z.infer<typeof mediaModalitySchema>;

export const SYNC_MEDIA_PRESET_IDS = ["disabled", "openai-compatible", "custom-http"] as const;
export const syncMediaPresetIdSchema = z.enum(SYNC_MEDIA_PRESET_IDS);
export type SyncMediaPresetId = z.infer<typeof syncMediaPresetIdSchema>;

export const AUDIO_RESPONSE_FORMATS = ["mp3", "wav", "ogg", "flac"] as const;
export const audioResponseFormatSchema = z.enum(AUDIO_RESPONSE_FORMATS);
export type AudioResponseFormat = z.infer<typeof audioResponseFormatSchema>;

export const IMAGE_RESPONSE_FORMATS = ["b64_json", "url"] as const;
export const imageResponseFormatSchema = z.enum(IMAGE_RESPONSE_FORMATS);
export type ImageResponseFormat = z.infer<typeof imageResponseFormatSchema>;

export const IMAGE_QUALITIES = ["standard", "hd", "low", "medium", "high", "auto"] as const;
export const imageQualitySchema = z.enum(IMAGE_QUALITIES);
export type ImageQuality = z.infer<typeof imageQualitySchema>;

export interface SyncMediaPresetMeta {
  id: SyncMediaPresetId;
  name: string;
  description: string;
  default_base_url: string;
  default_model: string;
  env_keys: readonly string[];
  submit_path: string;
  probe_path: string;
}

export const AUDIO_PROVIDER_PRESETS: Record<SyncMediaPresetId, SyncMediaPresetMeta> = {
  disabled: {
    id: "disabled",
    name: "未启用（纯本地路线）",
    description: "不调用外部配音接口，旁白仍可在工作台外制作后作为独立音轨交付。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_TTS_API_KEY", "FORMA_AUDIO_API_KEY"],
    submit_path: "/audio/speech",
    probe_path: "/models",
  },
  "openai-compatible": {
    id: "openai-compatible",
    name: "OpenAI 兼容配音网关",
    description: "支持标准 Bearer 鉴权与 /audio/speech 接口的聚合网关或自建代理。",
    default_base_url: "https://api.openai.com/v1",
    default_model: "tts-1",
    env_keys: ["FORMA_TTS_API_KEY", "FORMA_AUDIO_API_KEY", "OPENAI_API_KEY"],
    submit_path: "/audio/speech",
    probe_path: "/models",
  },
  "custom-http": {
    id: "custom-http",
    name: "自定义 OpenAI 兼容端点",
    description: "手动填写 HTTPS 基础地址、模型名与可选提交路径，按标准 Bearer JSON 协议调用。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_TTS_API_KEY", "FORMA_AUDIO_API_KEY"],
    submit_path: "/audio/speech",
    probe_path: "/models",
  },
};

export const IMAGE_PROVIDER_PRESETS: Record<SyncMediaPresetId, SyncMediaPresetMeta> = {
  disabled: {
    id: "disabled",
    name: "未启用（纯本地路线）",
    description: "不调用外部图片生成接口，静帧仍由本机草图、画布或三维舞台产出。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_IMAGE_API_KEY"],
    submit_path: "/images/generations",
    probe_path: "/models",
  },
  "openai-compatible": {
    id: "openai-compatible",
    name: "OpenAI 兼容图片网关",
    description: "支持标准 Bearer 鉴权与 /images/generations 接口的聚合网关或自建代理。",
    default_base_url: "https://api.openai.com/v1",
    default_model: "dall-e-3",
    env_keys: ["FORMA_IMAGE_API_KEY", "OPENAI_API_KEY"],
    submit_path: "/images/generations",
    probe_path: "/models",
  },
  "custom-http": {
    id: "custom-http",
    name: "自定义 OpenAI 兼容端点",
    description: "手动填写 HTTPS 基础地址、模型名与可选提交路径，按标准 Bearer JSON 协议调用。",
    default_base_url: "",
    default_model: "",
    env_keys: ["FORMA_IMAGE_API_KEY"],
    submit_path: "/images/generations",
    probe_path: "/models",
  },
};

export const AUDIO_PROVIDER_PRESET_LIST: readonly SyncMediaPresetMeta[] =
  SYNC_MEDIA_PRESET_IDS.map((id) => AUDIO_PROVIDER_PRESETS[id]);
export const IMAGE_PROVIDER_PRESET_LIST: readonly SyncMediaPresetMeta[] =
  SYNC_MEDIA_PRESET_IDS.map((id) => IMAGE_PROVIDER_PRESETS[id]);

const extraHeadersSchema = z.record(z.string().max(80), z.string().max(500)).optional();

export const externalAudioSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  preset: syncMediaPresetIdSchema.default("disabled"),
  base_url: z.string().max(500).default(""),
  model: z.string().max(200).default(""),
  voice: z.string().max(80).default("alloy"),
  response_format: audioResponseFormatSchema.default("mp3"),
  speed: z.number().min(0.25).max(4).default(1),
  timeout_sec: z.number().int().min(5).max(180).default(60),
  max_concurrency: z.number().int().min(1).max(5).default(2),
  daily_request_budget: z.number().int().min(0).max(10_000).default(50),
  session_request_budget: z.number().int().min(0).max(1_000).default(20),
  submit_path: z.string().max(200).default(""),
  extra_headers: extraHeadersSchema,
});
export type ExternalAudioSettings = z.infer<typeof externalAudioSettingsSchema>;
export const DEFAULT_EXTERNAL_AUDIO_SETTINGS: ExternalAudioSettings =
  externalAudioSettingsSchema.parse({});

export const externalImageSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  preset: syncMediaPresetIdSchema.default("disabled"),
  base_url: z.string().max(500).default(""),
  model: z.string().max(200).default(""),
  size: z.string().max(32).default("1024x1024"),
  quality: imageQualitySchema.default("standard"),
  response_format: imageResponseFormatSchema.default("b64_json"),
  timeout_sec: z.number().int().min(5).max(180).default(60),
  max_concurrency: z.number().int().min(1).max(5).default(2),
  daily_request_budget: z.number().int().min(0).max(10_000).default(50),
  session_request_budget: z.number().int().min(0).max(1_000).default(20),
  submit_path: z.string().max(200).default(""),
  extra_headers: extraHeadersSchema,
});
export type ExternalImageSettings = z.infer<typeof externalImageSettingsSchema>;
export const DEFAULT_EXTERNAL_IMAGE_SETTINGS: ExternalImageSettings =
  externalImageSettingsSchema.parse({});

export const externalAudioSettingsPatchSchema = z.strictObject({
  enabled: z.boolean().optional(),
  preset: syncMediaPresetIdSchema.optional(),
  base_url: z.string().max(500).optional(),
  model: z.string().max(200).optional(),
  voice: z.string().max(80).optional(),
  response_format: audioResponseFormatSchema.optional(),
  speed: z.number().min(0.25).max(4).optional(),
  timeout_sec: z.number().int().min(5).max(180).optional(),
  max_concurrency: z.number().int().min(1).max(5).optional(),
  daily_request_budget: z.number().int().min(0).max(10_000).optional(),
  session_request_budget: z.number().int().min(0).max(1_000).optional(),
  submit_path: z.string().max(200).optional(),
  extra_headers: extraHeadersSchema,
  api_key: z.string().max(512).optional(),
  clear_api_key: z.boolean().optional(),
});
export type ExternalAudioSettingsPatch = z.infer<typeof externalAudioSettingsPatchSchema>;

export const externalImageSettingsPatchSchema = z.strictObject({
  enabled: z.boolean().optional(),
  preset: syncMediaPresetIdSchema.optional(),
  base_url: z.string().max(500).optional(),
  model: z.string().max(200).optional(),
  size: z.string().max(32).optional(),
  quality: imageQualitySchema.optional(),
  response_format: imageResponseFormatSchema.optional(),
  timeout_sec: z.number().int().min(5).max(180).optional(),
  max_concurrency: z.number().int().min(1).max(5).optional(),
  daily_request_budget: z.number().int().min(0).max(10_000).optional(),
  session_request_budget: z.number().int().min(0).max(1_000).optional(),
  submit_path: z.string().max(200).optional(),
  extra_headers: extraHeadersSchema,
  api_key: z.string().max(512).optional(),
  clear_api_key: z.boolean().optional(),
});
export type ExternalImageSettingsPatch = z.infer<typeof externalImageSettingsPatchSchema>;

const syncProviderViewFields = {
  has_api_key: z.boolean(),
  api_key_source: apiKeySourceSchema,
  api_key_masked: z.string().nullable(),
  daily_requests: z.number().int().min(0),
  session_requests: z.number().int().min(0),
  active_jobs: z.number().int().min(0),
  readiness: mediaProviderReadinessSchema,
  readiness_detail: z.string(),
};

export const externalAudioSettingsViewSchema = externalAudioSettingsSchema.extend(syncProviderViewFields);
export type ExternalAudioSettingsView = z.infer<typeof externalAudioSettingsViewSchema>;

export const externalImageSettingsViewSchema = externalImageSettingsSchema.extend(syncProviderViewFields);
export type ExternalImageSettingsView = z.infer<typeof externalImageSettingsViewSchema>;

export const externalSyncProbeResultSchema = externalVideoProbeResultSchema;
export type ExternalSyncProbeResult = ExternalVideoProbeResult;

const localOnlyGuardFields = {
  contains_local_only: z.boolean().optional(),
  allow_local_only_upload: z.boolean().optional(),
  force_refresh: z.boolean().optional(),
  output_dir: z.string().trim().max(400).optional(),
};

export const externalAudioGenerateRequestSchema = z.strictObject({
  idempotency_key: z.string().trim().min(1).max(160),
  input: z.string().trim().min(1).max(4000),
  model: z.string().trim().max(200).optional(),
  voice: z.string().trim().max(80).optional(),
  response_format: audioResponseFormatSchema.optional(),
  speed: z.number().min(0.25).max(4).optional(),
  ...localOnlyGuardFields,
});
export type ExternalAudioGenerateRequest = z.infer<typeof externalAudioGenerateRequestSchema>;

export const externalImageGenerateRequestSchema = z.strictObject({
  idempotency_key: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(4000),
  model: z.string().trim().max(200).optional(),
  size: z.string().trim().max(32).optional(),
  quality: imageQualitySchema.optional(),
  response_format: imageResponseFormatSchema.optional(),
  ...localOnlyGuardFields,
});
export type ExternalImageGenerateRequest = z.infer<typeof externalImageGenerateRequestSchema>;

export const externalMediaGenerateResultSchema = z.object({
  cache_hit: z.boolean(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  path: z.string().min(1),
  bytes: z.number().int().positive(),
  mime: z.string().min(1),
  format: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type ExternalMediaGenerateResult = z.infer<typeof externalMediaGenerateResultSchema>;

export const syncMediaPresetMetaSchema = z.object({
  id: syncMediaPresetIdSchema,
  name: z.string(),
  description: z.string(),
  default_base_url: z.string(),
  default_model: z.string(),
  env_keys: z.array(z.string()),
});

/**
 * Pure masking helper: never returns full key, safe for UI/API readback.
 */
export function maskApiKey(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (value.length <= 4) return "••••";
  if (value.length <= 8) return `••••${value.slice(-4)}`;
  const prefix = value.slice(0, 3);
  const suffix = value.slice(-4);
  return `${prefix}••••${suffix}`;
}
