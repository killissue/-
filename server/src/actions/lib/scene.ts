import { createHash } from "node:crypto";
import { sceneDraftRevisionSchema } from "../../../../shared/creative-draft-operation";
import { annotationDesignResourcesSchema } from "../../../../shared/annotation-resources";
import { parsedAnnotationResources } from "./run";
import { directorReferenceSchema, directorNoteSchema, parsedDirectorReference } from "../../../../shared/director-reference";
import { reverseSourceSchema, sourceMarkSchema } from "../../../../shared/reverse-engineering";
// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { asc, eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { findGuide } from "../../guides";
import { parseAssetRef } from "../../../../shared/route-decision";
import { availableDesignResources } from "../design-library";
import * as schema from "../../schema";
import { asRecord, parseGuideIds, parseJsonArray } from "./parse";

export const staggerSchema = z.object({
  by: z.enum(["word", "char", "line", "item"]),
  each: z.number().int().min(0),
  from: z.enum(["start", "end", "center"]),
});

export const springSchema = z.object({
  damping: z.number().positive(),
  stiffness: z.number().positive(),
  mass: z.number().positive(),
});

// 分格式时序覆盖：未写字段继承基础值（stagger / spring 不做分格式覆盖，与原项目一致）
export const formatOverrideSchema = z.object({
  inAt: z.number().int().optional(),
  inDur: z.number().int().min(0).optional(),
  outAt: z.number().int().optional(),
});

export const layerAnimSchema = z.object({
  preset: z.string(),
  at: z.number().int(),
  dur: z.number().int().min(0),
  // 逐单元延迟（仅入场有意义，出场忽略）
  stagger: staggerSchema.nullable().optional(),
  // 弹簧缓动（仅入场）：选了 spring 则 dur 被忽略，停稳帧数由服务端模拟实测
  spring: springSchema.nullable().optional(),
  // 单元数手填覆盖（item 的单元数只能来自这里；其余 by 也可用它覆盖内容推导值）
  unitCount: z.number().int().min(0).nullable().optional(),
});

export const layerSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["text", "shape", "image", "other"]),
  content: z.string(),
  at: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
  in: layerAnimSchema.nullable(),
  out: layerAnimSchema.nullable(),
  // 按格式名索引的时序覆盖，如 { vertical: { inAt: 12 } }
  formats: z.record(z.string(), formatOverrideSchema).optional(),
});

// 服务端归一化后的图层输出形状：可选字段一律补齐（stagger/spring/unitCount 为 null、formats 为 {}），
// 并附服务端算得的 units（单元数）与 spring_frames（弹簧停稳帧数，非弹簧为 null）
export const layerAnimOutSchema = z.object({
  preset: z.string(),
  at: z.number().int(),
  dur: z.number().int().min(0),
  stagger: staggerSchema.nullable(),
  spring: springSchema.nullable(),
  unitCount: z.number().nullable(),
});

export const layerOutSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["text", "shape", "image", "other"]),
  content: z.string(),
  at: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
  in: layerAnimOutSchema.nullable(),
  out: layerAnimOutSchema.nullable(),
  formats: z.record(z.string(), formatOverrideSchema),
  units: z.number(),
  spring_frames: z.number().nullable(),
});

export const markSchema = z.object({
  name: z.string().min(1),
  frame: z.number().int(),
  note: z.string(),
  // 标记载荷（与批注统一）：prompt 提示词 / skillId 着重技能（能力 slug）；都为空 = 普通规划标记
  prompt: z.string().default(""),
  skillId: z.string().default(""),
  source_mark: sourceMarkSchema.optional(),
});

export const cueSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["music", "sfx", "voice"]),
  file: z.string(),
  at: z.string(),
  gain: z.number().min(0).max(1),
  fadeOut: z.number().min(0),
});

export type LayerData = z.infer<typeof layerSchema>;

export type MarkData = z.infer<typeof markSchema>;

export type CueData = z.infer<typeof cueSchema>;

export type StaggerData = z.infer<typeof staggerSchema>;

export type SpringData = z.infer<typeof springSchema>;

export type FormatOverrideData = z.infer<typeof formatOverrideSchema>;

