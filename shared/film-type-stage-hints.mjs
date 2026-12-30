// Sparse (film_type, stage) structural hints. Empty cells stay omitted.
// Never prescribe visual skins, themes, or palettes.
// Universal engineering baselines live in GLOBAL_STAGE_BASELINES and are
// composed by getFilmTypeStageHint so category cells stay specific.

export const FILM_TYPE_STAGES = Object.freeze([
  "script", "visual", "direction", "production", "reverse", "revision", "review", "delivery",
]);

export const FILM_TYPE_STAGE_HINTS = Object.freeze({
  explainer: Object.freeze({
    script: "先写为什么值得关心，再拆步骤；文字与旁白不复述同一句。",
    direction: "各元素按自身时间尺度运动，只在语义相关的关键事件处对齐，不为配合而人为等待。",
    reverse: "只提炼因果顺序与信息层次，不把原片皮肤写进可复用规则。",
    revision: "只修被指出的因果缺口或图文重复。",
    review: "静音能否跟上因果、文字是否没有复述旁白？",
  }),
  "data-story": Object.freeze({
    script: "每个数字先写出处，一次只论证一个对比或转折，不罗列指标。",
    visual: "一次只让观众看一个对比，转场先清掉上一层数据再引入下一组，图例与流向标注留出空隙和换行且不压数据点。动画必须服务于论证。",
    production: "核对每个数字与出处一致，对比动画完成后仍能读出变化前后。转场须清掉上一数据层，图例与流向标注不得裁切或压点。",
    reverse: "只提炼数据如何对照、聚焦和收束结论，不把原片图表皮肤写成片型规则。",
    revision: "只修被指出的出处、对比或结论跳跃。",
    review: "每个数字能否指出出处、一次是否只出现一个对比，转场是否清层、图例是否不压点且不裁切，次要标签在 720p 压缩后是否仍可读？",
  }),
  social: Object.freeze({
    script: "第一秒给出可复述信息，无声也能看懂，结尾回扣开头。",
    visual: "第一帧就有画面信息，文字放在手机安全区且单帧可扫读。",
    production: "按目标画幅检查安全区与无声可读，第一秒不得被片头占用。",
    reverse: "只提炼第一秒信息、安全区与无声可读，不把原片包装皮肤当成片型规则。",
    revision: "只修被指出的第一秒、安全区或无声可读问题。",
    delivery: "核对竖屏或方形画幅、安全区和无声可读。",
  }),
  teaser: Object.freeze({
    script: "只交代悬念所需的最少信息，关键揭示留到一瞥，不要把故事讲完。",
    visual: "画面只露一部分并保留统一母题，蓄势段留白，关键揭示只给一瞥。",
    direction: "镜头与声响在蓄势段错位或留白，只在揭示一瞥处合拍。",
    review: "是否仍留有未揭完的悬念、关键揭示是否只有一瞥，揭示前约 0.6–0.8 秒静音是否已在最终混流 MP4 音轨上核对而非只按源时间线假定？",
    delivery: "核对成片没有把悬念讲完，日期或去向仍在结尾；揭示前约 0.6–0.8 秒静音须在最终混流 MP4 音轨上核对。",
  }),
  brand: Object.freeze({
    script: "围绕一个只有该品牌才有的画面想法写经历，不编造客户、数据和奖项。",
    visual: "先定一个可辨认的品牌意象，后续镜头围绕它展开，避免通用落版。",
  }),
  "creative-short": Object.freeze({
    script: "先写一句观众能复述的点子，再落实成可见动作与后果，不用旁白代替表演。",
    visual: "用具体物件建立预期，关键动作让设定成立，后果留在画面里让观众自己连因果。",
    direction: "关键动作发生后再切，让观众看清触发与后果，不用快切藏掉因果。声音按动作、空间和叙事意图安排，允许留白，不用旁白替代表演。",
    production: "表现真实环境与物件接触时，可按材质、动作、距离优先检索合适的实录或采样，合成或无声由创作意图决定；需要配音时先试听短句的语气与停连。按需保留可独立混音的音轨，关键音效以实际接触或状态变化为接点。",
    reverse: "只提炼设定、动作与后果的因果链，不把原片画风或装饰写进可复用规则。",
    revision: "仅涉及声音的批注，优先保留原画面及时长并局部重混，按新批次核对声音证据，不照搬旧批次验收结论。",
    review: "不用解说能否看懂点子、后果是否留在画面中，声源材质、空间、力度及重复是否自然？关键声画接点可从最终混流音轨或分轨复核。",
  }),
  launch: Object.freeze({
    visual: "开头先认出产品或真实界面，再指向一个卖点，不用示意图冒充真实画面。",
    direction: "产品动作先发生，提示跟注释点走，在结果处停住。动效片可用 120 BPM 作为默认拍格，只把切镜、标注揭示和声音重音等关键语义事件对齐拍或小节，旁白与微动作仍按自身时间尺度。",
    reverse: "只记录产品如何被认出、卖点如何被指向，不把原片材质或光效当作品类规则。",
  }),
  "feature-demo": Object.freeze({
    visual: "一个镜头只讲一个操作，步骤停得住、看得清，控件有可感知反馈且当前操作区局部聚焦。结果用真实画面交代。",
    direction: "指针动作先给出可感知反馈，下游状态再按因果顺序跟上，不得整屏同时硬切。",
    production: "用真实界面重建操作，假数据不得冒充结果；代表镜头先验证可读性，点击后下游按因果顺序跟上。",
    review: "每步是否停得住、有可感知反馈与局部聚焦，下游是否按因果跟上且结果来自真实画面，次要清单在 720p 压缩后是否仍可读？",
  }),
  "engineering-process": Object.freeze({
    visual: "先建立贯穿全片的定位基准，再按承托与安装顺序安排可见接触。",
    direction: "一次交代一个安装关系，承托、贴合或对准之后再切镜。工程可视化可用 120 BPM 默认拍格对齐关键落位与切点，旁白和微动作仍按自身时间尺度。",
    production: "按冻结工序制作，接触与落位必须可见，示意不得冒充施工指导。",
    revision: "只重做被指出的工序或接触，不改未点名的基准。",
    review: "能否按同一基准看清承托与安装顺序，次要清单在 720p 压缩后是否仍可读？",
  }),
  "music-video": Object.freeze({
    direction: "剪辑跟着节拍但不要每拍都动，副歌前留出静止或减法段落。",
    delivery: "核对音轨完整、节拍接点可复查，副歌前仍有减法段落。",
  }),
});

