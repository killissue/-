import * as bundled from "../library/design-systems/gsap/units/skills/gsap-timeline-ease/assets/gsap.min.js";

// The supplied distribution supports CommonJS bundlers and direct browser loading.
const gsap = Reflect.get(bundled, "gsap") ?? Reflect.get(bundled, "default")?.gsap ?? Reflect.get(globalThis, "gsap");
if (!gsap?.timeline || !gsap?.utils?.interpolate) throw new Error("无法加载基础元素动效的 GSAP 核心");

export const basicElementMotionVersion = gsap.version;

export function createBasicElementTimeline() {
  return gsap.timeline({ paused: true, defaults: { ease: "none" } });
}

/** @type {(from: number, to: number, progress: number) => number} */
export const interpolateBasicElement = gsap.utils.interpolate;