export function parseStagger(v: unknown): StaggerData | null {
  const o = asRecord(v);
  if (!o) return null;
  const by = o.by;
  const from = o.from;
  if (
    (by !== "word" && by !== "char" && by !== "line" && by !== "item") ||
    (from !== "start" && from !== "end" && from !== "center") ||
    typeof o.each !== "number"
  ) {
    return null;
  }
  return { by, each: Math.max(0, Math.trunc(o.each)), from };
}

export function parseSpring(v: unknown): SpringData | null {
  const o = asRecord(v);
  if (!o) return null;
  const { damping, stiffness, mass } = o;
  if (
    typeof damping !== "number" || !(damping > 0) ||
    typeof stiffness !== "number" || !(stiffness > 0) ||
    typeof mass !== "number" || !(mass > 0)
  ) {
    return null;
  }
  return { damping, stiffness, mass };
}

export function parseFormatOverrides(v: unknown): Record<string, FormatOverrideData> {
  const o = asRecord(v);
  if (!o) return {};
  const out: Record<string, FormatOverrideData> = {};
  for (const [k, raw] of Object.entries(o)) {
    const r = asRecord(raw);
    if (!r) continue;
    const ov: FormatOverrideData = {};
    if (typeof r.inAt === "number") ov.inAt = Math.trunc(r.inAt);
    if (typeof r.inDur === "number") ov.inDur = Math.max(0, Math.trunc(r.inDur));
    if (typeof r.outAt === "number") ov.outAt = Math.trunc(r.outAt);
    out[k] = ov;
  }
  return out;
}

export function parseAnim(v: unknown): LayerData["in"] {
  const o = asRecord(v);
  if (!o) return null;
  return {
    preset: typeof o.preset === "string" ? o.preset : "",
    at: typeof o.at === "number" ? Math.trunc(o.at) : 0,
    dur: typeof o.dur === "number" ? Math.max(0, Math.trunc(o.dur)) : 0,
    stagger: parseStagger(o.stagger),
    spring: parseSpring(o.spring),
    unitCount:
      typeof o.unitCount === "number"
        ? Math.max(0, Math.trunc(o.unitCount))
        : null,
  };
}

export function parseLayers(raw: string): LayerData[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o || typeof o.id !== "string" || !o.id) return [];
    const at = asRecord(o.at);
    const t = o.type;
    return [
      {
        id: o.id,
        type:
          t === "text" || t === "shape" || t === "image" || t === "other"
            ? t
            : "other",
        content: typeof o.content === "string" ? o.content : "",
        at: {
          x:
            typeof at?.x === "number"
              ? Math.min(1, Math.max(0, at.x))
              : 0.5,
          y:
            typeof at?.y === "number"
              ? Math.min(1, Math.max(0, at.y))
              : 0.5,
        },
        in: parseAnim(o.in),
        out: parseAnim(o.out),
        formats: parseFormatOverrides(o.formats),
      },
    ];
  });
}

export function parseMarks(raw: string): MarkData[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o || typeof o.name !== "string" || !o.name) return [];
    return [
      {
        name: o.name,
        frame: typeof o.frame === "number" ? Math.trunc(o.frame) : 0,
        note: typeof o.note === "string" ? o.note : "",
        ...(() => { const mark=sourceMarkSchema.safeParse(o.source_mark); return mark.success ? {source_mark:mark.data} : {}; })(),
        prompt: typeof o.prompt === "string" ? o.prompt : "",
        skillId:
          typeof o.skillId === "string"
            ? o.skillId
            : typeof o.skill_id === "string"
              ? o.skill_id
              : "",
      },
    ];
  });
}

export function parseCues(raw: string): CueData[] {
  return parseJsonArray(raw).flatMap((v) => {
    const o = asRecord(v);
    if (!o || typeof o.id !== "string" || !o.id) return [];
    const k = o.kind;
    return [
      {
        id: o.id,
        kind: k === "music" || k === "sfx" || k === "voice" ? k : "sfx",
        file: typeof o.file === "string" ? o.file : "",
        at: typeof o.at === "string" ? o.at : "0s",
        gain:
          typeof o.gain === "number"
            ? Math.min(1, Math.max(0, o.gain))
            : 0.8,
        fadeOut:
          typeof o.fadeOut === "number" ? Math.max(0, o.fadeOut) : 0,
      },
    ];
  });
}

