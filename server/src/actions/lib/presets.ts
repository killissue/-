// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { z } from "../../../../runtime/actions";
import { materialColorIntegration } from "../../../../shared/local-capabilities";
import { capabilityInput } from "./capability";

// Modern Web Guidance：知识面已接通（V0.2）。新装按此预置；已存在的旧记录由 seedPresets 定向更新到此口径（按 slug，不新增重复）
export const MWG_CAPABILITY: z.infer<typeof capabilityInput> = {
  slug: "modern-web-guidance",
  name: "Modern Web Guidance",
  description:
    "Google 出的现代 Web 最佳实践技能包：209 篇专家指南做成可离线检索的知识库，编程智能体写前端前先查规范再下手。导演台已接通其知识面：指南索引内置可搜、场景可挂载、任务包带引用路径。",
  version: "4dd9683 (v1.0.0)",
  repo_url: "https://github.com/GoogleChrome/modern-web-guidance",
  license: "Apache-2.0",
  attribution: "Modern Web Guidance — GoogleChrome，Apache License 2.0",
  kind: "knowledge-base",
  interfaces: [
    { face: "skill", note: "路由 SKILL.md + guides/ 指南库（纯 Markdown，文件名 slug 即 id）" },
    { face: "cli", note: "npx modern-web-guidance：search / retrieve / list / legacy-scan，离线可用" },
    {
      face: "file",
      note: "知识面接通口径：209 篇指南索引内置于导演台（listGuides 按 id / 分类 / 标题 / 摘要可搜），场景卡可挂载指南，任务包 scenes[].guides 带 { id, title, path: guides/<id>.md }，执行侧按路径读工作区 guides/ 全文",
    },
  ],
  inputs: "场景文本（意图 why / 约束 / 图层内容）做关键词匹配推荐，或 2–5 词的动作型查询（动词 + UI/平台对象）直接搜索引",
  outputs: "任务包 scenes[].guides 引用（id / title / path），执行侧按 path 读取的指南全文（Markdown）",
  checks: [
    "给场景挂一篇指南后导出任务包，核对该场 guides 段含 id 与 path=guides/<id>.md；移除后 guides 为空数组",
    "指南库索引共 209 篇，搜 animation 能命中 ui-behaviors / css 相关指南",
    "交付说明须披露所用的指南（固定格式）",
    "legacy-scan 命中后逐条 Verify：按 keepWhen/dropWhen 剔除误报再改",
  ],
  triggers: ["Web 规范", "前端", "Baseline", "无障碍", "性能"],
  status: "wired",
  notes:
    "已接通（知识面）：指南索引内置可搜、场景可挂载、任务包带引用路径、执行侧按路径读全文。纯知识面不执行代码；CLI 的 legacy-scan 仍为手动调用。",
};

// viz3d / 67js：MCP 面已接通（V0.3）。接通证据为 2026-11-14 本机实测原文，直接引用、不改写数字。
export const VIZ3D_EVIDENCE =
  "2026-11-14 本机实测：@codepawlhq/67js 以 67js-mcp --backend cpu --jobs 指向 ~/workspace/creative-harness/viz3d-run/jobs 启动；initialize 返回 67js-scene 0.19.0;tools/list 实测 24 个工具；文档原例配方 scene_create 成功（revision 0，计数 nodes 2 / parts 1 / geometries 1);scene_look 出 PNG 15235 字节（SwiftShader CPU 渲染），目检画面与配方一致；scene_dispose 正常。证据文件 viz3d-run/smoke-result.json 与 look.png。前置条件：npx playwright install chrome。";

// V0.3 第二刀端到端复验证据原文（直接引用，不改写数字）：scene_review 多机位网格 + scene_render_submit 静帧任务
export const VIZ3D_E2E_EVIDENCE =
  "同日端到端复验：scene_review 三机位（Front/Side/Top）网格图 PNG 37824 字节，目检三视图与标签正确；scene_render_submit 静帧任务 960×540，jobId d98beb3c-16e3-4aac-8877-11ebf8949486，状态 queued→running→completed，产物 frame-0.png 28954 字节。证据 viz3d-run/e2e/e2e-result.json、review.png、render.png。环境注记：渲染 Chrome 须位于 /opt/google/chrome（本机为指向 viz3d-run/chrome-linux64 的符号链接，Chrome 157.0.8103.78）；共享 playwright 缓存曾被清理，不可依赖。";

