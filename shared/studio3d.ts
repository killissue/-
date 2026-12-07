import { z } from "zod";

export const studioPresets = {
  subject: { vessel: "珐琅罐", module: "光学模组" },
  surface: { original: "原材质", brushed: "拉丝金属" },
  light: { studio: "影棚柔光", overcast: "阴天漫射", daylight: "日光", sunset: "夕照" },
  hdri: { none: "使用布光预设", "studio-softbox": "柔光箱 HDRI", "sky-clouds": "云层 HDRI" },
  look: { none: "原色", warm: "暖色", cool: "冷色", contrast: "高对比", faded: "低对比", "teal-orange": "青橙", noir: "黑白" },
  backdrop: { natural: "随环境", slate: "岩灰", pearl: "珍珠白" },
  camera: { wide: "全景", close: "近景", side: "侧视" },
  move: { still: "固定", push: "推近", orbit: "绕拍" },
} as const;

const keysOf = <T extends Record<string, string>>(presets: T) => Object.keys(presets) as (keyof T & string)[];
export const studioSettingsSchema = z.strictObject({
  subject: z.enum(keysOf(studioPresets.subject)), surface: z.enum(keysOf(studioPresets.surface)).optional(), light: z.enum(keysOf(studioPresets.light)), hdri: z.enum(keysOf(studioPresets.hdri)),
  look: z.enum(keysOf(studioPresets.look)), backdrop: z.enum(keysOf(studioPresets.backdrop)), camera: z.enum(keysOf(studioPresets.camera)), move: z.enum(keysOf(studioPresets.move)),
});
export type StudioSettings = z.infer<typeof studioSettingsSchema>;
export const initialStudioSettings: StudioSettings = {
  subject: "vessel", surface: "original", light: "studio", hdri: "none", look: "none", backdrop: "slate", camera: "wide", move: "still",
};
export const studioMotionDuration = 3;

export function studioMotionEnd(recipe: Record<string, unknown>) {
  const motion = recipe["motion"];
  const duration = motion && typeof motion === "object" && "duration" in motion ? motion.duration : 0;
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0 ? Math.min(duration, 60) : 0;
}

type Vector = [number, number, number];
const part = (id: string, label: string, geometry: string, material: string, translation: Vector, scale: Vector) =>
  ({ id, label, geometry, material, parent: "subject", translation, scale });

const subjects = {
  vessel: {
    extent: 1.85, center: 0.94,
    parts: [
      part("foot", "罐底", "cylinder", "graphite", [0, .075, 0], [.69, .16, .69]),
      part("body", "珐琅罐体", "cylinder", "enamel", [0, .83, 0], [.77, 1.37, .77]),
      part("rim", "黄铜颈圈", "cylinder", "brass", [0, 1.52, 0], [.80, .07, .80]),
      part("lid", "罐盖", "cylinder", "enamel", [0, 1.62, 0], [.75, .15, .75]),
      part("knob", "端盖旋钮", "cylinder", "brass", [0, 1.8, 0], [.23, .22, .23]),
    ],
  },
  module: {
    extent: 2.58, center: 0.56,
    parts: [
      part("foot", "底板", "box", "graphite", [0, .08, 0], [2.56, .16, 1.63]),
      part("body", "合金机身", "box", "sand", [0, .47, 0], [2.4, .63, 1.43]),
      part("rim", "镜头固定环", "cylinder", "brass", [.39, .87, 0], [.66, .24, .66]),
      part("lid", "镜头座", "cylinder", "graphite", [.39, 1.01, 0], [.56, .15, .56]),
      part("lens", "光学镜面", "cylinder", "enamel", [.39, 1.11, 0], [.47, .08, .47]),
      part("switch", "校准拨块", "box", "enamel", [-.73, .84, 0], [.34, .15, .45]),
    ],
  },
};

const cameras: Record<StudioSettings["camera"], Vector> = {
  wide: [1.63, .94, 2.16], close: [1.40, .78, 1.83], side: [2.55, .79, .45],
};
const backdrops = {
  natural: {},
  slate: { skyTop: [.055, .075, .105], skyBottom: [.19, .24, .3] },
  pearl: { skyTop: [.47, .50, .55], skyBottom: [.75, .76, .74] },
};

