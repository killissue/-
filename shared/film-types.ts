import { z } from "zod";

// 项目类型（借鉴 Leonxlnx/taste-skill：先判断这是哪一类片子，再按类型挑风格、标准和特效分寸）。
// 单元可在 film_types 里声明适合哪些类型（空 = 不限）；没声明的按关键词匹配名称、说明、标签、触发词和影片风格的 suits。
export const FILM_TYPE_IDS = ["launch", "teaser", "feature-demo", "explainer", "engineering-process", "brand", "data-story", "music-video", "social", "creative-short", "other"] as const;
export const filmTypeSchema = z.enum(FILM_TYPE_IDS);
export type FilmType = z.infer<typeof filmTypeSchema>;

export const filmStyleCardSchema = z.object({
  traits: z.tuple([
    z.object({ axis:z.string(), choice:z.string(), verify:z.string() }),
    z.object({ axis:z.string(), choice:z.string(), verify:z.string() }),
    z.object({ axis:z.string(), choice:z.string(), verify:z.string() }),
  ]),
  avoid: z.tuple([z.string(),z.string()]),
  example: z.object({ title:z.string(), reading:z.string() }),
});
export const briefStyleCardSchema = filmStyleCardSchema.extend({
  status:z.enum(["default","reference-only"]),
});
type FilmStyleCard = z.infer<typeof filmStyleCardSchema>;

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
  styleCard?: FilmStyleCard;
  // 这一类片子全程优先核对的关系重点；other 省略
  primaryFocus?: readonly string[];
}

const EMPTY_FILM_TYPE_FOCUS: readonly string[] = Object.freeze([]);

export const FILM_TYPE_PRIMARY_FOCUS = Object.freeze({
  launch: Object.freeze(["主体识别", "卖点揭示", "结果落点"]),
  teaser: Object.freeze(["悬念留白", "母题统一", "一瞥节奏"]),
  "feature-demo": Object.freeze(["单步聚焦", "操作因果", "真实反馈"]),
  explainer: Object.freeze(["因果顺序", "图文互补", "自然时序"]),
  "engineering-process": Object.freeze(["定位基准", "承托与装配因果", "图字可读"]),
  brand: Object.freeze(["独特意象", "情绪留白", "一致气质"]),
  "data-story": Object.freeze(["单一对比", "数据溯源", "变化清晰"]),
  "music-video": Object.freeze(["节拍呼吸", "段落反差", "视听同步"]),
  social: Object.freeze(["首秒钩子", "无声可读", "手机安全区"]),
  "creative-short": Object.freeze(["核心点子", "动作因果", "声画留白"]),
});

export function getFilmTypePrimaryFocus(id: string): readonly string[] {
  if (typeof id !== "string" || !Object.hasOwn(FILM_TYPE_PRIMARY_FOCUS, id)) return EMPTY_FILM_TYPE_FOCUS;
  return FILM_TYPE_PRIMARY_FOCUS[id as keyof typeof FILM_TYPE_PRIMARY_FOCUS] ?? EMPTY_FILM_TYPE_FOCUS;
}