export const VIZ3D_CAPABILITY: z.infer<typeof capabilityInput> = {
  slug: "viz3d",
  name: "viz3d 三维可视化",
  description:
    "把任意题材做成 3D 影片/应用/课程的智能体技能插件包；渲染引擎 67js 在独立仓库，经 MCP 驱动，场景以 JSON 配方（67js.scene）描述。导演台已接通其 MCP 面：项目级「三维配方」记录可生成并按契约校验配方，执行侧经 67js-mcp 的 scene_create / scene_look / scene_review / scene_render_submit 驱动引擎。",
  version: "288a1f3 · 67js 0.19.0",
  repo_url: "https://github.com/codepawl/viz3d",
  license: "MIT",
  attribution: "Copyright (c) 2026 CodePawl",
  kind: "skill-pack",
  interfaces: [
    { face: "skill", note: "visualize-in-3d SKILL.md + references 按需读" },
    {
      face: "mcp",
      note: "已接通（MCP 面）：67js-mcp --backend cpu --jobs <工作区目录> 启动（任务目录只在启动时定，工具调用传不了路径）；核心工具 scene_create（配方 → 会话）/ scene_apply（带修订号原子修改）/ scene_look（PNG 预览）/ scene_review（多机位审核网格）/ scene_render_submit（渲染任务，单任务 ≤60 秒且 ≤900 帧），实测 tools/list 共 24 个工具",
    },
    { face: "file", note: "67js.scene 配方 JSON（三表 id 引用：geometries / materials / nodes）、计划文件（plan file）、lessons 经验文件；导演台「三维配方」记录存配方全文，任务包只带 id 与三表计数引用" },
  ],
  inputs: "题材 brief、模式（film / app / lesson / book / game）；或导演台项目级三维配方记录（67js.scene JSON，经服务端契约校验）",
  outputs: "视频 mp4、recipe.json 配方、审核网格图、PNG 预览（scene_look）",
  checks: [
    "以任意项目配方调用 scene_create + scene_look，PNG 内容与配方一致",
    VIZ3D_EVIDENCE,
    VIZ3D_E2E_EVIDENCE,
    "自检帧闭环：frame-guard 测量 + 联系表目检，CHECK/FIX 最多 3 轮",
    "compare-look 风格闸门：亮度/饱和度/色相偏离参考即失败",
    "主体须占默认视图 ≥1/3，单色覆盖不得超 1/4 帧",
  ],
  triggers: ["三维", "3D", "3D 影片", "场景配方", "visualize"],
  status: "wired",
  notes: `已接通（MCP 面）。${VIZ3D_EVIDENCE} ${VIZ3D_E2E_EVIDENCE}`,
};