// 图层可能派生的时刻名全集（用于标记名冲突校验）：<layer>In / <layer>Settled，有出场时另有 <layer>Out。
// 实际是否生成 Settled 由 computeSceneEvents 按「停稳帧晚于入场帧」判定。
export function layerMomentNames(layer: LayerData): string[] {
  const names = [`${layer.id}In`, `${layer.id}Settled`];
  if (layer.out) names.push(`${layer.id}Out`);
  return names;
}

/** 弹簧停稳帧数：半隐式欧拉按帧步进（dt = 1/fps，目标 1、自 0 起），
 *  |1-x|<0.001 且 |v|<0.001 连续 3 帧判停稳。纯函数，同参数同结果。 */
export function springSettleFrames(cfg: SpringData, fps: number): number {
  const dt = 1 / Math.max(1, fps);
  const cap = 200_000;
  let x = 0;
  let v = 0;
  let still = 0;
  for (let f = 1; f <= cap; f++) {
    const a = (-cfg.stiffness * (x - 1) - cfg.damping * v) / cfg.mass;
    v += a * dt;
    x += v * dt;
    if (Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.001) {
      still += 1;
      if (still >= 3) return f;
    } else {
      still = 0;
    }
  }
  return cap;
}

/** stagger 把图层拆成几个单元：unitCount 手填优先；否则从内容推导
 *  （word 按空格/标点切词、char 按字符数、line 按换行数、item 只能来自手填）。 */
export function unitsOf(layer: LayerData): number {
  const anim = layer.in;
  if (!anim?.stagger) return 1;
  if (anim.unitCount != null) return Math.max(0, anim.unitCount);
  const content = layer.content;
  switch (anim.stagger.by) {
    case "char":
      return Array.from(content).length;
    case "line":
      return content === "" ? 1 : content.split("\n").length;
    case "item":
      return 1;
    default:
      return content.split(/[\s\p{P}]+/u).filter(Boolean).length;
  }
}

/** 第 i 个单元（共 n 个）的 stagger 延迟帧（与原项目 staggerDelay 同式，含取整） */
export function staggerDelayOf(st: StaggerData, i: number, n: number): number {
  if (n <= 1) return 0;
  const order =
    st.from === "end"
      ? n - 1 - i
      : st.from === "center"
        ? Math.abs(i - (n - 1) / 2)
        : i;
  return Math.round(order * st.each);
}

export function staggerMaxDelay(st: StaggerData, units: number): number {
  let max = 0;
  for (let i = 0; i < units; i++) {
    max = Math.max(max, staggerDelayOf(st, i, units));
  }
  return max;
}

export type SceneEventsResult = {
  /** 合并后的事件表：事件名（<layer>In/Settled/Out）→ 场景局部帧 */
  merged: Record<string, number>;
  /** 各格式各自的事件表 */
  byFormat: Record<string, Record<string, number>>;
  /** 与 layers 同序的服务端计算量：单元数、弹簧停稳帧数（非弹簧为 null） */
  layerComputed: { units: number; springFrames: number | null }[];
};

/** 逐格式算事件再保守合并：In 取各格式最小、Settled 取最大、Out 取最小。
 *  Settled 实测停稳 = inAt + 最大单元延迟 + 有效时长（弹簧时为模拟停稳帧数，dur 被忽略），
 *  钳制到场景 dur（dur 未设定时不钳制）；仅当停稳帧晚于入场帧才生成 Settled。
 *  无 stagger/spring/分格式覆盖时结果与旧口径一致（Settled = inAt + dur）。 */
