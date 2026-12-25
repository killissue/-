// Fixed local dependencies only. Do not resolve paths from an RPC request.
export function shotFiles(adapter) {
  if (adapter === "wind-title") return [
    "shared/wind-title-controls.ts","shared/live-preview.ts","shared/sketch-wind.ts",
    "shared/sketch-scripts.ts","shared/wind-title-shot.ts","library/guides/design-assets/wind-title/canvas.json",
    "client/src/live/sampler.ts","client/src/live/scenes/wind-title.live.ts"];
  if (adapter !== "shelter" && adapter !== "fiber") throw Error("未登记的试演适配器");
  return ["shared/shot-scenes.ts","shared/live-preview.ts","client/src/live/sampler.ts",
    "client/src/live/scenes/"+adapter+".live.ts",
    ...(adapter==="shelter"?["client/src/live/scenes/shelter-art.js"]:[])];
}
