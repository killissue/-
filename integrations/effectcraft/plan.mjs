import { z } from "zod";

// Author-owned declarative input, never a native command list or a script.
// Layer IDs are strictly internal identifiers; text and font are plain values.
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
const finite = z.number().finite();
const xy = z.tuple([finite.min(-4096).max(4096), finite.min(-4096).max(4096)]);
const size = z.tuple([finite.min(1).max(4096), finite.min(1).max(4096)]);
const scale = z.tuple([finite.min(0).max(400), finite.min(0).max(400)]);
const opacity = finite.min(0).max(100);
const rotation = finite.min(-1080).max(1080);
const frame = z.number().int().min(0).max(299);
function track(value) {
  return z.array(z.strictObject({ frame, value })).min(1).max(40);
}
const keys = z.strictObject({
  position: track(xy).optional(),
  scale: track(scale).optional(),
  opacity: track(opacity).optional(),
  rotation: track(rotation).optional(),
});
const common = {
  id, position: xy, scale: scale.optional(), opacity: opacity.optional(),
  rotation: rotation.optional(), keyframes: keys.optional(),
  gaussianBlur: finite.min(0).max(32).optional(),
};
const stroke = z.strictObject({ color: hex, width: finite.min(0.5).max(24) });
const shape = z.strictObject({
  ...common, type: z.literal("shape"),
  shape: z.enum(["rect", "rounded", "ellipse"]), size,
  fill: hex.nullable(), stroke: stroke.optional(),
});
const text = z.strictObject({
  ...common, type: z.literal("text"),
  text: z.string().min(1).max(160).refine(s => !/[\x00-\x08\x0B-\x1F\x7F]/u.test(s), "unsupported control characters"),
  // System font family name, not a font file path.
  font: z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N} -]{0,47}$/u).default("DejaVu Sans"),
  size: finite.min(6).max(160), color: hex,
});
export const effectcraftPlanSchema = z.strictObject({
  schema: z.literal("forma-effectcraft-composition/v1"),
  width: z.number().int().min(64).max(1920).refine(n => n % 2 === 0),
  height: z.number().int().min(64).max(1080).refine(n => n % 2 === 0),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30)]),
  frames: z.number().int().min(2).max(300),
  background: hex,
  layers: z.array(z.discriminatedUnion("type", [shape, text])).min(1).max(40),
}).superRefine((plan, ctx) => {
  const fail = (message, path) => ctx.addIssue({ code: "custom", message, path });
  if (plan.width * plan.height * plan.frames > 250_000_000)
    fail("render is above V1 pixel-frame budget", ["frames"]);
  const ids = new Set();
  let totalKeys = 0;
  plan.layers.forEach((layer, i) => {
    if (ids.has(layer.id)) fail("duplicate layer id", ["layers", i, "id"]);
    ids.add(layer.id);
    if (layer.type === "shape" && layer.fill === null && !layer.stroke)
      fail("a shape must have fill or stroke", ["layers", i, "fill"]);
    for (const [key, values] of Object.entries(layer.keyframes ?? {})) {
      if (!values) continue;
      totalKeys += values.length;
      // Native interpolation is authored between explicit frame-zero and later keys.
      if (values[0].frame !== 0) fail("keyframe track must begin at frame 0", ["layers", i, "keyframes", key]);
      let prev = -1;
      for (const item of values) {
        if (item.frame <= prev || item.frame >= plan.frames)
          fail("keyframes must be strictly ascending inside the composition", ["layers", i, "keyframes", key]);
        prev = item.frame;
      }
    }
  });
  if (totalKeys > 400) fail("too many keyframes", ["layers"]);
});

export function compileEffectcraftPlan(raw) {
  const plan = effectcraftPlanSchema.parse(raw);
  const commands = [];
  const add = (command, params) => commands.push({ command, params });
  const comp = "Forma Composition";
  add("comp.new", {
    name: comp, width: plan.width, height: plan.height,
    frameRate: plan.fps, duration: plan.frames / plan.fps, background: plan.background,
  });
  // Opaque, independently editable background. Input layers are back to front.
  add("layer.newSolid", {
    name: "Forma Background", color: plan.background, width: plan.width, height: plan.height,
  });
  for (const layer of plan.layers) {
    const name = `Layer_${layer.id}`;
    if (layer.type === "shape") {
      add("layer.newShape", {
        kind: layer.shape, name, size: layer.size, position: layer.position,
        ...(layer.fill === null ? { fillType: "none" } : { fill: layer.fill, fillType: "solid" }),
        ...(layer.stroke ? { stroke: layer.stroke.color, strokeWidth: layer.stroke.width, strokeType: "solid" } : {}),
      });
    } else {
      add("layer.newText", { name, text: layer.text, position: layer.position,
        font: layer.font, size: layer.size, fill: layer.color });
    }
    const normalize = (key, v) => key === "position" ? [...v, 0] : key === "scale" ? [...v, 100] : v;
    for (const key of ["position", "scale", "opacity", "rotation"]) {
      if (layer[key] !== undefined && key !== "position")
        add("prop.set", { layer: name, path: "transform/" + key, value: normalize(key, layer[key]) });
      for (const k of layer.keyframes?.[key] ?? [])
        add("prop.addKey", { layer: name, path: "transform/" + key,
          time: k.frame / plan.fps, value: normalize(key, k.value) });
    }
    if (layer.gaussianBlur !== undefined && layer.gaussianBlur > 0) {
      add("effect.apply", { effect: "Gaussian Blur", layers: [name] });
      // There is exactly one allowed effect for a layer.
      add("prop.set", { layer: name, path: "effects/#1/blurriness", value: layer.gaussianBlur });
    }
  }
  return { plan, comp, commands };
}