export function computeSceneEvents(
  layers: LayerData[],
  sceneDur: number,
  fps: number,
  formats: string[],
): SceneEventsResult {
  const fmts = formats.length > 0 ? formats : ["wide"];
  const clampF = (v: number): number =>
    sceneDur > 0
      ? Math.max(0, Math.min(sceneDur, Math.round(v)))
      : Math.max(0, Math.round(v));

  const layerComputed = layers.map((l) => {
    const spring = l.in?.spring ?? null;
    return {
      units: unitsOf(l),
      springFrames: spring ? springSettleFrames(spring, fps) : null,
    };
  });

  const byFormat: Record<string, Record<string, number>> = {};
  for (const fmt of fmts) {
    const ev: Record<string, number> = {};
    layers.forEach((l, idx) => {
      const ov = (l.formats ?? {})[fmt];
      const comp = layerComputed[idx] ?? { units: 1, springFrames: null };
      const inAt = clampF(l.in ? (ov?.inAt ?? l.in.at) : 0);
      ev[`${l.id}In`] = inAt;
      if (l.in) {
        const effDur =
          comp.springFrames !== null
            ? comp.springFrames
            : (ov?.inDur ?? l.in.dur);
        const delay = l.in.stagger
          ? staggerMaxDelay(l.in.stagger, comp.units)
          : 0;
        const settled = clampF(inAt + delay + effDur);
        if (settled > inAt) ev[`${l.id}Settled`] = settled;
      }
      if (l.out) {
        const rawOut = ov?.outAt ?? l.out.at;
        const resolved =
          rawOut < 0 ? Math.max(0, sceneDur + rawOut) : rawOut;
        ev[`${l.id}Out`] = clampF(resolved);
      }
    });
    byFormat[fmt] = ev;
  }

  const merged: Record<string, number> = {};
  const names = new Set(fmts.flatMap((f) => Object.keys(byFormat[f] ?? {})));
  for (const name of names) {
    const vals = fmts
      .map((f) => (byFormat[f] ?? {})[name])
      .filter((v): v is number => v !== undefined);
    if (vals.length === 0) continue;
    merged[name] = name.endsWith("Settled")
      ? Math.max(...vals)
      : Math.min(...vals);
  }
  return { merged, byFormat, layerComputed };
}

/** 解析项目 formats_json；旧数据/坏数据回退默认 [wide, vertical] */

// 场景的地址清单：场景本身、场景属性、每层的 <scene>.<layer> 与 .at / .in / .out
export function sceneAddresses(slug: string, layers: LayerData[]): string[] {
  const out: string[] = [slug, `${slug}.dur`, `${slug}.why`];
  for (const l of layers) {
    out.push(`${slug}.${l.id}`, `${slug}.${l.id}.at`);
    if (l.in) out.push(`${slug}.${l.id}.in`);
    if (l.out) out.push(`${slug}.${l.id}.out`);
  }
  return out;
}

// 场景的时刻清单（带场景前缀）：合并后实际生成的派生事件名（按图层顺序）+ 自定义标记名
export function sceneMomentNames(
  slug: string,
  layers: LayerData[],
  merged: Record<string, number>,
  marks: MarkData[],
): string[] {
  const out: string[] = [];
  for (const l of layers) {
    for (const suffix of ["In", "Settled", "Out"] as const) {
      const name = `${l.id}${suffix}`;
      if (name in merged) out.push(`${slug}.${name}`);
    }
  }
  for (const mk of marks) out.push(`${slug}.${mk.name}`);
  return out;
}

export type ResolveSceneData = {
  slug: string;
  title: string;
  durFrames: number;
  /** 派生时刻（合并后）+ 自定义标记，名 → 场景内帧 */
  events: Map<string, number>;
  layers: { id: string; inFrame: number | null; settledFrame: number | null }[];
};

export type MomentResolution = {
  input: string;
  scene_slug: string;
  scene_title: string;
  scene_index: number;
  frame: number;
  seconds: number;
  film_frame: number;
  film_seconds: number;
  prev_event: { name: string; frame: number } | null;
  transition: { layer: string; in_frame: number; settled_frame: number } | null;
  description: string;
};

export const momentResolutionSchema = z.object({
  input: z.string(),
  scene_slug: z.string(),
  scene_title: z.string(),
  scene_index: z.number(),
  frame: z.number(),
  seconds: z.number(),
  film_frame: z.number(),
  film_seconds: z.number(),
  prev_event: z.object({ name: z.string(), frame: z.number() }).nullable(),
  transition: z
    .object({
      layer: z.string(),
      in_frame: z.number(),
      settled_frame: z.number(),
    })
    .nullable(),
  description: z.string(),
});

