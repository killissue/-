/** @param {import("./design-sketch").SketchShape} shape */
function shapeUsesAppearance(shape) {
  return shape.kind === "primitive3d" || !!shape.cast || !!shape.rough ||
    [shape.font,shape.fontSize,shape.fontWeight,shape.letterSpacing,shape.textAlign].some(value=>value!==undefined) ||
    (!!shape.surface && (shape.surface.material !== "flat" || shape.surface.texture !== "none"));
}

/** Whether the legacy PixiJS painter would drop appearance features.
 * @param {import("./design-sketch").SketchDocument} doc */
export function sketchUsesAppearance(doc) {
  return !!doc.light||doc.keyframes.some(frame => frame.shapes.some(shapeUsesAppearance));
}

/** Default and only implicit painter for 2D design sketches.
 * @param {import("./design-sketch").SketchDocument} doc @param {string} [requested] */
export function selectSketchRenderer(doc, requested) {
  if (requested === undefined || requested === "svg") return "svg";
  if (requested !== "pixi") throw new Error("草图渲染器只接受 svg 或 pixi。");
  if (sketchUsesAppearance(doc)) throw new Error("旧 PixiJS 渲染不支持此稿的材质、纹理、手绘外观、基础 3D 元素或新字体/投影参数，请使用默认 SVG。");
  return "pixi";
}
