import type { MotionResource, ResourceKind } from "../../shared/design-resources.mjs";
import "./resource-purpose.css";

const marks = {
  interaction: { sign: "↗", label: "交互动效", tone: "plum" },
  transition: { sign: "⇆", label: "镜头转场", tone: "plum" },
  animation: { sign: "≈", label: "动画效果", tone: "plum" },
  text: { sign: "Aa", label: "文字与文案", tone: "blue" },
  chart: { sign: "▥", label: "图表与讲解", tone: "blue" },
  person: { sign: "人", label: "人物与角色", tone: "teal" },
  audio: { sign: "♫", label: "声音与配音", tone: "teal" },
  palette: { sign: "色", label: "配色", tone: "rose" },
  model: { sign: "3D", label: "三维制作", tone: "blue" },
  recipe: { sign: "配", label: "制作配方", tone: "blue" },
  design: { sign: "规", label: "组件与设计规范", tone: "blue" },
  source: { sign: "源", label: "可编辑源码", tone: "neutral" },
  reference: { sign: "参", label: "参考案例", tone: "neutral" },
  guide: { sign: "引", label: "参考指南", tone: "neutral" },
  skill: { sign: "技", label: "Skill", tone: "teal" },
  skillPack: { sign: "包", label: "Skill 包", tone: "teal" },
  tool: { sign: "具", label: "执行工具", tone: "neutral" },
  ability: { sign: "能", label: "能力", tone: "neutral" },
  route: { sign: "路", label: "技术路线", tone: "teal" },
  video: { sign: "▶", label: "视频", tone: "rose" },
  still: { sign: "帧", label: "静帧", tone: "blue" },
  sketch: { sign: "稿", label: "画布元素", tone: "teal" },
} as const;

type Purpose = keyof typeof marks;

// Match explicit topics in titles and tags. The resource type supplies the fallback.
const topics: [Purpose, RegExp][] = [
  ["interaction", /下拉刷新|交互动效|微交互|交互反馈|加载动效|加载态|光标跟随|按钮动效|流光按钮|pull.to.refresh|micro.interaction|drag.and.drop|\bloader\b/i],
  ["transition", /场景切换|转场|镜头衔接|\bscene transition\b|\bpage transition\b/i],
  ["text", /字幕|打字|文案|文字动效|字雨|字的隧道|字符画|\btyping\b|\bsubtitle\b|rewrite.video.draft/i],
  ["chart", /数据可视化|图表|统计图|关系图|\bcharts?\b|data.visuali[sz]ation/i],
  ["audio", /音效|音轨|配音|旁白|声音合成|\baudio\b|sound.effect/i],
  ["palette", /色板|配色|肤色方案|\bpalette\b|\bcolor tokens?\b/i],
  ["model", /三维|\b3d\b|three\.js/i],
  ["person", /基础人物|人形骨骼|\bhumanoid\b|skeletal.rig/i],
  ["animation", /代码动画|循环动画|关键帧动画|\bkeyframe animation\b/i],
];

export function purposeFromTopics(title: string, keywords: readonly string[], fallback: Purpose): Purpose {
  const explicitTitle = topics.find(([, pattern]) => pattern.test(title));
  return explicitTitle?.[0] ?? topics.find(([, pattern]) => keywords.some(keyword => pattern.test(keyword)))?.[0] ?? fallback;
}

const designPurposes: Record<ResourceKind, Purpose> = {
  local: "source", editable: "source", reference: "reference",
  recipe: "recipe", design: "design", character: "person", sound: "audio", model: "model",
};

export function designPurpose(entry: Pick<MotionResource, "kind" | "title" | "keywords">): Purpose {
  const fallback = designPurposes[entry.kind] ?? "reference";
  if (entry.kind === "character" || entry.kind === "sound" || entry.kind === "model") return fallback;
  return purposeFromTopics(entry.title, entry.keywords, fallback);
}

export function ResourcePurpose({ kind, compact = false }: { kind: Purpose; compact?: boolean }) {
  const { sign, label, tone } = marks[kind];
  return <span className="resource-purpose" data-purpose={kind} data-tone={tone} title={label}>
    <span className="resource-purpose-sign" aria-hidden="true">{sign}</span>
    <span className={compact ? "sr-only" : "resource-purpose-label"}>{label}</span>
  </span>;
}