export function buildResolveScenes(
  rows: SceneRow[],
  fps: number,
  formats: string[],
): ResolveSceneData[] {
  return rows.map((r) => {
    const layers = parseLayers(r.layersJson);
    const marks = parseMarks(r.marksJson);
    const ev = computeSceneEvents(layers, r.durFrames, fps, formats);
    const events = new Map<string, number>();
    for (const l of layers) {
      for (const suffix of ["In", "Settled", "Out"] as const) {
        const name = `${l.id}${suffix}`;
        const v = ev.merged[name];
        if (v !== undefined) events.set(name, v);
      }
    }
    for (const mk of marks) events.set(mk.name, mk.frame);
    return {
      slug: r.slug,
      title: r.title,
      durFrames: r.durFrames,
      events,
      layers: layers.map((l) => ({
        id: l.id,
        inFrame: ev.merged[`${l.id}In`] ?? null,
        settledFrame: ev.merged[`${l.id}Settled`] ?? null,
      })),
    };
  });
}

export function parseMomentSnapshot(raw: string): MomentResolution | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    if (typeof o.description !== "string" || typeof o.frame !== "number") {
      return null;
    }
    return v as MomentResolution;
  } catch {
    return null;
  }
}

export function resolveMomentAddress(
  scenesData: ResolveSceneData[],
  fps: number,
  rawExpr: string,
): MomentResolution {
  const expr = rawExpr.trim();
  if (!expr) throw new Error("时刻地址为空，请先填写要解析的地址");
  if (scenesData.length === 0) {
    throw new Error("该项目还没有任何场景，无法解析时刻地址");
  }
  const starts: number[] = [];
  {
    let acc = 0;
    for (const sc of scenesData) {
      starts.push(acc);
      acc += sc.durFrames;
    }
  }
  const totalFrames = starts.reduce(
    (s, _v, i) => s + (scenesData[i]?.durFrames ?? 0),
    0,
  );
  const round1 = (n: number): number => Math.round(n * 10) / 10;

  const finish = (sceneIdx: number, frame: number): MomentResolution => {
    const sc = scenesData[sceneIdx];
    if (!sc) throw new Error("场景定位失败");
    if (frame < 0) {
      throw new Error(
        `帧 ${frame} 小于 0，超出场景「${sc.slug}」的范围（场景从第 0 帧开始）`,
      );
    }
    if (sc.durFrames > 0 && frame > sc.durFrames) {
      throw new Error(
        `帧 ${frame} 超出场景「${sc.slug}」的时长范围（该场共 ${sc.durFrames} 帧，合法范围 0–${sc.durFrames}）`,
      );
    }
    let prev: { name: string; frame: number } | null = null;
    for (const [name, f] of sc.events) {
      if (f <= frame && (prev === null || f > prev.frame)) {
        prev = { name, frame: f };
      }
    }
    let transition: MomentResolution["transition"] = null;
    for (const l of sc.layers) {
      if (
        l.inFrame !== null &&
        l.settledFrame !== null &&
        frame >= l.inFrame &&
        frame < l.settledFrame
      ) {
        transition = {
          layer: l.id,
          in_frame: l.inFrame,
          settled_frame: l.settledFrame,
        };
        break;
      }
    }
    const filmFrame = (starts[sceneIdx] ?? 0) + frame;
    const seconds = round1(fps > 0 ? frame / fps : 0);
    const filmSeconds = round1(fps > 0 ? filmFrame / fps : 0);
    const description =
      `场景 ${sc.slug}（${sc.title}）· 场景内第 ${frame} 帧（${seconds}s）· 全片第 ${filmFrame} 帧（${filmSeconds}s）` +
      (prev
        ? ` · 最近事件 ${prev.name}（第 ${prev.frame} 帧）`
        : " · 之前无命名事件") +
      (transition
        ? ` · 过渡中：图层 ${transition.layer} 处于 In（第 ${transition.in_frame} 帧）与 Settled（第 ${transition.settled_frame} 帧）之间`
        : " · 不在过渡中");
    return {
      input: expr,
      scene_slug: sc.slug,
      scene_title: sc.title,
      scene_index: sceneIdx + 1,
      frame,
      seconds,
      film_frame: filmFrame,
      film_seconds: filmSeconds,
      prev_event: prev,
      transition,
      description,
    };
  };

  const locateFilmFrame = (filmFrame: number): MomentResolution => {
    if (totalFrames <= 0) {
      throw new Error(
        "项目场景都未设定时长（dur 为 0），全片帧无法定位；请先给场景设定时长，或改用 scene.事件 形式",
      );
    }
    if (filmFrame > totalFrames) {
      throw new Error(
        `全片共 ${totalFrames} 帧，帧 ${filmFrame} 越界（合法范围 0–${totalFrames}）`,
      );
    }
    if (filmFrame === totalFrames) {
      const lastIdx = scenesData.length - 1;
      const last = scenesData[lastIdx];
      return finish(lastIdx, last ? last.durFrames : 0);
    }
    for (let i = 0; i < scenesData.length; i++) {
      const sc = scenesData[i];
      if (!sc || sc.durFrames <= 0) continue;
      const start = starts[i] ?? 0;
      if (filmFrame >= start && filmFrame < start + sc.durFrames) {
        return finish(i, filmFrame - start);
      }
    }
    throw new Error(`全片帧 ${filmFrame} 无法定位到任何场景`);
  };

  // f<帧>：全片帧
  const fMatch = /^f(\d+)$/.exec(expr);
  if (fMatch) return locateFilmFrame(Number(fMatch[1]));
  // <秒>s：按项目 fps 换算成全片帧
  const sMatch = /^(\d+(?:\.\d+)?)s$/.exec(expr);
  if (sMatch) {
    return locateFilmFrame(Math.round(Number(sMatch[1]) * Math.max(1, fps)));
  }

  // scene.event 形式（scene 可为 slug 字面名或 #<序号>）
  const dot = expr.indexOf(".");
  const scenePart = dot >= 0 ? expr.slice(0, dot) : expr;
  const rest = dot >= 0 ? expr.slice(dot + 1) : "";

  let sceneIdx = -1;
  if (scenePart.startsWith("#")) {
    const nStr = scenePart.slice(1);
    if (!/^\d+$/.test(nStr) || Number(nStr) < 1) {
      throw new Error(
        `场景序号「${scenePart}」不合法，应为 #1、#2 这样的正整数序号`,
      );
    }
    const n = Number(nStr);
    if (n > scenesData.length) {
      throw new Error(
        `项目共有 ${scenesData.length} 个场景，没有第 ${n} 个场景`,
      );
    }
    sceneIdx = n - 1;
  } else {
    sceneIdx = scenesData.findIndex((s) => s.slug === scenePart);
    if (sceneIdx < 0) {
      throw new Error(
        `场景「${scenePart}」不存在（本项目场景：${scenesData.map((s) => s.slug).join("、")}）`,
      );
    }
  }
  const sc = scenesData[sceneIdx];
  if (!sc) throw new Error("场景定位失败");
  if (rest === "") return finish(sceneIdx, 0);

  const settledValues = [...sc.events.entries()]
    .filter(([name]) => name.endsWith("Settled"))
    .map(([, f]) => f);
  const eventValue = (name: string): number | undefined => {
    // 字面名优先：派生时刻与自定义标记先于保留名与偏移读法
    const literal = sc.events.get(name);
    if (literal !== undefined) return literal;
    if (name === "start") return 0;
    if (name === "mid") return Math.floor(sc.durFrames / 2);
    if (name === "end") return sc.durFrames;
    if (name === "settled") {
      return settledValues.length > 0 ? Math.max(...settledValues) : undefined;
    }
    return undefined;
  };
  const availableNames = (): string => {
    const names = [...sc.events.keys(), "mid", "end"];
    if (settledValues.length > 0) names.push("settled");
    return names.join("、");
  };
  const noSettledError = (): Error =>
    new Error(
      `场景「${sc.slug}」没有任何图层 Settled 时刻（图层入场未产生停稳帧），无法解析 settled`,
    );

  const literalVal = eventValue(rest);
  if (literalVal !== undefined) return finish(sceneIdx, literalVal);
  if (rest === "settled") throw noSettledError();

  const offMatch = /^(.*)([+-])(\d+)$/.exec(rest);
  if (offMatch) {
    const base = offMatch[1] ?? "";
    const sign = offMatch[2] === "-" ? -1 : 1;
    const num = Number(offMatch[3] ?? "0");
    const baseVal = eventValue(base);
    if (baseVal !== undefined) return finish(sceneIdx, baseVal + sign * num);
    if (base === "settled") throw noSettledError();
    throw new Error(
      `事件「${base}」在场景「${sc.slug}」中不存在（可用事件：${availableNames()}）`,
    );
  }
  throw new Error(
    `事件「${rest}」在场景「${sc.slug}」中不存在（可用事件：${availableNames()}）`,
  );
}