export const PRESET_CAPABILITIES: z.infer<typeof capabilityInput>[] = [
  {
    slug: "open-design",
    name: "OpenDesign",
    description:
      "本地优先的设计工作台：把技能、设计模板与设计系统（DESIGN.md）拼装成提示词，驱动本地已装的编程智能体 CLI 产出真实文件。",
    version: "59e4f2a",
    repo_url: "https://github.com/nexu-io/open-design",
    license: "Apache-2.0",
    attribution: "OpenDesign — nexu-io/open-design，Apache License 2.0",
    kind: "skill-pack",
    interfaces: [
      { face: "skill", note: "SKILL.md 技能目录，宿主智能体按 description 触发" },
      { face: "file", note: "DESIGN.md 设计系统契约（九节结构）+ tokens.css" },
    ],
    inputs: "创作简报、技能名、DESIGN.md 设计系统",
    outputs: "项目目录中的真实 HTML/CSS 文件与预览",
    checks: [
      "DESIGN.md 九节契约由 TypeScript schema 机器校验",
      "产物为项目目录里的规范文件，预览跟着文件走",
    ],
    triggers: ["设计", "原型", "DESIGN.md", "视觉设计", "deck"],
    status: "registered-manual",
    notes: "V0.1 仅登记，执行由 Muse 在任务中手动完成。",
  },
  VIZ3D_CAPABILITY,
  {
    slug: "motion-harness",
    name: "MotionHarness",
    description:
      "给视频智能体装上眼睛和手的工具带：时间轴抽成数据，提供抽帧、DOM 探针、运动/音频量化检查与渲染收据。",
    version: "4d5b5c1",
    repo_url: "https://github.com/luishenrich/motion-harness",
    license: "MIT",
    attribution: "Copyright (c) 2026 Luis Henrich-Bandis, HBW Software UG",
    kind: "skill-pack",
    interfaces: [
      { face: "skill", note: "5 份 SKILL.md（主循环 / feedback / sound / mograph / deliver）" },
      { face: "file", note: "Timeline 时间轴数据 + AudioCue 声音 cue 数据（全项目时间数字只存一处）" },
    ],
    inputs: "Timeline 时间轴、harness.config.ts、设计 token 表",
    outputs: "检查帧联系表、改前改后差异图、交付 manifest 与命令收据",
    checks: [
      "按数字校验：逐帧差分运动曲线对照 rules（最短场景时长、转场帧上限、保持帧区间、文字最短停留）",
      "声音量化：综合 LUFS 与真峰值对照平台规格（-14 LUFS / -1 dBTP），剪切点与节拍网格偏差",
      "DOM 探针实测元素位置/可见性/颜色，不靠手打坐标",
    ],
    triggers: ["时间轴", "抽帧", "动效校验", "声音 cue", "节拍"],
    status: "registered-manual",
    notes: "可选依赖 Remotion 为单独许可；用其自带 native 引擎可绕开。V0.1 仅登记。",
  },
  MWG_CAPABILITY,
];

// 设计系统库能力记录：按 slug 幂等补入（能力表非空时 seedPresets 的批量预置不跑，故单独一条）
export const DESIGN_SYSTEM_CAPABILITY: z.infer<typeof capabilityInput> = {
  slug: "open-design-design-systems",
  name: "OpenDesign 设计系统库",
  description:
    "OpenDesign 仓库内置的 152 套设计系统契约（DESIGN.md + token 文件），已搬入工作区 design-systems/ 目录。导演台内置只读索引（名称 / 类别 / 主色 / 主字体，可搜索），项目点选一套后，任务包按路径真实引用本地契约文件。",
  version: "59e4f2a",
  repo_url: "https://github.com/nexu-io/open-design",
  license: "Apache-2.0",
  attribution:
    "OpenDesign 设计系统库 — nexu-io/open-design，Apache License 2.0；各包品牌名（如 Apple、Stripe）仅为风格来源标识，不代表品牌授权或背书，产出不得冒充该品牌本身。",
  kind: "library",
  interfaces: [
    {
      face: "file",
      note: "工作区 design-systems/<id>/DESIGN.md + design-tokens.json 本地契约文件（2 套只有 tokens.css，按实存文件引用）；导演台内置 152 套只读索引供点选",
    },
  ],
  inputs: "项目在选择器中的选择（designSystemId）",
  outputs:
    "任务包顶层 designSystem 引用 { id, name, source, designMd, tokens }，执行侧按路径读取 DESIGN.md 契约产出",
  checks: [
    "给项目选一套设计系统后导出任务包，检查 designSystem.id 与 designMd / tokens 路径正确",
    "清空项目选择后导出任务包，designSystem 引用消失、恢复未选现状",
    "索引搜索「AI」能筛出 AI & LLM 类的包（如 claude、openai）",
  ],
  triggers: ["设计系统", "DESIGN.md", "风格契约", "设计库"],
  status: "wired",
  notes:
    "已接通：项目可选、任务包真实引用本地契约文件、执行侧按路径读取 DESIGN.md。索引为外部库快照（版本锚定 59e4f2a），在导演台内只读不可编辑；索引另含 Google 官方 Material Design 3 一套（独立来源口径，不属 OpenDesign）。",
};

// 原执行环境曾验证外部生成配色。本机应用提供配色 JSON 导入。
export const MATERIAL_COLOR_EVIDENCE =
  "2026-11-14 本机实测：@material/material-color-utilities@0.3.0（Apache-2.0，目录 ~/workspace/creative-harness/color-run），种子 #6750A4 生成 light primary #65558F / primaryContainer #E9DDFF / surface #FDF7FF、dark primary #CFBDFE / surface #141218，证据 scheme-evidence.json；注意最新版 ESM 构建在 Node 下有内部导入缺陷，固定用 0.3.0 CJS。";