export const FILM_TYPES: FilmTypeDef[] = [
  { id: "launch", label: "发布片", description: "新品或新功能上线的短片", duration: [15, 60], effects: "moderate",
    keywords: ["发布", "上线", "新品", "launch", "产品发布"], standards: ["standards/review.tell-end-card", "standards/review.tell-fade-all", "standards/review.no-invented-facts"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS.launch,
    guidance: ["开头三秒内让观众知道是什么产品", "真实界面或产品画面优先于抽象装饰", "结尾落在观众要做的事上，而不是只放标志", "动效发布片可用 120 BPM 作为默认可核对拍格，把切镜、标注揭示和声音重音等关键语义事件对齐拍或小节；旁白和微动作仍按自身时间尺度，不要为了卡点而加速、减速或等待"],
    structure: [{ key: "hook", title: "钩子", share: 0.15, intent: "三秒内抛出问题或画面悬念，让人知道这是什么" }, { key: "problem", title: "问题", share: 0.15, intent: "用户现在遇到的麻烦，具体到一个场景" }, { key: "reveal", title: "揭示", share: 0.2, intent: "产品登场，从问题里长出来" }, { key: "features", title: "功能", share: 0.35, intent: "两到三个关键功能，每个配真实画面" }, { key: "cta", title: "行动", share: 0.15, intent: "观众接下来要做什么" }],
    avoid: ["只列功能不讲解决了什么问题", "用示意图冒充真实界面", "结尾只有标志没有行动"],
    styleCard: {
      traits: [
        { axis:"构图",choice:"先给完整产品的可辨轮廓，再用近景讲一个卖点。",verify:"静音看开头，先能认出产品，再能指向卖点的位置。" },
        { axis:"材质与光",choice:"只让主光强调材质或使用结果，其他层留暗。",verify:"停在卖点帧，最亮的区域不能落在无关装饰上。" },
        { axis:"运动节奏",choice:"产品动作先发生，图形与声音跟注释点走；在结果处停住。",verify:"对照动作接触帧与提示音，定格仍能辨认变化结果。" },
      ],
      avoid:["用连续快切替代卖点演示","让粒子或口号抢在产品之前"],
      example:{title:"《ORBIT 01》桌灯发布试制",reading:"先认出灯的整圈轮廓，再看旋钮动作和桌面光斑的变化。"},
    } },
  { id: "teaser", label: "预告片", description: "制造期待、不交代全部的短片", duration: [10, 30], effects: "rich",
    keywords: ["预告", "teaser", "悬念", "倒计时"], standards: ["standards/review.tell-slow-push", "standards/review.audio"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS.teaser,
    guidance: ["只露一部分，留一个明确的悬念", "声音和停顿比信息量更重要", "可以放开特效，但要有一个统一的视觉母题", "镜头与声响在蓄势段刻意错位或留白，仅在关键揭示的一瞥处合拍，避免持续高频堆叠消解悬念。"],
    structure: [{ key: "tease", title: "引子", share: 0.3, intent: "一个只露一部分的画面" }, { key: "build", title: "递进", share: 0.4, intent: "节奏和声音一层层加压" }, { key: "glimpse", title: "一瞥", share: 0.2, intent: "最关键的东西只给一眼" }, { key: "date", title: "日期", share: 0.1, intent: "时间或去哪里看" }],
    avoid: ["把信息全部讲完", "没有统一的视觉母题"] },
  { id: "feature-demo", label: "功能演示", description: "演示一项功能怎么用", duration: [20, 90], effects: "restrained",
    keywords: ["功能演示", "操作演示", "产品演示", "demo", "界面", "教程"], standards: ["standards/review.legibility", "standards/review.continuity", "standards/review.no-invented-facts"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS["feature-demo"],
    guidance: ["每一步操作都要看得清、停得住", "用真实界面重建，不用示意图冒充", "一个镜头只讲一个操作", "操作须有可感知反馈，下游结果按因果顺序跟上"],
    structure: [{ key: "context", title: "场景", share: 0.15, intent: "在什么情况下会用到这个功能" }, { key: "steps", title: "操作", share: 0.6, intent: "一步一个镜头，每步停得住" }, { key: "result", title: "结果", share: 0.15, intent: "操作完成后看到的真实结果" }, { key: "next", title: "下一步", share: 0.1, intent: "去哪里试用或了解更多" }],
    avoid: ["操作太快看不清", "一个镜头塞好几个操作", "用假数据冒充真实结果"] },
  { id: "explainer", label: "讲解片", description: "把一个概念或流程讲清楚", duration: [45, 180], effects: "restrained",
    keywords: ["讲解", "科普", "说明", "explainer", "解释", "原理"], standards: ["standards/review.legibility", "standards/review.no-invented-facts", "standards/review.tell-text-pop"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS.explainer,
    guidance: ["先讲为什么，再讲怎么做", "图形服务于理解，不为好看而加", "文字和旁白不要说同一句话", "各视觉、文字和声音元素应遵循自身合理的时间尺度，仅在具有语义关联的关键事件处协调，避免为了相互配合而人为加速、减速或等待。"],
    structure: [{ key: "why", title: "为什么", share: 0.15, intent: "这个问题为什么值得关心" }, { key: "concept", title: "概念", share: 0.25, intent: "用一个画面讲清核心概念" }, { key: "how", title: "怎么做", share: 0.35, intent: "把流程拆成几步" }, { key: "example", title: "例子", share: 0.15, intent: "一个具体的例子" }, { key: "recap", title: "回顾", share: 0.1, intent: "一句话收住" }],
    avoid: ["文字和旁白重复同一句话", "为好看而加的装饰图形", "跳过为什么直接讲步骤"] },
  { id: "engineering-process", label: "工程流程片", description: "让观众看懂设计、安装或建造如何一步步完成", duration: [20, 90], effects: "restrained",
    keywords: ["工程流程", "CAD", "施工", "装配", "翻建", "工序"], standards: ["standards/review.legibility", "standards/review.continuity", "standards/review.no-invented-facts"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS["engineering-process"],
    guidance: ["先确认工序顺序和承托关系，再决定镜头", "区分真实工程记录、简化示意和设计假设", "工程可视化可用 120 BPM 作为默认可核对拍格，把零件落位、爆炸锁定和切镜等关键语义事件对齐拍或小节；旁白和微动作仍按自身时间尺度，不要为了卡点而加速、减速或等待"],
    structure: [
      { key:"plan",title:"图纸与基准",share:.2,intent:"建立能贯穿全片的定位基准" },
      { key:"support",title:"基础或底座",share:.2,intent:"先给观众看承托从哪里来" },
      { key:"assembly",title:"关键安装",share:.4,intent:"看清零件如何依次定位和接触" },
      { key:"compare",title:"完成对照",share:.2,intent:"让成品与开场的基准重新对应" },
    ],
    avoid: ["把示意动画当施工指导","漏掉影响理解的工序"],
    styleCard: {
      traits: [
        { axis:"构图",choice:"图纸和模型共用定位基准，关键步骤保留同机位对照。",verify:"能指出纸面开口与成品的位置是一处。" },
        { axis:"颜色与层次",choice:"已装结构降一点饱和度，本步零件和接触点有清晰区分。",verify:"定格一帧能看出谁被安装、它落在哪里。" },
        { axis:"运动节奏",choice:"一次交代一个安装关系；承托、贴合或对准之后再切镜。",verify:"静音看关键段，不靠字幕也不把落位顺序看反。" },
      ],
      avoid:["靠镜头跳切藏掉装接过程","用遮挡关键接触点的特效填画面"],
      example:{title:"《从线到屋》同源图纸短样",reading:"看开场墙线与门洞，再看屋架落到顶梁，最后按同一基准回看成屋。"},
    } },
  { id: "brand", label: "品牌片", description: "表达品牌气质和价值", duration: [30, 90], effects: "restrained",
    keywords: ["品牌", "brand", "品牌故事", "形象片"], standards: ["standards/review.tell-glow-fill", "standards/review.tell-end-card", "standards/review.tell-one-word"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS.brand,
    guidance: ["找一个只有这个品牌才有的画面想法", "克制用特效，靠材质、字体和节奏建立气质", "不编造客户、数据和奖项"],
    structure: [{ key: "image", title: "意象", share: 0.25, intent: "一个只有这个品牌才有的画面想法" }, { key: "story", title: "故事", share: 0.4, intent: "围绕意象展开的一段经历" }, { key: "value", title: "价值", share: 0.2, intent: "品牌相信什么" }, { key: "sign", title: "落款", share: 0.15, intent: "从意象里长出来的落款" }],
    avoid: ["用光晕粒子填画面", "编造客户、数字和奖项", "套用通用的标志落版"] },
  { id: "data-story", label: "数据故事", description: "用数据讲一个结论", duration: [30, 120], effects: "restrained",
    keywords: ["数据", "图表", "可视化", "统计", "data"], standards: ["standards/review.no-invented-facts", "standards/review.legibility"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS["data-story"],
    guidance: ["每个数字都要有出处", "一次只让观众看一个对比", "动画用来揭示变化，不用来装饰", "数据与图表服务于关系论证而非指标罗列，应通过比例对照、局部聚焦、连线归因或形态演化等表达技法让因果与转折一目了然；色彩严格承担语义层级——背景与基线保持低饱和克制，仅在核心对比、异常或结论转折处使用高对比强调色，避免平铺均色削弱说服力。"],
    structure: [{ key: "question", title: "问题", share: 0.15, intent: "这组数据要回答什么" }, { key: "baseline", title: "基线", share: 0.2, intent: "先给出对比的基准" }, { key: "change", title: "变化", share: 0.35, intent: "一次只揭示一个变化" }, { key: "insight", title: "结论", share: 0.2, intent: "这个变化意味着什么" }, { key: "source", title: "出处", share: 0.1, intent: "数据来源和时间" }],
    avoid: ["没有出处的数字", "一屏同时比较太多组数据", "动画只是装饰而不是揭示变化"] },
  { id: "music-video", label: "MV", description: "跟着音乐走的影片", duration: [60, 240], effects: "rich",
    keywords: ["MV", "音乐", "节拍", "卡点", "music"], standards: ["standards/review.audio", "standards/review.motion-quality"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS["music-video"],
    guidance: ["剪辑和动作跟着节拍，但不要每拍都动", "副歌前留出静止或减法段落", "可以放开特效，但跟着情绪走"],
    structure: [{ key: "intro", title: "前奏", share: 0.12, intent: "建立视觉母题" }, { key: "verse", title: "主歌", share: 0.25, intent: "叙事或画面展开" }, { key: "chorus", title: "副歌", share: 0.25, intent: "情绪和动作最强的段落" }, { key: "bridge", title: "桥段", share: 0.18, intent: "减法或静止，给副歌留空间" }, { key: "outro", title: "尾声", share: 0.2, intent: "回到母题收住" }],
    avoid: ["每一拍都动", "副歌前没有减法段落"] },
  { id: "social", label: "社媒短视频", description: "竖屏或方形的短视频", duration: [6, 30], effects: "moderate",
    keywords: ["短视频", "竖屏", "社媒", "抖音", "小红书", "social"], standards: ["standards/review.legibility", "standards/review.tell-text-pop"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS.social,
    guidance: ["第一秒就要有画面信息，不要片头", "文字放在安全区内，手机上要看得清", "无声也能看懂", "画面变化本身承担前半秒抓人任务，文字只提炼锚点而非复读口播，节奏紧凑但不牺牲单帧信息的可扫读时间。"],
    structure: [{ key: "hook", title: "第一秒", share: 0.15, intent: "第一秒就有画面信息" }, { key: "point", title: "要点", share: 0.6, intent: "一个要点讲透" }, { key: "loop", title: "回扣", share: 0.25, intent: "结尾回到开头，方便循环播放" }],
    avoid: ["片头标志浪费第一秒", "文字超出手机安全区", "离开声音就看不懂"] },
  { id: "creative-short", label: "创意短片", description: "围绕一个原创设定，用画面演出可辨认的变化", duration: [8, 45], effects: "moderate",
    keywords: ["机制隐喻", "创意短片", "原创设定", "视觉点子"],
    primaryFocus: FILM_TYPE_PRIMARY_FOCUS["creative-short"],
    standards: ["standards/review.continuity", "standards/review.legibility"],
    guidance: ["先写一句观众能复述的点子，再把点子落实成动作和可见后果", "可选用机制隐喻：借因果机制，把抽象变化拍成触发、后果与累积；不必强行套用", "静音看一遍：不用解说能否看懂；拿掉装饰后，点子是否仍成立"],
    structure: [
      { key: "premise", title: "建立设定", share: 0.25, intent: "用具体物件或情境让观众建立预期" },
      { key: "action", title: "让点子发生", share: 0.50, intent: "用一个关键动作让设定成立，必要时重复并递进" },
      { key: "consequence", title: "看见后果", share: 0.25, intent: "让结果留在画面中，让观众自己连起因果" },
    ],
    avoid: ["用旁白代替点子的表演", "强行加反转、特效或套用某种画风"] },
  { id: "other", label: "其他", description: "不属于以上类型", duration: [5, 600], effects: "moderate", keywords: [], standards: [], guidance: [],
    structure: [],
    avoid: [] },
];

export const filmTypeLabels = Object.fromEntries(FILM_TYPES.map(item => [item.id, item.label])) as Record<FilmType, string>;
export const findFilmType = (id: string) => FILM_TYPES.find(item => item.id === id);