export type SceneRow = typeof schema.scenes.$inferSelect;

// Use the full stored record, not an identical-looking title or a coarse wall-clock stamp.
export function sceneDraftRevision(row: SceneRow) {
  return createHash("sha256").update(JSON.stringify(row)).digest("hex");
}

export function normAnim(a: LayerData["in"]): z.infer<typeof layerAnimOutSchema> | null {
  if (!a) return null;
  return {
    preset: a.preset,
    at: a.at,
    dur: a.dur,
    stagger: a.stagger ?? null,
    spring: a.spring ?? null,
    unitCount: a.unitCount ?? null,
  };
}

export function sceneOut(row: SceneRow, fps: number, formats: string[], library?: string, dataDir?: string) {
  const layers = parseLayers(row.layersJson);
  const marks = parseMarks(row.marksJson);
  const cues = parseCues(row.cuesJson);
  let designResources: Map<string, { id: string; title: string }> | undefined;
  const guides = parseGuideIds(row.guidesJson).flatMap((id) => {
    const g = findGuide(id);
    if (g) return [{ id: g.id, title: g.title, category: g.category }];
    const parsed = parseAssetRef(id);
    if (parsed.kind === "resource" || parsed.kind === "bare") {
      if (library && !designResources) designResources = availableDesignResources(library, undefined, dataDir);
      const entry = designResources?.get(parsed.id);
      if (entry || parsed.kind === "resource") {
        return [{
          id: `resource:${parsed.id}`,
          title: entry?.title ?? parsed.id,
          category: "design-resource",
          kind: "resource" as const,
          path: `guides/design-assets/${parsed.id}/prompt.md`,
        }];
      }
    }
    return [];
  });
  const ev = computeSceneEvents(layers, row.durFrames, fps, formats);
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    dur_frames: row.durFrames,
    dur_seconds:
      row.durFrames > 0 && fps > 0
        ? Math.round((row.durFrames / fps) * 10) / 10
        : null,
    intent: row.intent,
    style: row.style,
    ...(row.styleRef ? { style_ref: row.styleRef } : {}),
    camera: row.camera,
    motion: row.motion,
    material: row.material,
    sound: row.sound,
    keep: row.keep,
    avoid: row.avoid,
    layers: layers.map((l, i) => ({
      id: l.id,
      type: l.type,
      content: l.content,
      at: l.at,
      in: normAnim(l.in),
      out: normAnim(l.out),
      formats: l.formats ?? {},
      units: ev.layerComputed[i]?.units ?? 1,
      spring_frames: ev.layerComputed[i]?.springFrames ?? null,
    })),
    marks,
    cues,
    guides,
    carry: parseCarry(row.carryJson),
    director_reference: parsedDirectorReference(row.directorReferenceJson),
    director_note: row.directorNote || undefined,
    director_sound_resources: row.directorSoundResourcesJson!=="[]" ? parsedAnnotationResources(row.directorSoundResourcesJson) : undefined,
    addresses: sceneAddresses(row.slug, layers),
    moments: sceneMomentNames(row.slug, layers, ev.merged, marks),
    events: Object.entries(ev.merged).map(([name, frame]) => ({
      name,
      frame,
      by_format: Object.fromEntries(
        formats.map((f) => [f, (ev.byFormat[f] ?? {})[name] ?? null]),
      ),
    })),
    events_by_format: ev.byFormat,
    sort_order: row.sortOrder,
  };
}

