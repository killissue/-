/** @param {import("./design-sketch").SketchShape} shape */
function shapeUsesAppearance(shape) {
  return shape.kind === "primitive3d" ||
    (!!shape.surface && (shape.surface.material !== "flat" || shape.surface.texture !== "none"));
}

/** Styled documents share the editor's SVG painter in preview, proof and video export.
 * @param {import("./design-sketch").SketchDocument} doc */
export function sketchUsesAppearance(doc) {
  return doc.keyframes.some(frame => frame.shapes.some(shapeUsesAppearance));
}
