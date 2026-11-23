import { z } from "zod";

// 项目类型（借鉴 Leonxlnx/taste-skill：先判断这是哪一类片子，再按类型挑风格、标准和特效分寸）。
// 单元可在 film_types 里声明适合哪些类型（空 = 不限）；没声明的按关键词匹配名称、说明、标签、触发词和影片风格的 suits。
export const FILM_TYPE_IDS = ["launch", "teaser", "feature-demo", "explainer", "brand", "data-story", "music-video", "social", "other"] as const;
export const filmTypeSchema = z.enum(FILM_TYPE_IDS);
export type FilmType = z.infer<typeof filmTypeSchema>;

export interface FilmTypeDef {
  id: FilmType;
  label: string;
  description: string;
  // 常见总时长（秒）
  duration: [number, number];
  // 特效分寸：restrained 克制（不用光晕粒子三维填画面）/ moderate 适中 / rich 可以放开
  effects: "restrained" | "moderate" | "rich";
  keywords: string[];
  // 建议优先核对的判断标准（core 单元 id；不存在的会被忽略）
  standards: string[];
  guidance: string[];
  // 推荐的段落结构（借鉴 nextlevelbuilder/ui-ux-pro-max-skill 的按品类页面结构）：share 为占总时长的比例，合计为 1
  structure: { key: string; title: string; share: number; intent: string }[];
  // 这一类片子常见、要避免的做法
  avoid: string[];
}