const EMPTY_STAGE_LIST = Object.freeze([]);

// Universal engineering baselines, extracted from per-type hints so they stay
// available without repeating them in every film-type cell.
export const GLOBAL_STAGE_BASELINES = Object.freeze({
  visual: "次要标签在 720p H.264 压缩后仍须可读。",
  production: "次要标签须在 720p H.264 交付压缩后仍可读。",
  revision: "先区分技术缺陷和方向变更，并绑定新批次证据，不沿用过期检查。",
  review: "技术检查、可观察核对和人工判断分开记录。",
  delivery: "独立目录导出后用 ffprobe 与关键帧取证，再 1:1 交付。",
});

export function getGlobalStageBaseline(stage) {
  if (typeof stage !== "string" || !Object.hasOwn(GLOBAL_STAGE_BASELINES, stage)) return null;
  const baseline = GLOBAL_STAGE_BASELINES[stage];
  return typeof baseline === "string" && baseline.trim() ? baseline : null;
}

function composeStageHint(specific, stage) {
  const baseline = getGlobalStageBaseline(stage);
  if (!baseline) return specific;
  const needle = baseline.replace(/。$/, "");
  if (specific.includes(needle)) return specific;
  return specific + baseline;
}

export function semanticStageHint(category,stage) {
  if (!category || !FILM_TYPE_STAGES.includes(stage)) return "";
  const override=category.prompts?.[stage];
  const hint=override===undefined ? getFilmTypeStageHint(category.base,stage) :
    override ? composeStageHint(override,stage) : getGlobalStageBaseline(stage);
  return [category.prompt,hint].filter(Boolean).join("\n");
}

export function getFilmTypeStageHint(filmType, stage) {
  if (typeof filmType !== "string" || typeof stage !== "string") return null;
  if (!Object.hasOwn(FILM_TYPE_STAGE_HINTS, filmType)) return null;
  const stageMap = FILM_TYPE_STAGE_HINTS[filmType];
  if (stageMap == null || typeof stageMap !== "object" || !Object.hasOwn(stageMap, stage)) return null;
  const hint = stageMap[stage];
  return typeof hint === "string" && hint.trim() ? composeStageHint(hint, stage) : null;
}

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

