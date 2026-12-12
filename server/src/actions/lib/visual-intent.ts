import { z } from "../../../../runtime/actions";

// Share polarity across style matching, planning and lesson recall. Reset on a
// new instruction, but keep coordinated objects ("不要粒子、光晕") together.
export function splitIntent(text: string) {
  const positive: string[] = [], negative: string[] = [];
  const deny = /(?:不要|不用|禁止|拒绝|不得|不想要|避免|不采用|不使用|不加|不保留|不需要|别用|禁用|取消|去掉|去除|删除|移除|舍弃|放弃|排除|无须|无需|不做成|不做|不带|不含|不允许|不希望|别加|别做|勿用|别再用|没有|不想|无(?=粒子|霓虹|光晕|渐变|字幕|定格|停顿)|不(?=推近|慢推|放大|定格|停顿|强制)|别(?=推近|慢推|放大|停顿))/;
  for (const part of text.toLowerCase().split(/[，,。；;！？!?\r\n]|(?:而是|改成|改用|换成|换用|但是|但要|只保留|仍保留|同时保留|转为)/)) {
    const clause = part.trim();
    if (!clause) continue;
    const match = deny.exec(clause);
    if (!match) { positive.push(clause); continue; }
    const before = clause.slice(0, match.index).trim();
    const after = clause.slice(match.index + match[0].length).replace(/^(?:使用|采用|添加|保留|做成|再用)/, "").trim();
    if (after && before && !/^(?:把|请把)/.test(before)) positive.push(before);
    negative.push(after || before);
  }
  return { positive: positive.join("\n"), negative: negative.join("\n") };
}

const vocabulary: Record<string, string[]> = {
  密度: ["极简", "留白", "密集", "极繁", "高密度"],
  色彩: ["低饱和", "高饱和", "单色", "黑白", "撞色", "暖色", "冷色"],
  材质: ["纸艺", "玻璃", "金属", "水墨", "黏土", "木纹", "布料", "胶片", "陶瓷", "平涂"],
  空间: ["平面", "分层", "景深", "透视", "立体", "三维", "视差"],
  光照: ["霓虹", "自然光", "逆光", "体积光", "折射", "轮廓光", "粒子", "渐变", "光晕"],
  动作: ["回弹", "惯性", "弹性", "匀速", "连续运动", "次级运动"],
  节奏: ["等长", "卡点", "快切", "长短交替", "均匀", "呼吸感"],
  运镜: ["固定机位", "推近", "跟拍", "手持", "环绕", "连续运镜", "一镜到底"],
  形态: ["剪影", "几何", "有机", "写实", "抽象", "像素风"],
  细节: ["微观", "细腻", "精细", "粗粝", "纹理"],
  情绪: ["紧张", "压迫感", "温暖", "悬疑", "梦幻", "欢快"],
  时间: ["定格动画", "慢动作", "循环播放", "倒放", "延时摄影"],
};
function canonical(text: string) {
  return text.replace(/剪纸|纸雕|纸张|纸片|纸质|paper cutout/g, "纸艺")
    .replace(/手工定格|逐格动画/g, "定格动画").replace(/慢推|缓推/g,"推近")
    .replace(/3d\b/g, "三维").replace(/neon/g,"霓虹").replace(/glass/g,"玻璃");
}
export function terms(text: string) {
  const corpus = canonical(text.toLowerCase());
  return Object.entries(vocabulary).flatMap(([axis, words]) => {
    const values = words.filter(word => corpus.includes(word));
    return values.length ? [{ axis, values }] : [];
  });
}
export type DirectionScene = Partial<Record<"style"|"camera"|"material"|"motion"|"keep"|"avoid"|"intent",string>>;
export const directionSchema = z.object({
  axes: z.array(z.object({ axis: z.string(), values: z.array(z.string()) })),
  exclude: z.array(z.string()), trials: z.array(z.string()),
  repeated: z.array(z.object({ project_id: z.number(), axes: z.array(z.string()) })),
});
export type Direction = z.infer<typeof directionSchema>;
export function directionFor(goal: string, scenes: DirectionScene[]): Direction {
  const text = splitIntent([goal, ...scenes.flatMap(s => [s.intent,s.style,s.camera,s.motion,s.material,s.keep])].join("\n"));
  const globalExclusions = new Set(terms(splitIntent(goal).negative).flatMap(a => a.values));
  const axes = terms(text.positive).flatMap(({axis,values}) => {
    const allowed = values.filter(v => !globalExclusions.has(v));
    return allowed.length ? [{axis, values:allowed}] : [];
  });
  const exclude = terms([text.negative, ...scenes.map(s => s.avoid)].join("\n")).flatMap(a => a.values);
  const materials = axes.find(a=>a.axis==="材质")?.values ?? [];
  const details: Record<string,string> = {
    纸艺:"沿纸边补纤维与层间接触影", 玻璃:"检查边缘厚度与透过物体的形变",
    金属:"让高光随曲面方向变化", 水墨:"比较墨层在湿边的扩散", 黏土:"保留手压痕与接触形变",
    木纹:"检查纹路沿截面转向", 胶片:"比较暗部颗粒与高光过渡",
  };
  const restrained = axes.some(a => a.values.includes("极简"));
  const detail = restrained ? "只微调主体轮廓的边缘精度" :
    materials.map(m=>details[m]).find(Boolean) ?? "只深化主体表面或轮廓的局部细节";
  const alternative = axes.some(a=>a.axis==="运镜" || a.axis==="动作" || a.axis==="时间")
    ? "保留动作和机位，只换主体与背景的明暗关系" : "保持画面内容，只换视觉重心的引导顺序";
  return { axes, exclude, repeated: [], trials: [
    "保留指定风格和绑定，用同一段内容作基准",
    detail + "，与基准比较辨识度和氛围",
    alternative + "，比较注意力落点",
  ] };
}

// Compare frozen plans only. Ignore common single cues, and don't penalise a
// requested look, a recurring series, or a deliberately selected style.
export function compareDirections(current: Direction, goal: string, scenes: DirectionScene[],
  recent: {project_id:number; direction: Direction}[]) {
  if (current.axes.length < 3) return [];
  const locked = new Set(terms(splitIntent([goal,...scenes.map(s=>s.keep)].join("\n")).positive).map(a=>a.axis));
  const result: Direction["repeated"] = [];
  for (const item of recent) {
    if (result.some(r=>r.project_id===item.project_id)) continue;
    const axes = current.axes.filter(a=>!locked.has(a.axis) && item.direction.axes.some(b=>
      b.axis===a.axis && b.values.length===a.values.length && b.values.every(v=>a.values.includes(v)))).map(a=>a.axis);
    if (axes.length>=3) result.push({project_id:item.project_id,axes});
    if (result.length===3) break;
  }
  return result;
}