export const MATERIAL_COLOR_CHECK =
  "以任意种子色在执行侧生成明暗两套完整方案，导入项目后进入任务包 design.colorSchemes；以种子 #6750A4 实测可生成（tonal-spot 变体），其中 secondary #625B71、dark surface #141218 与官方基线一致，primary 为 #65558F（2021 基线为 #6750A4）——tonal-spot 与 2021 基线存在系统性小差异，基线对照以 material-3 令牌为准，不宣称逐值复现";

export const MATERIAL_COLOR_CAPABILITY: z.infer<typeof capabilityInput> = {
  slug: materialColorIntegration.slug,
  name: "Material Color Utilities 配色算法",
  description: materialColorIntegration.description,
  version: "0.3.0",
  repo_url: "https://github.com/material-foundation/material-color-utilities",
  license: "Apache-2.0",
  attribution:
    "Material Color Utilities — material-foundation（Google），Apache License 2.0",
  kind: "library",
  interfaces: [
    {
      face: "skill",
      note: "技能/库（TypeScript）：@material/material-color-utilities@0.3.0 包（固定 CJS，最新版 ESM 构建在 Node 下有内部导入缺陷），Hct / TonalPalette / SchemeTonalSpot / DynamicScheme 等 API，执行侧本地调用",
    },
    {
      face: "file",
      note: "导入面：执行侧生成的 JSON {seed, variant?, light, dark} 粘贴导入导演台，服务端校验 seed 为 #RRGGBB 且明 / 暗各含 8 个核心角色（primary / onPrimary / primaryContainer / secondary / tertiary / error / surface / outline）且均为合法 hex 后，存为项目级配色方案记录，任务包以 design.colorSchemes [{id, seed, variant, light, dark}] 带入",
    },
  ],
  inputs: "一个种子色 hex（如 #6750A4）；执行侧生成后以 JSON {seed, variant?, light, dark} 导入项目",
  outputs: "项目级配色方案记录（明 / 暗两套角色色值，额外角色保留）；任务包 design.colorSchemes [{id, seed, variant, light, dark}]",
  checks: [MATERIAL_COLOR_CHECK],
  triggers: ["配色", "种子色", "色板", "Material", "tonal", "HCT"],
  status: materialColorIntegration.status,
  notes: `原执行环境的验证记录。${MATERIAL_COLOR_EVIDENCE}`,
};

