import { z } from "zod";
import { poolActivationSchema, poolElementSchema, poolKindSchema } from "../../shared/design-pools";

type Entry = Omit<z.infer<typeof poolElementSchema>, "matches"> & { signals: string[] };

const registry: Record<z.infer<typeof poolKindSchema>, Entry[]> = {
  imagination: [
    { id: "structure", title: "重组表达结构", signals: ["叙事", "分镜", "镜头", "回切", "段落", "布局", "structure"],
      question: "能否交换事件和说明的顺序，或让两个时刻共享同一画面？给出观众理解路径不同的备选。" },
    { id: "attention", title: "迁移注意力提示", signals: ["注意力", "光标", "提示", "留一句", "通知", "焦点", "重读", "attention"],
      question: "把使用者当下需要找回的信息移到另一位置或另一感官。两种放置方式分别如何被发现？" },
    { id: "subject", title: "改变观察尺度", signals: ["相机", "俯拍", "近景", "远景", "遮挡", "镜头", "空间", "camera"],
      question: "切换观察尺度能否揭示当前镜头看不见的关系？比较细节可读性和空间连续性的代价。" },
    { id: "motion", title: "用环境反应表现动作", signals: ["动效", "动画", "交互", "震动", "滚动", "打字", "动作", "motion"],
      question: "能否用环境、光线或其他对象的反应表现动作？对照直接表现，给出可做短样的检验。" },
    { id: "choreography", title: "编排主体和陪衬的出场", signals: ["编舞", "动效", "动效审查", "缓动", "层次", "构图", "焦点", "主次", "情绪背景", "节奏", "easing"],
      question: "先说明观众该看哪里，再确定主体动作时机、停留和缓动；给出两种构图或运动语言明显不同的备选。从最难的一幕选关键帧，把辅助元素和背景反应安排在主体动作前后。" },
    { id: "sound", title: "声画错位", signals: ["旁白", "音效", "声音", "配音", "节奏", "audio"],
      question: "提前或延后声音提示，会怎样改变观看者预测下一步的时机？选一个明确的比较切点。" },
  ],
  review: [
    { id: "constraints", title: "核对硬约束", signals: ["约束", "契约", "确认", "规格", "帧率", "导出", "保留", "constraint"],
      question: "逐项对照冻结的用户约束和已确认设计。若判定为硬错误，写明违反哪项及其产物位置。" },
    { id: "legibility", title: "画面可读性与焦点", signals: ["光标", "文字", "提示", "字幕", "文档", "遮挡", "可读", "焦点", "legibility"],
      question: "在实际播放速度下，观众能否看到该看的文字和焦点？记录具体帧、对象、可读驻留时间。" },
    { id: "continuity", title: "动作与镜头连续性", signals: ["同机位", "回切", "镜头", "滚动", "打字", "动作", "衔接", "continuity"],
      question: "对照切点前后，确认机位、光标、背景状态及动作因果是否连贯。标明对照位置和观察结果。" },
    { id: "motion-quality", title: "核对缓动、焦点和空间层次", signals: ["动效审查", "缓动", "重复淡入", "层次", "构图", "平铺", "边衬线", "近似色", "情绪背景", "焦点", "easing"],
      question: "把起势、峰值、停稳逐帧对照，指出重复淡入或速度雷同的位置。遮住标题看主体是否清楚，再核对边衬线、投影、主要元素色相和明暗分工，以及背景变色前后的焦点。结论附批次帧和可改动作，审美取舍标为审美差异。" },
    { id: "audio", title: "声音和画面时序", signals: ["音效", "旁白", "声音", "配音", "音轨", "节奏", "audio"],
      question: "核对关键声音与具体动作的先后关系及旁白可听性。说明观察时间和影响。" },
    { id: "deliverable", title: "交付与制作成本", signals: ["交付", "导出", "mp4", "批次", "逐帧", "工具", "性能", "render"],
      question: "以实际解码或预览证据检查交付参数。工具注册状态不能替代本次调用或验证结果。" },
  ],
};

type Activation = z.infer<typeof poolActivationSchema>;
export function activateDesignPool(
  input: Omit<Activation, "registry_version" | "elements" | "prompt_chars">,
  context: string[],
): Activation {
  const task = input.task.toLowerCase();
  const frozen = context.join("\n").toLowerCase();
  const ranked = registry[input.pool].map(({ signals, ...entry }) => {
    const matches = signals.filter(signal => task.includes(signal) || frozen.includes(signal));
    const score = matches.reduce((sum, signal) => sum + (task.includes(signal) ? 4 : 1), 0);
    return { element: { ...entry, matches }, score };
  }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score);
  const elements: Activation["elements"] = [];
  let chars = 0;
  for (const { element } of ranked) {
    const cost = element.id.length + element.title.length + element.question.length + element.matches.join("、").length;
    if (chars + cost > input.prompt_budget_chars) continue;
    elements.push(element);
    chars += cost;
    if (elements.length === 4) break;
  }
  return poolActivationSchema.parse({ ...input, registry_version: 2, elements, prompt_chars: chars });
}
