import { readFile } from "node:fs/promises";

export const ribbonDefaults = Object.freeze({ amplitude: 1, speed: 1, twist: 1 });
export const chapters = Object.freeze({ jelly: 0, tentacle: 90, ribbon: 180 });
export const keyPoses = Object.freeze({ jelly: [12, 29, 46], tentacle: [104, 130, 165], ribbon: [186, 206, 239] });
export const legacySceneHash = "9cca600233bdc63eaf89573b243dd6bd4e5117a08de0f2a2ec12a7392273f960";
const limits = { amplitude: [.2, 1.2], speed: [.25, 2], twist: [0, 1.35] };

export function ribbonParameters(input, previous = ribbonDefaults) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("丝带配方需要一个 JSON 对象");
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(limits, name)) throw new Error(`丝带配方没有参数 ${name}`);
    const [minimum, maximum] = limits[name];
    if (!Number.isFinite(value) || value < minimum || value > maximum) throw new Error(`${name} 应在 ${minimum} 到 ${maximum} 之间`);
  }
  return { amplitude: input.amplitude ?? previous.amplitude, speed: input.speed ?? previous.speed, twist: input.twist ?? previous.twist };
}

export async function readRibbonParameters(path, previous = ribbonDefaults) {
  return path ? ribbonParameters(JSON.parse(await readFile(path, "utf8")), previous) : { ...previous };
}
