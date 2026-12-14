import { z } from "zod";

export const styleKind=z.enum(["visual","script"]);
export type StyleKind=z.infer<typeof styleKind>;
export const styleLabels={visual:"画面风格",script:"剧本风格"} as const;

const field=(limit:number)=>z.string().trim().min(1).max(limit).regex(/^[^\r\n<>\u0000-\u001f]+$/);
const period=z.tuple([z.number().min(0),z.number().positive()]).refine(([start,end])=>start<end);
export const styleProfile=z.strictObject({
  kind:styleKind,
  clipId:z.string().regex(/^[a-f0-9]{64}$/),
  name:field(48),
  description:field(220),
  rules:z.array(z.strictObject({
    group:field(18),title:field(38),when:field(220),apply:field(680),avoid:field(300),check:field(240),
    times:z.array(period).min(1).max(15),
  })).min(1).max(60),
}).refine(p=>new Set(p.rules.map(r=>r.title)).size===p.rules.length,"风格条目标题重复");
export type StyleProfile=z.infer<typeof styleProfile>;
export const instructions={
  visual:{
    output:"画面设计与分镜",
    example:"保留我的题材和台词，按这个画面风格设计镜头，写清构图、配色、动作和切点。",
    inputs:"新题材、既有文案或动作要求，以及画幅和时长。",
    steps:[
      ["锁定内容","先确认新题材的事实、角色、动作和已有台词。只设计视觉表现，保留原有剧情、口吻和叙述顺序。"],
      ["定视觉基调","从手法表选适用的造型、线条、色彩、空间和字体规则，先用新主体描述一帧代表画面。明确哪些视觉特征跨镜保持。"],
      ["组织镜头","围绕新内容的可见变化选择视角、运镜和节奏。每次运动说明起点、终点和视线落点。镜头数量由新内容决定。"],
      ["交付画面","输出可执行的画面规格与分镜，逐镜注明主体、构图、材质与用色、运动及切点。已有分镜时只改用户指定部分。"],
      ["检查风格","关掉旁白和字幕，检查形状、色块、运动和注意力是否依然清楚。对照手法的检查项，删去与新语境冲突的动作。"],
    ],
  },
  script:{
    output:"原创口播剧本",
    example:"用这个剧本风格把我的主题写成一段原创口播，保留事实和指定观点。",
    inputs:"新题材的可靠事实、受众、希望听懂的关系以及目标时长。",
    steps:[
      ["明确新主题","写清新主题真正要回答的问题、受众和可用事实。只处理叙述语言，保留用户指定的剧情和观点，不规定画面设计。"],
      ["选择口吻","从手法表选人称、措辞和语气，写一句适合新题材的开头。提取句子发挥的作用，用新语境的词表达。"],
      ["安排节奏","按新题材自身的逻辑连接句子。调整信息密度、转折和停顿，段数与长度由听众需要决定。"],
      ["交付文稿","写成可直接朗读的完整文稿。用户只要正文时不附分析。需要时另列节奏提示，避免在台词里夹入镜头说明。"],
      ["朗读复查","只听文字，检查指代、因果、重音和停顿。删掉模板化连接词，确认事实可追溯，类比不引入错误结论。"],
    ],
  },
} as const;