// Sparse secondary terms for differentiating stages only. Each cell stays
// independent; later stages do not accumulate earlier terms.
export const FILM_TYPE_STAGE_TERMS = Object.freeze({
  launch: Object.freeze({
    visual: Object.freeze(["可辨轮廓", "卖点指向"]),
    direction: Object.freeze(["动作先发生", "120 BPM 拍格"]),
    review: Object.freeze(["认出产品", "结果停住"]),
  }),
  teaser: Object.freeze({
    script: Object.freeze(["最少信息", "悬念未揭"]),
    visual: Object.freeze(["局部露出", "母题贯穿"]),
    direction: Object.freeze(["蓄势留白", "一瞥合拍"]),
    review: Object.freeze(["悬念仍在", "揭示一瞥"]),
  }),
  "feature-demo": Object.freeze({
    visual: Object.freeze(["单步操作", "局部聚焦"]),
    direction: Object.freeze(["反馈先于下游", "运动关系"]),
    review: Object.freeze(["步骤停住", "真实结果"]),
  }),
  explainer: Object.freeze({
    script: Object.freeze(["先因后果", "图文不复述"]),
    direction: Object.freeze(["自身时序", "语义对齐"]),
    review: Object.freeze(["因果可跟", "图文不重复"]),
  }),
  "engineering-process": Object.freeze({
    visual: Object.freeze(["贯穿基准", "可见接触"]),
    direction: Object.freeze(["单次安装", "120 BPM 拍格"]),
    review: Object.freeze(["承托顺序", "清单可读"]),
  }),
  brand: Object.freeze({
    script: Object.freeze(["品牌经历", "不编造事实"]),
    visual: Object.freeze(["可辨意象", "避免通用落版"]),
  }),
  "data-story": Object.freeze({
    script: Object.freeze(["数字出处", "单一论证"]),
    visual: Object.freeze(["一层对比", "转场清层"]),
    review: Object.freeze(["出处可指", "对比单一"]),
  }),
  "music-video": Object.freeze({
    direction: Object.freeze(["跟拍不每拍", "副歌前减法"]),
  }),
  social: Object.freeze({
    script: Object.freeze(["首秒信息", "结尾回扣"]),
    visual: Object.freeze(["首帧信息", "安全区扫读"]),
    review: Object.freeze(["无声可懂", "安全区未超"]),
  }),
  "creative-short": Object.freeze({
    script: Object.freeze(["可复述点子", "动作后果"]),
    visual: Object.freeze(["物件预期", "后果留画"]),
    direction: Object.freeze(["动作后切", "声音留白"]),
    review: Object.freeze(["无解说可懂", "声画接点"]),
  }),
});

export function getFilmTypePrimaryFocus(filmType) {
  if (typeof filmType !== "string" || !Object.hasOwn(FILM_TYPE_PRIMARY_FOCUS, filmType)) return EMPTY_STAGE_LIST;
  const focus = FILM_TYPE_PRIMARY_FOCUS[filmType];
  return Array.isArray(focus) ? focus : EMPTY_STAGE_LIST;
}

export function getFilmTypeStageTerms(filmType, stage) {
  if (typeof filmType !== "string" || typeof stage !== "string") return EMPTY_STAGE_LIST;
  if (!Object.hasOwn(FILM_TYPE_STAGE_TERMS, filmType)) return EMPTY_STAGE_LIST;
  const stageMap = FILM_TYPE_STAGE_TERMS[filmType];
  if (stageMap == null || typeof stageMap !== "object" || !Object.hasOwn(stageMap, stage)) return EMPTY_STAGE_LIST;
  const terms = stageMap[stage];
  return Array.isArray(terms) ? terms : EMPTY_STAGE_LIST;
}

export function getFilmTypeFocusBundle(filmType, stage) {
  const primary = getFilmTypePrimaryFocus(filmType);
  const stageTerms = getFilmTypeStageTerms(filmType, stage);
  const keys = [];
  if (primary.length && typeof filmType === "string") keys.push(`film_type:${filmType}:primary`);
  if (stageTerms.length && typeof stage === "string") keys.push(`stage:${stage}:terms`);
  return Object.freeze({
    primary,
    stage: stageTerms,
    keys: Object.freeze(keys),
  });
}