export const sceneOutSchema = z.object({
  id: z.number(),
  title: z.string(),
  slug: z.string(),
  dur_frames: z.number(),
  dur_seconds: z.number().nullable(),
  intent: z.string(),
  style: z.string(),
  style_ref: z.string().optional(),
  camera: z.string(),
  motion: z.string(),
  material: z.string(),
  sound: z.string(),
  keep: z.string(),
  avoid: z.string(),
  layers: z.array(layerOutSchema),
  marks: z.array(markSchema),
  cues: z.array(cueSchema),
  guides: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string(),
      kind: z.enum(["guide", "resource"]).optional(),
      path: z.string().optional(),
    }),
  ),
  carry: z.object({ in: z.string(), out: z.string(), hold_frames: z.number(), performance_handoff: z.boolean().optional(), reverse_source:reverseSourceSchema.optional() }),
  addresses: z.array(z.string()),
  moments: z.array(z.string()),
  events: z.array(
    z.object({
      name: z.string(),
      frame: z.number(),
      by_format: z.record(z.string(), z.number().nullable()),
    }),
  ),
  events_by_format: z.record(z.string(), z.record(z.string(), z.number())),
  director_reference: directorReferenceSchema.optional(),
  director_note: directorNoteSchema.optional(),
  director_sound_resources: annotationDesignResourcesSchema.optional(),
  sort_order: z.number(),
});

