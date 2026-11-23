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
}

export const FILM_TYPES: FilmTypeDef[] = [
  { id: "launch", label: "发布片", description: "新品或新功能上线的短片", duration: [15, 60], effects: "moderate",
    keywords: ["发布", "上线", "新品", "launch", "产品发布"], standards: ["standards/review.tell-end-card", "standards/review.tell-fade-all", "standards/review.no-invented-facts"],
    guidance: ["开头三秒内让观众知道是什么产品", "真实界面或产品画面优先于抽象装饰", "结尾落在观众要做的事上，而不是只放标志"] },
  { id: "teaser", label: "预告片", description: "制造期待、不交代全部的短片", duration: [10, 30], effects: "rich",
    keywords: ["预告", "teaser", "悬念", "倒计时"], standards: ["standards/review.tell-slow-push", "standards/review.audio"],
    guidance: ["只露一部分，留一个明确的悬念", "声音和停顿比信息量更重要", "可以放开特效，但要有一个统一的视觉母题"] },
  { id: "feature-demo", label: "功能演示", description: "演示一项功能怎么用", duration: [20, 90], effects: "restrained",
    keywords: ["功能演示", "操作演示", "产品演示", "demo", "界面", "教程"], standards: ["standards/review.legibility", "standards/review.continuity", "standards/review.no-invented-facts"],
    guidance: ["每一步操作都要看得清、停得住", "用真实界面重建，不用示意图冒充", "一个镜头只讲一个操作"] },
  { id: "explainer", label: "讲解片", description: "把一个概念或流程讲清楚", duration: [45, 180], effects: "restrained",
    keywords: ["讲解", "科普", "说明", "explainer", "解释", "原理"], standards: ["standards/review.legibility", "standards/review.no-invented-facts", "standards/review.tell-text-pop"],
    guidance: ["先讲为什么，再讲怎么做", "图形服务于理解，不为好看而加", "文字和旁白不要说同一句话"] },
  { id: "brand", label: "品牌片", description: "表达品牌气质和价值", duration: [30, 90], effects: "restrained",
    keywords: ["品牌", "brand", "品牌故事", "形象片"], standards: ["standards/review.tell-glow-fill", "standards/review.tell-end-card", "standards/review.tell-one-word"],
    guidance: ["找一个只有这个品牌才有的画面想法", "克制用特效，靠材质、字体和节奏建立气质", "不编造客户、数据和奖项"] },
  { id: "data-story", label: "数据故事", description: "用数据讲一个结论", duration: [30, 120], effects: "restrained",
    keywords: ["数据", "图表", "可视化", "统计", "data"], standards: ["standards/review.no-invented-facts", "standards/review.legibility"],
    guidance: ["每个数字都要有出处", "一次只让观众看一个对比", "动画用来揭示变化，不用来装饰"] },
  { id: "music-video", label: "MV", description: "跟着音乐走的影片", duration: [60, 240], effects: "rich",
    keywords: ["MV", "音乐", "节拍", "卡点", "music"], standards: ["standards/review.audio", "standards/review.motion-quality"],
    guidance: ["剪辑和动作跟着节拍，但不要每拍都动", "副歌前留出静止或减法段落", "可以放开特效，但跟着情绪走"] },
  { id: "social", label: "社媒短视频", description: "竖屏或方形的短视频", duration: [6, 30], effects: "moderate",
    keywords: ["短视频", "竖屏", "社媒", "抖音", "小红书", "social"], standards: ["standards/review.legibility", "standards/review.tell-text-pop"],
    guidance: ["第一秒就要有画面信息，不要片头", "文字放在安全区内，手机上要看得清", "无声也能看懂"] },
  { id: "other", label: "其他", description: "不属于以上类型", duration: [5, 600], effects: "moderate", keywords: [], standards: [], guidance: [] },
];

export const filmTypeLabels = Object.fromEntries(FILM_TYPES.map(item => [item.id, item.label])) as Record<FilmType, string>;
export const findFilmType = (id: string) => FILM_TYPES.find(item => item.id === id);