// 67js 自己烘焙的、可随项目保存的固定种子图。投射贴图，无需引入 TSL 或外部文件。
function studioBrushedMetal(roughness: number) {
  const grain = () => ({ noise: {
    scale: 2, octaves: 1, seed: 19,
    at: { mapping: { vector: { coord: "generated" }, scale: [2, 20, 1] } },
  } });
  return {
    type: "graph", mapping: "box", size: .48, axis: "x", resolution: 256,
    graph: {
      color: { ramp: { value: grain(), stops: [[0, .78], [1, 1]] } },
      roughness: { ramp: { value: grain(), stops: [[0, roughness - .10], [1, roughness + .10]] } },
    },
  };
}

export function buildStudioRecipe(settings: StudioSettings) {
  const subject = subjects[settings.subject];
  const target: Vector = [0, subject.center, 0];
  const offset = cameras[settings.camera];
  const eyeAt = (scale: number, angle: number): Vector => [
    (offset[0] * Math.cos(angle) + offset[2] * Math.sin(angle)) * subject.extent * scale,
    target[1] + offset[1] * subject.extent * scale,
    (offset[2] * Math.cos(angle) - offset[0] * Math.sin(angle)) * subject.extent * scale,
  ];
  const eye = eyeAt(1, 0);
  const orbit = settings.move === "orbit";
  const motion = settings.move === "still" ? undefined : {
    duration: studioMotionDuration, loop: false, tracks: [{ kind: "camera", property: "eye",
      interpolation: orbit ? "LINEAR" : "SMOOTH", keyframes: orbit ?
        [0, 1, 2, 3].map(time => ({ time, value: eyeAt(1, time * .36) })) :
        [{ time: 0, value: eye }, { time: studioMotionDuration, value: eyeAt(.77, 0) }],
    }],
  };
  const background = settings.hdri !== "none" || settings.backdrop === "natural" ? {} : backdrops[settings.backdrop];
  return {
    format: "67js.scene", schemaVersion: 1,
    geometries: [{ id: "cylinder", type: "cylinder", segments: 64 }, { id: "box", type: "box", bevel: .04 }],
    materials: [
      { id: "enamel", color: [.025, .25, .29], metallic: .18, roughness: .31 },
      { id: "graphite", color: [.039, .041, .047], metallic: .24, roughness: .49 },
      { id: "brass", color: [.72, .43, .17], metallic: .66, roughness: .43 },
      { id: "sand", color: [.43, .35, .25], metallic: .34, roughness: .4 },
    ].map(material => settings.surface === "brushed" &&
      (material.id === "brass" || (settings.subject === "module" && material.id === "sand"))
      ? { ...material, roughness: 1, anisotropy: .32, pattern: studioBrushedMetal(material.roughness) }
      : material),
    nodes: [{ id: "subject", label: studioPresets.subject[settings.subject] }, ...subject.parts],
    camera: { eye, target, fov: 36 },
    effects: { exposure: .82 },
    environment: { setup: settings.light, world: true, ...background,
      ...(settings.hdri !== "none" ? { hdri: settings.hdri } : {}),
      ...(settings.look !== "none" ? { look: settings.look } : {}),
    },
    ...(motion ? { motion } : {}),
  };
}

const studioRunId = z.number().int().positive().optional();
export const studioPreviewSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("template"), settings: studioSettingsSchema, time: z.number().min(0).max(studioMotionDuration),
    run_id: studioRunId, project_id: z.number().int().positive().optional() }),
  z.strictObject({ source: z.literal("project"), project_id: z.number().int().positive(), run_id: studioRunId, recipe_id: z.number().int().positive(),
    content_hash: z.string().regex(/^[a-f0-9]{64}$/), time: z.number().min(0).max(60) }),
]);
export type StudioPreviewRequest = z.infer<typeof studioPreviewSchema>;