// 场景衔接：in 从上一场带进来什么，out 留给下一场什么，hold_frames 本场计划的静止帧数
export const carrySchema = z.object({
  in: z.string().trim().max(300).default(""),
  out: z.string().trim().max(300).default(""),
  hold_frames: z.number().int().min(0).max(100000).default(0),
  performance_handoff: z.boolean().optional(),
  reverse_source:reverseSourceSchema.optional(),
});
export type SceneCarry = z.output<typeof carrySchema>;
export const EMPTY_CARRY: SceneCarry = { in: "", out: "", hold_frames: 0 };
export function parseCarry(raw: string | null | undefined): SceneCarry {
  try { return carrySchema.parse(JSON.parse(raw || "{}")); } catch { return { ...EMPTY_CARRY }; }
}
export const carryIsEmpty = (carry: SceneCarry) => !carry.in && !carry.out && carry.hold_frames === 0;

// 局部更新时，拼错字段不能被静默丢弃后仍提示保存成功。
export const sceneInput = z.strictObject({
  expected_scene_revision: sceneDraftRevisionSchema.optional(),
  id: z.number().int().positive().optional(),
  project_id: z.number().int().positive(),
  title: z.string().optional(),
  slug: z.string().optional(),
  dur_frames: z.number().int().min(0).optional(),
  intent: z.string().optional(),
  style: z.string().optional(),
  // 语义树风格 ref（候选见扩散 style_options）；省略保留，传空清除，传不同 ref 单场覆盖项目风格
  style_ref: z.string().trim().max(160).optional(),
  camera: z.string().optional(),
  motion: z.string().optional(),
  material: z.string().optional(),
  sound: z.string().optional(),
  keep: z.string().optional(),
  avoid: z.string().optional(),
  layers: z.array(layerSchema).optional(),
  marks: z.array(markSchema).optional(),
  cues: z.array(cueSchema).optional(),
  // 挂载的参考指南 id（指南库索引 id，如 css/fluid-scaling）；更新省略则保留
  guide_ids: z.array(z.string()).optional(),
  // 场景衔接；更新省略则保留
  carry: z.strictObject({ in:z.string().trim().max(300).optional(), out:z.string().trim().max(300).optional(),
    hold_frames:z.number().int().min(0).max(100000).optional(), performance_handoff:z.boolean().optional(), reverse_source:reverseSourceSchema.optional() }).optional(),
}, {
  error: issue => {
    if (issue.code !== "unrecognized_keys") return undefined;
    const keys = issue.keys.map(key => JSON.stringify(key)).join("、");
    const hint = issue.keys.includes("why") ? "。why 是任务包中的字段，保存场景请使用 intent" : "";
    return `upsertScene 不支持顶层字段 ${keys}${hint}`;
  },
});

export const SLUG_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

export const MARK_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

// 旧场景（V0.1 八字段）打开时自动补齐：无 slug 的按顺序补 scene-N（避开已占用），不丢任何已填内容
export async function ensureSceneSlugs(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.scenes)
    .where(eq(schema.scenes.projectId, projectId))
    .orderBy(asc(schema.scenes.sortOrder), asc(schema.scenes.id));
  const used = new Set(rows.map((r) => r.slug).filter((s) => s !== ""));
  let n = 1;
  for (const r of rows) {
    if (r.slug) continue;
    while (used.has(`scene-${n}`)) n += 1;
    const slug = `scene-${n}`;
    used.add(slug);
    n += 1;
    await db
      .update(schema.scenes)
      .set({ slug })
      .where(eq(schema.scenes.id, r.id));
    r.slug = slug;
  }
  return rows;
}

// 兼容原导出位置（2026-11-23 为消除 project ↔ scene 循环依赖迁到 ./parse）
export { parseFormats } from "./parse";