export const FILM_TYPES: FilmTypeDef[] = [
  { id: "launch", label: "发布片", description: "新品或新功能上线的短片", duration: [15, 60], effects: "moderate",
    keywords: ["发布", "上线", "新品", "launch", "产品发布"], standards: ["standards/review.tell-end-card", "standards/review.tell-fade-all", "standards/review.no-invented-facts"],
    guidance: ["开头三秒内让观众知道是什么产品", "真实界面或产品画面优先于抽象装饰", "结尾落在观众要做的事上，而不是只放标志"],
    structure: [{ key: "hook", title: "钩子", share: 0.15, intent: "三秒内抛出问题或画面悬念，让人知道这是什么" }, { key: "problem", title: "问题", share: 0.15, intent: "用户现在遇到的麻烦，具体到一个场景" }, { key: "reveal", title: "揭示", share: 0.2, intent: "产品登场，从问题里长出来" }, { key: "features", title: "功能", share: 0.35, intent: "两到三个关键功能，每个配真实画面" }, { key: "cta", title: "行动", share: 0.15, intent: "观众接下来要做什么" }],
    avoid: ["只列功能不讲解决了什么问题", "用示意图冒充真实界面", "结尾只有标志没有行动"] },
  { id: "teaser", label: "预告片", description: "制造期待、不交代全部的短片", duration: [10, 30], effects: "rich",
    keywords: ["预告", "teaser", "悬念", "倒计时"], standards: ["standards/review.tell-slow-push", "standards/review.audio"],
    guidance: ["只露一部分，留一个明确的悬念", "声音和停顿比信息量更重要", "可以放开特效，但要有一个统一的视觉母题"],
    structure: [{ key: "tease", title: "引子", share: 0.3, intent: "一个只露一部分的画面" }, { key: "build", title: "递进", share: 0.4, intent: "节奏和声音一层层加压" }, { key: "glimpse", title: "一瞥", share: 0.2, intent: "最关键的东西只给一眼" }, { key: "date", title: "日期", share: 0.1, intent: "时间或去哪里看" }],
    avoid: ["把信息全部讲完", "没有统一的视觉母题"] },
  { id: "feature-demo", label: "功能演示", description: "演示一项功能怎么用", duration: [20, 90], effects: "restrained",
    keywords: ["功能演示", "操作演示", "产品演示", "demo", "界面", "教程"], standards: ["standards/review.legibility", "standards/review.continuity", "standards/review.no-invented-facts"],
    guidance: ["每一步操作都要看得清、停得住", "用真实界面重建，不用示意图冒充", "一个镜头只讲一个操作"],
    structure: [{ key: "context", title: "场景", share: 0.15, intent: "在什么情况下会用到这个功能" }, { key: "steps", title: "操作", share: 0.6, intent: "一步一个镜头，每步停得住" }, { key: "result", title: "结果", share: 0.15, intent: "操作完成后看到的真实结果" }, { key: "next", title: "下一步", share: 0.1, intent: "去哪里试用或了解更多" }],
    avoid: ["操作太快看不清", "一个镜头塞好几个操作", "用假数据冒充真实结果"] },
  { id: "explainer", label: "讲解片", description: "把一个概念或流程讲清楚", duration: [45, 180], effects: "restrained",
    keywords: ["讲解", "科普", "说明", "explainer", "解释", "原理"], standards: ["standards/review.legibility", "standards/review.no-invented-facts", "standards/review.tell-text-pop"],
    guidance: ["先讲为什么，再讲怎么做", "图形服务于理解，不为好看而加", "文字和旁白不要说同一句话"],
    structure: [{ key: "why", title: "为什么", share: 0.15, intent: "这个问题为什么值得关心" }, { key: "concept", title: "概念", share: 0.25, intent: "用一个画面讲清核心概念" }, { key: "how", title: "怎么做", share: 0.35, intent: "把流程拆成几步" }, { key: "example", title: "例子", share: 0.15, intent: "一个具体的例子" }, { key: "recap", title: "回顾", share: 0.1, intent: "一句话收住" }],
    avoid: ["文字和旁白重复同一句话", "为好看而加的装饰图形", "跳过为什么直接讲步骤"] },
  { id: "brand", label: "品牌片", description: "表达品牌气质和价值", duration: [30, 90], effects: "restrained",
    keywords: ["品牌", "brand", "品牌故事", "形象片"], standards: ["standards/review.tell-glow-fill", "standards/review.tell-end-card", "standards/review.tell-one-word"],
    guidance: ["找一个只有这个品牌才有的画面想法", "克制用特效，靠材质、字体和节奏建立气质", "不编造客户、数据和奖项"],
    structure: [{ key: "image", title: "意象", share: 0.25, intent: "一个只有这个品牌才有的画面想法" }, { key: "story", title: "故事", share: 0.4, intent: "围绕意象展开的一段经历" }, { key: "value", title: "价值", share: 0.2, intent: "品牌相信什么" }, { key: "sign", title: "落款", share: 0.15, intent: "从意象里长出来的落款" }],
    avoid: ["用光晕粒子填画面", "编造客户、数字和奖项", "套用通用的标志落版"] },
  { id: "data-story", label: "数据故事", description: "用数据讲一个结论", duration: [30, 120], effects: "restrained",
    keywords: ["数据", "图表", "可视化", "统计", "data"], standards: ["standards/review.no-invented-facts", "standards/review.legibility"],
    guidance: ["每个数字都要有出处", "一次只让观众看一个对比", "动画用来揭示变化，不用来装饰"],
    structure: [{ key: "question", title: "问题", share: 0.15, intent: "这组数据要回答什么" }, { key: "baseline", title: "基线", share: 0.2, intent: "先给出对比的基准" }, { key: "change", title: "变化", share: 0.35, intent: "一次只揭示一个变化" }, { key: "insight", title: "结论", share: 0.2, intent: "这个变化意味着什么" }, { key: "source", title: "出处", share: 0.1, intent: "数据来源和时间" }],
    avoid: ["没有出处的数字", "一屏同时比较太多组数据", "动画只是装饰而不是揭示变化"] },
  { id: "music-video", label: "MV", description: "跟着音乐走的影片", duration: [60, 240], effects: "rich",
    keywords: ["MV", "音乐", "节拍", "卡点", "music"], standards: ["standards/review.audio", "standards/review.motion-quality"],
    guidance: ["剪辑和动作跟着节拍，但不要每拍都动", "副歌前留出静止或减法段落", "可以放开特效，但跟着情绪走"],
    structure: [{ key: "intro", title: "前奏", share: 0.12, intent: "建立视觉母题" }, { key: "verse", title: "主歌", share: 0.25, intent: "叙事或画面展开" }, { key: "chorus", title: "副歌", share: 0.25, intent: "情绪和动作最强的段落" }, { key: "bridge", title: "桥段", share: 0.18, intent: "减法或静止，给副歌留空间" }, { key: "outro", title: "尾声", share: 0.2, intent: "回到母题收住" }],
    avoid: ["每一拍都动", "副歌前没有减法段落"] },
  { id: "social", label: "社媒短视频", description: "竖屏或方形的短视频", duration: [6, 30], effects: "moderate",
    keywords: ["短视频", "竖屏", "社媒", "抖音", "小红书", "social"], standards: ["standards/review.legibility", "standards/review.tell-text-pop"],
    guidance: ["第一秒就要有画面信息，不要片头", "文字放在安全区内，手机上要看得清", "无声也能看懂"],
    structure: [{ key: "hook", title: "第一秒", share: 0.15, intent: "第一秒就有画面信息" }, { key: "point", title: "要点", share: 0.6, intent: "一个要点讲透" }, { key: "loop", title: "回扣", share: 0.25, intent: "结尾回到开头，方便循环播放" }],
    avoid: ["片头标志浪费第一秒", "文字超出手机安全区", "离开声音就看不懂"] },
  { id: "other", label: "其他", description: "不属于以上类型", duration: [5, 600], effects: "moderate", keywords: [], standards: [], guidance: [],
    structure: [],
    avoid: [] },
];

export const filmTypeLabels = Object.fromEntries(FILM_TYPES.map(item => [item.id, item.label])) as Record<FilmType, string>;
export const findFilmType = (id: string) => FILM_TYPES.find(item => item.id === id);
