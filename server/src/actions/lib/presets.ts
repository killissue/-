// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { z } from "../../../../runtime/actions";
import { capabilityInput } from "./capability";
import storybookRoute from "../../../../shared/capabilities/forma-route-storybook-3d.json";
import paperBakeRoute from "../../../../shared/capabilities/forma-route-paper-bake-2d.json";
import referenceToonRoute from "../../../../shared/capabilities/forma-route-reference-toon-2d.json";

// Modern Web Guidance：知识面已接通（V0.2）。新装按此预置；已存在的旧记录由 seedPresets 定向更新到此口径（按 slug，不新增重复）
export const MWG_CAPABILITY: z.infer<typeof capabilityInput> = {
  slug: "modern-web-guidance",
  name: "Modern Web Guidance",
  description:
    "Google 出的现代 Web 最佳实践技能包：209 篇专家指南做成可离线检索的知识库，编程智能体写前端前先查规范再下手。Forma 已接通其知识面：指南索引内置可搜、场景可挂载、任务包带引用路径。",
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
      note: "知识面接通口径：209 篇指南索引内置于 Forma（listGuides 按 id / 分类 / 标题 / 摘要可搜），场景卡可挂载指南，任务包 scenes[].guides 带 { id, title, path: guides/<id>.md }，执行侧按路径读工作区 guides/ 全文",
    },
  ],
  inputs: "场景文本（意图 why / 约束 / 图层内容）做关键词匹配推荐，或 2–5 词的动作型查询（动词 + UI/平台对象）直接搜索引",
  outputs: "任务包 scenes[].guides 引用（id / title / path），执行侧按 path 读取的指南全文（Markdown）",
  contracts:[{
    id:"lookup-guide",effect:"ext:web-guide-lookup",dimension:"any",mode:"authored",
    accepts:["guide-query"],produces:["guide-index"],
    gives:"用 listGuides 查询内置网页设计指南，返回匹配的标识、标题和摘要。",
    applies_when:"需要核对具体网页交互、布局或无障碍问题，已有检索词。",
    boundary:"索引命中仅供参考。空结果可改词重查，不自动挂载指南或运行外部工具。",
    check:"核对 guides 数组中的 id 和摘要。total 表示全库数量，引用全文前另查文件是否存在。"
  }],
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

// Keep the historic slug for frozen references. Only the local adapter has this identity.
export const LOCAL_DELIVERY = {
  slug:"muse-file-distribution",version:"local-1",repo_url:"",kind:"file-contract",
  contracts:[{
    id:"deliver-video",effect:"ext:local-video-delivery",dimension:"any",mode:"authored",
    accepts:["mp4"],produces:["local-video-ref"],
    gives:"将核验过的 MP4 交付到当前工作区，返回本机可读的视频引用。",
    applies_when:"用户要求本地交付，已有核验过的成片和明确的目标文件名。",
    boundary:"只处理本地文件，不上传或自动发布，不覆盖原件。缺文件或读取失败时保留原件并报告原因。",
    check:"确认交付目录中的文件存在，通过本机 /deliverables/ 链接读取并核对内容与原件一致。"
  }]
} satisfies Pick<z.infer<typeof capabilityInput>,"slug"|"version"|"repo_url"|"kind"|"contracts">;

export const PRESET_CAPABILITIES: z.infer<typeof capabilityInput>[] = [
  MWG_CAPABILITY,
];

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
    contracts: [{id:"procedural-wave",effect:"audio-synthesis",dimension:"audio",mode:"authored",accepts:["audio-cues"],produces:["wav"],
      gives:"按绝对时间 cue 编写并合成波形、包络或配乐。",
      applies_when:"自制音乐、拟音或代码生成声轨，无需采样素材。",
      boundary:"手动检查 Python/NumPy 或 Web Audio 环境；不证明拟音真实性，不生成自然人声。",
      check:"实测 WAV 长度、采样率、电平；抽检 cue 同步。"}],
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
    version: "",
    repo_url: "ffmpeg.org",
    license: "LGPL 2.1+（视构建配置含 GPL 组件）",
    attribution: "FFmpeg — ffmpeg.org",
    kind: "cli",
    interfaces: [
      { face: "cli", note: "CLI：本机 ffmpeg / ffprobe 命令行" },
    ],
    inputs: "帧序列 / 视频段 / 音频轨与合成参数（拼接、xfade 转场、混音、编码参数）",
    outputs: "成片 MP4（H.264 + AAC）",
    contracts: [{id:"assemble-video",effect:"ext:video-assembly",dimension:"any",mode:"authored",accepts:["mp4-segments"],produces:["mp4"],
      gives:"FFmpeg 手动执行已明确顺序的完整视频段拼接，输出可解码 MP4。",
      applies_when:"已有兼容且已核验的视频片段，AI 明确拼接次序及输出规格。",
      boundary:"不自动创作或选择片段；混音、转码或格式差异须另行显式处理；不得覆盖原件。",
      check:"ffprobe 核对顺序、总帧数、规格和时长，FFmpeg 完整解码并抽检接缝。"}],
    checks: [
      "ffprobe 核对成片时长、分辨率、编码（H.264 + AAC）与文件大小",
      "抽帧目检接缝与转场无跳变",
    ],
    triggers: ["剪辑", "合成", "拼接", "ffmpeg", "成片", "混音"],
    status: "registered-manual",
    notes:
      "工作台可在交付前调用本机 FFmpeg 与 FFprobe 执行完整解码和媒体核验。贡献诊断记录实际使用的 FFmpeg 版本。",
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

// A technical route is a compositional capability, not a second registry.
export const TECHNICAL_ROUTE_CAPABILITIES: z.infer<typeof capabilityInput>[] =
  [storybookRoute,paperBakeRoute,referenceToonRoute].map(row=>capabilityInput.parse(row));
export const EXTRA_CAPABILITIES: z.infer<typeof capabilityInput>[] = [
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
