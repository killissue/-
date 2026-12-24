// Fixed local dependencies only. Do not resolve paths from an RPC request.
export function shotFiles(adapter) {
  if (adapter !== "shelter" && adapter !== "fiber") throw Error("未登记的试演适配器");
  return ["shared/shot-scenes.ts","shared/live-preview.ts","client/src/live/sampler.ts",
    "client/src/live/scenes/"+adapter+".live.ts",
    ...(adapter==="shelter"?["client/src/live/scenes/shelter-art.js"]:[])];
}
