import { interpolateBasicElement } from "../../shared/basic-element-motion.mjs";
import type { SketchDocument } from "../../shared/design-sketch";
import { sketchBaseFrameAt as sampleBase, sketchFrameAt as sampleSketch } from "../../shared/sketch-playback";

export function sketchFrameAt(doc: SketchDocument, frame: number) {
  return sampleSketch(doc, frame, interpolateBasicElement);
}

export function sketchBaseFrameAt(doc: SketchDocument, frame: number) {
  return sampleBase(doc, frame, interpolateBasicElement);
}
