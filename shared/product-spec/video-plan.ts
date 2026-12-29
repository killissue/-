import { z } from "zod";
import {
  DEFAULT_MOTION_BPM,
  alignDurationToBars,
  assertMotionBpm,
  motionBpmSchema,
} from "../beat-grid.ts";
import type { ProductSpec } from "./contract.ts";
import { assertVerified, formatMl, formatMm, type VerifyResult } from "./verify.ts";

export const PRODUCT_VIDEO_PLAN_SCHEMA = "product-video-plan@1" as const;

export type VideoShotOverlay = {
  kind: "callout" | "overlay";
  field: string;
  text: string;
};

export type VideoShotPlan = {
  id: string;
  title: string;
  duration_s: number;
  camera: string;
  subtitle: string;
  homologous_fields: string[];
  overlays?: VideoShotOverlay[];
};

export type ProductVideoPlan = {
  schema: typeof PRODUCT_VIDEO_PLAN_SCHEMA;
  source: "product-spec@1";
  product_name: string;
  geometric: VerifyResult["annotations"]["geometric"];
  render_preview: VerifyResult["annotations"]["render_preview"];
  shots: VideoShotPlan[];
  bpm?: number;
};

export type VideoPlanOptions = {
  bpm?: number;
};

const overlaySchema = z.object({
  kind: z.enum(["callout", "overlay"]),
  field: z.string(),
  text: z.string(),
});

const shotSchema = z.object({
  id: z.string(),
  title: z.string(),
  duration_s: z.number().positive(),
  camera: z.string(),
  subtitle: z.string(),
  homologous_fields: z.array(z.string()),
  overlays: z.array(overlaySchema).optional(),
});

const videoPlanSchema = z.object({
  schema: z.literal(PRODUCT_VIDEO_PLAN_SCHEMA),
  source: z.literal("product-spec@1"),
  product_name: z.string(),
  geometric: z.unknown(),
  render_preview: z.unknown(),
  shots: z.array(shotSchema).min(1),
  bpm: motionBpmSchema.optional(),
});

export function parseProductVideoPlan(input: unknown): ProductVideoPlan {
  const parsed = videoPlanSchema.parse(input);
  if (parsed.bpm !== undefined) assertMotionBpm(parsed.bpm);
  return parsed as ProductVideoPlan;
}

export function buildVideoPlan(spec: ProductSpec, verification: VerifyResult, options: VideoPlanOptions = {}): ProductVideoPlan {
  assertVerified(verification);
  const bpm = options.bpm === undefined ? DEFAULT_MOTION_BPM : assertMotionBpm(options.bpm);
  const geo = verification.annotations.geometric;
  const volume = `${formatMl(geo.computed_volume_ml)} ml`;
  const size = `高 ${formatMm(geo.height_mm)} mm，口径 ${formatMm(geo.top_diameter_mm)} mm，底径 ${formatMm(geo.bottom_diameter_mm)} mm`;
  const handle = geo.handle
    ? `把手净空 ${formatMm(geo.handle.clearance_height_mm)} × ${formatMm(geo.handle.clearance_width_mm)} mm`
    : "无把手";
  const lid = geo.lid
    ? `杯盖配合间隙 ${formatMm(geo.lid.fit_clearance_mm)} mm`
    : "无杯盖";
  const heat = spec.material.heat_resistant ? "防烫杯壁" : "常规杯壁";
  const shot = (plan: VideoShotPlan): VideoShotPlan => ({
    ...plan,
    duration_s: alignDurationToBars(plan.duration_s, bpm),
  });

  return {
    schema: PRODUCT_VIDEO_PLAN_SCHEMA,
    source: "product-spec@1",
    product_name: spec.name,
    geometric: geo,
    render_preview: verification.annotations.render_preview,
    bpm,
    shots: [
      shot({
        id: "hero-open",
        title: "开场外观英雄角",
        duration_s: 4,
        camera: "三分之四侧前方英雄机位，完整露出杯身轮廓",
        subtitle: `${spec.name} · ${spec.positioning} · 标称 ${formatMl(geo.target_volume_ml)} ml`,
        homologous_fields: ["target_volume_ml", "name", "positioning"],
      }),
      shot({
        id: "orbit-dims",
        title: "360° 结构与尺寸标注",
        duration_s: 6,
        camera: "绕杯身一周，叠加与规格卡同源的毫米尺寸",
        subtitle: `${size}。以上尺寸来自同一份几何实算。`,
        homologous_fields: ["height_mm", "top_diameter_mm", "bottom_diameter_mm"],
      }),
      shot({
        id: "section-capacity",
        title: "剖面讲容量与防烫握感",
        duration_s: 6,
        camera: "正视剖面，标出液面、壁厚与把手净空",
        subtitle: `实算容积 ${volume}，${heat}。`,
        homologous_fields: ["computed_volume_ml", "wall_thickness_mm", "bottom_thickness_mm", "handle", "lid"],
        overlays: [
          { kind: "callout", field: "wall_thickness_mm", text: `壁厚 ${formatMm(geo.wall_thickness_mm)} mm` },
          { kind: "callout", field: "bottom_thickness_mm", text: `底厚 ${formatMm(geo.bottom_thickness_mm)} mm` },
          { kind: "overlay", field: "handle", text: handle },
          { kind: "overlay", field: "lid", text: lid },
        ],
      }),
      shot({
        id: "close-points",
        title: "收尾卖点卡",
        duration_s: 4,
        camera: "回到英雄角，叠加卖点卡",
        subtitle: spec.selling_points.join(" · "),
        homologous_fields: ["selling_points", "computed_volume_ml"],
      }),
    ],
  };
}
