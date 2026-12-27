// Shared pixel budget for both the browser capture and the export service.
// Resolution is opt-in; existing 540p and fixed path-tracing are unchanged.
export const storyRasterResolutions = /** @type {const} */ (["540p", "720p", "1080p"]);
export const storyRasterSizes = Object.freeze({
  "540p": Object.freeze({width:960,height:540}),
  "720p": Object.freeze({width:1280,height:720}),
  "1080p": Object.freeze({width:1920,height:1080}),
});
export const storyExportPixelBudget = 3600 * 960 * 540;
export const storyExportPngLimit = 10_000_000;
export const storyExportLineLimit = 13_500_000;
/**
 * @param {"raster"|"pathtrace"} mode
 * @param {typeof storyRasterResolutions[number] | undefined} resolution
 */
export function storyExportSize(mode, resolution) {
  if (mode === "pathtrace") {
    if(resolution !== undefined) throw Error("路径追踪试片分辨率固定为 320×180");
    return {width:320,height:180};
  }
  if(mode !== "raster" || (resolution !== undefined && !storyRasterResolutions.includes(resolution)))
    throw Error("影棚视频分辨率不支持");
  return storyRasterSizes[resolution ?? "540p"];
}
/** @param {number} width @param {number} height */
export function storyExportMaxFrames(width,height) {
  return Math.min(3600,Math.floor(storyExportPixelBudget/(width*height)));
}