// 创作链缺环补登记（声音 / 剪辑合成 / 发布分发）：三维体检「能力丰富」欠账补齐。
// 三条均为已在本机任务中实证过的真实流程，如实标「仅登记」，不标已接通；与上同批按 slug 幂等补入。
export const CHAIN_CAPABILITIES: z.infer<typeof capabilityInput>[] = [
  {
    slug: "procedural-audio-synthesis",
    name: "程序化音频合成（Web Audio / numpy）",
    description:
      "声音环节：以代码程序化合成音频——numpy 生成波形、包络与和声进行，Web Audio 渲染混音。不依赖录音与外部音频素材，为动画与短片产出配乐、音效与旁白混音底。",
    version: "",
    repo_url: "",
    license: "自有流程，无第三方代码",
    attribution: "本机工作流（numpy 合成 + Web Audio），无外部仓库",
    kind: "skill",
    interfaces: [
      {
        face: "skill",
        note: "技能：执行侧 Muse 在本机以 numpy / Web Audio 脚本合成音频，无外部服务调用",
      },
    ],
    inputs: "任务包的声音 cue 表（AudioCue 的时刻 / 时长 / 类型）与时长、情绪要求",
    outputs: "WAV / MP3 音频文件（配乐 / 音效 / 旁白混音底）",
    checks: [
      "生成一段音频后核对时长、采样率与峰值电平（如峰值约 -3 dBFS）",
      "试听确认节拍与情绪和画面时刻对齐",
    ],
    triggers: ["声音", "配乐", "音效", "BGM", "旁白", "音频合成"],
    status: "registered-manual",
    notes:
      "实证：蒙德里安穿梭 BGM（36s、112 BPM、纯合成、已交付）即由此流程产出。仅登记：接通口径为任务包 cue 表可直接驱动生成，排后续版本；当前由 Muse 在任务中手动执行。",
  },
  {
    slug: "ffmpeg-editing",
    name: "ffmpeg 剪辑合成",
    description:
      "剪辑合成环节：本机 ffmpeg 命令行完成视频段拼接、xfade 转场、音频轨混音与编码输出，把分段产物合成为可交付成片。",
    version: "8.1.2",
    repo_url: "ffmpeg.org",
    license: "LGPL 2.1+（视构建配置含 GPL 组件）",
    attribution: "FFmpeg — ffmpeg.org；本机 ffmpeg 8.1.2 已验",
    kind: "cli",
    interfaces: [
      { face: "cli", note: "CLI：本机 ffmpeg / ffprobe 命令行" },
    ],
    inputs: "帧序列 / 视频段 / 音频轨与合成参数（拼接、xfade 转场、混音、编码参数）",
    outputs: "成片 MP4（H.264 + AAC）",
    checks: [
      "ffprobe 核对成片时长、分辨率、编码（H.264 + AAC）与文件大小",
      "抽帧目检接缝与转场无跳变",
    ],
    triggers: ["剪辑", "合成", "拼接", "ffmpeg", "成片", "混音"],
    status: "registered-manual",
    notes:
      "实证：手机开机 57s 成片（六段拼接 + 配音混音）与蒙德里安完整版 v3（51.5s）均由本机 ffmpeg 合成交付。仅登记：由 Muse 在任务中手动调用。",
  },
  {
    slug: "muse-file-distribution",
    name: "Muse 文件存储分发",
    description:
      "发布分发环节：把成片等交付文件存入 Muse 内置存储，生成带有效期的下载链接供取用，是创作链的最后一环。",
    version: "",
    repo_url: "",
    license: "平台服务，无代码许可",
    attribution: "Muse 内置存储（平台服务）",
    kind: "platform-service",
    interfaces: [
      {
        face: "file",
        note: "文件：Muse 内置文件存储，存入后生成带有效期的下载链接",
      },
    ],
    inputs: "待分发文件",
    outputs: "带有效期的下载链接",
    checks: ["生成链接后核对到期时间，并实际打开验证可达"],
    triggers: ["发布", "分发", "下载链接", "交付文件", "存储"],
    status: "registered-manual",
    notes:
      "限制（如实）：链接有有效期、持链者皆可访问，链接不得转发；大文件与长期托管应走 Google Drive 等正式渠道（后续可另行登记）。仅登记：由 Muse 在任务中手动调用。",
  },
];

export const EXTRA_CAPABILITIES: z.infer<typeof capabilityInput>[] = [
  DESIGN_SYSTEM_CAPABILITY,
  MATERIAL_COLOR_CAPABILITY,
  ...CHAIN_CAPABILITIES,
];

export const PRESET_LESSONS: {
  rule: string;
  why: string;
  check_text: string;
  triggers: string[];
  status: "candidate" | "verified" | "failed";
  fail_reason: string;
  source_project: string;
}[] = [
  {
    rule: "拼接视频必须用上一段尾帧作下一段首帧链式生成",
    why: "独立生成的片段风格与构图漂移、无法无缝拼接",
    check_text: "相邻段接缝帧差 ≤2/255 量级且抽帧目检无跳变",
    triggers: ["尾帧", "拼接", "视频段"],
    status: "verified",
    fail_reason: "",
    source_project: "手机开机科普片",
  },
  {
    rule: "动画里所有运动相位必须由同一个主时钟推导",
    why: "独立时钟会让步频与位移脱节出现滑步",
    check_text: "步幅×步频/移动速度比值恒为 1.000（多帧采样）",
    triggers: ["主时钟", "步频", "滑步"],
    status: "candidate",
    fail_reason: "",
    source_project: "公共标志小人 · 过街片",
  },
  {
    rule: "六段视频各自独立文生视频再拼接",
    why: "曾设想六段开机片段各自独立生成、后期直接拼接成片，省去逐段衔接",
    check_text: "拼接后逐接缝抽帧目检构图、光照、主体位置是否一致",
    triggers: ["独立生成", "文生视频", "拼接"],
    status: "failed",
    fail_reason:
      "各段独立生成导致构图、光照、主体位置互不一致，成品无法拼接，只能推倒改链式生成",
    source_project: "手机开机科普片",
  },
];
