// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { intOr, type Scene } from "../../app/shared";

export type SceneTextKey = "intent" | "style" | "camera" | "motion" | "material" | "sound" | "keep" | "avoid";

export const SCENE_FIELDS: { key: SceneTextKey; label: string; rows: number }[] = [
  { key: "intent", label: "表达意图（why）", rows: 2 },
  { key: "style", label: "视觉风格", rows: 2 },
  { key: "camera", label: "运镜", rows: 2 },
  { key: "motion", label: "运动", rows: 2 },
  { key: "material", label: "材质", rows: 2 },
  { key: "sound", label: "声音说明", rows: 2 },
  { key: "keep", label: "保留约束（constraints.keep）", rows: 2 },
  { key: "avoid", label: "避免事项（constraints.avoid）", rows: 2 },
];

export type Layer = Scene["layers"][number];

export type Cue = Scene["cues"][number];

export type LayerForm = {
  id: string;
  type: Layer["type"];
  content: string;
  x: string;
  y: string;
  inPreset: string;
  inAt: string;
  inDur: string;
  outPreset: string;
  outAt: string;
  outDur: string;
  staggerBy: "" | "word" | "char" | "line" | "item";
  staggerEach: string;
  staggerFrom: "start" | "end" | "center";
  unitCount: string;
  springOn: boolean;
  springDamping: string;
  springStiffness: string;
  springMass: string;
  fmtOv: Record<string, { inAt: string; inDur: string; outAt: string }>;
};

export type MarkForm = { source_mark?: Scene['marks'][number]['source_mark']; name: string; frame: string; note: string; prompt: string; skillId: string };

export type CueForm = {
  id: string;
  kind: Cue["kind"];
  file: string;
  at: string;
  gain: string;
  fadeOut: string;
};

export type SceneFormState = {
  title: string;
  slug: string;
  durFrames: string;
  intent: string;
  style: string;
  camera: string;
  motion: string;
  material: string;
  sound: string;
  keep: string;
  avoid: string;
  layers: LayerForm[];
  marks: MarkForm[];
  cues: CueForm[];
  guideIds: string[];
  carryIn: string;
  carryOut: string;
  performanceHandoff: boolean;
  holdFrames: string;
};

export const emptySceneForm: SceneFormState = {
  title: "",
  slug: "",
  durFrames: "90",
  intent: "",
  style: "",
  camera: "",
  motion: "",
  material: "",
  sound: "",
  keep: "",
  avoid: "",
  layers: [],
  marks: [],
  cues: [],
  guideIds: [],
  carryIn: "",
  carryOut: "",
  performanceHandoff: false,
  holdFrames: "0",
};

export const LAYER_TYPE_LABEL: Record<Layer["type"], string> = {
  text: "文字",
  shape: "图形",
  image: "画面",
  other: "其他",
};

export const IN_PRESETS = ["cut", "fade", "rise", "drop", "pop", "slide", "wipe", "grow", "blur", "typewriter", "mask", "flip", "track", "scramble", "fall", "line-wipe"];

export const OUT_PRESETS = ["fade", "sink", "lift", "shrink", "slide", "wipe", "blur", "cut"];

export const emptyLayerForm: LayerForm = {
  id: "",
  type: "text",
  content: "",
  x: "0.5",
  y: "0.5",
  inPreset: "fade",
  inAt: "0",
  inDur: "12",
  outPreset: "",
  outAt: "",
  outDur: "8",
  staggerBy: "",
  staggerEach: "3",
  staggerFrom: "start",
  unitCount: "",
  springOn: false,
  springDamping: "14",
  springStiffness: "120",
  springMass: "1",
  fmtOv: {},
};

export function layerToForm(l: Layer): LayerForm {
  return {
    id: l.id,
    type: l.type,
    content: l.content,
    x: String(l.at.x),
    y: String(l.at.y),
    inPreset: l.in?.preset ?? "",
    inAt: l.in ? String(l.in.at) : "0",
    inDur: l.in ? String(l.in.dur) : "12",
    outPreset: l.out?.preset ?? "",
    outAt: l.out ? String(l.out.at) : "",
    outDur: l.out ? String(l.out.dur) : "8",
    staggerBy: l.in?.stagger?.by ?? "",
    staggerEach: l.in?.stagger ? String(l.in.stagger.each) : "3",
    staggerFrom: l.in?.stagger?.from ?? "start",
    unitCount: l.in?.unitCount != null ? String(l.in.unitCount) : "",
    springOn: !!l.in?.spring,
    springDamping: l.in?.spring ? String(l.in.spring.damping) : "14",
    springStiffness: l.in?.spring ? String(l.in.spring.stiffness) : "120",
    springMass: l.in?.spring ? String(l.in.spring.mass) : "1",
    fmtOv: Object.fromEntries(
      Object.entries(l.formats).map(([f, ov]) => [
        f,
        {
          inAt: ov.inAt != null ? String(ov.inAt) : "",
          inDur: ov.inDur != null ? String(ov.inDur) : "",
          outAt: ov.outAt != null ? String(ov.outAt) : "",
        },
      ]),
    ),
  };
}

export function clamp01(v: number): number {
  return Number.isNaN(v) ? 0.5 : Math.min(1, Math.max(0, v));
}

export function numOr(v: string, fallback: number): number {
  const n = Number.parseFloat(v);
  return Number.isNaN(n) ? fallback : n;
}

export function posOr(v: string, fallback: number): number {
  const n = numOr(v, fallback);
  return n > 0 ? n : fallback;
}

// 图层表单的分格式覆盖 → 数据（全空的格式不写入；未写字段继承基础值）
export function formToFormats(l: LayerForm): Record<string, { inAt?: number; inDur?: number; outAt?: number }> {
  const out: Record<string, { inAt?: number; inDur?: number; outAt?: number }> = {};
  for (const [f, ov] of Object.entries(l.fmtOv)) {
    const o: { inAt?: number; inDur?: number; outAt?: number } = {};
    if (ov.inAt.trim() !== "") o.inAt = intOr(ov.inAt, 0);
    if (ov.inDur.trim() !== "") o.inDur = Math.max(0, intOr(ov.inDur, 0));
    if (ov.outAt.trim() !== "") o.outAt = intOr(ov.outAt, 0);
    if (Object.keys(o).length > 0) out[f] = o;
  }
  return out;
}

// 自动编号：base-序号，避开已用名（图层 / 标记 / cue 一键落条用，零必填）
export function nextName(base: string, used: Set<string>): string {
  let n = 1;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

// 图层「高级时序」折叠头的状态徽标：区内有非默认已填值时摘要显示，不把已填数据藏得无声无息
export function layerAdvBadges(l: LayerForm, formats: string[]): string[] {
  const out: string[] = [];
  if (l.springOn) out.push("弹簧");
  if (l.staggerBy) out.push("stagger");
  for (const f of formats) {
    const ov = l.fmtOv[f];
    if (ov && (ov.inAt.trim() !== "" || ov.inDur.trim() !== "" || ov.outAt.trim() !== "")) {
      out.push(`${f}覆盖`);
    }
  }
  if (l.unitCount.trim() !== "") out.push("单元数覆盖");
  return out;
}

// 图层派生的时刻名（与服务端同一约定）：<layer>In / <layer>Settled / 有出场时 <layer>Out
export function layerFormMoments(l: LayerForm): string[] {
  const id = l.id.trim();
  if (!id) return [];
  const names = [`${id}In`, `${id}Settled`];
  if (l.outPreset) names.push(`${id}Out`);
  return names;
}
