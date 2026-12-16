/** Short-edge limits for a 16:9 frame. Keep lower resolutions at native size. */
export const videoQualities = {
  "480p":  { label:"小文件", width:854, height:480, crf:28, audio:96 },
  "720p":  { label:"标准", width:1280, height:720, crf:23, audio:128 },
  "1080p": { label:"高清", width:1920, height:1080, crf:18, audio:192 },
  "1440p": { label:"超清", width:2560, height:1440, crf:17, audio:224 },
  "2160p": { label:"4K", width:3840, height:2160, crf:16, audio:256 },
};

/** @param {number} width @param {number} height @param {keyof typeof videoQualities} quality */
export function videoExportSize(width,height,quality) {
  const q=videoQualities[quality];
  const ratio=Math.min(1,q.width/Math.max(width,height),q.height/Math.min(width,height));
  const even = /** @param {number} value */ value=>Math.max(2,Math.min(Math.floor(value/2),Math.round(value*ratio/2))*2);
  return {width:even(width),height:even(height)};
}

// Export frames sample the same timeline in seconds. Never write these values back to a project.
/**
 * @param {{fps:number, total:number}} timeline Frozen edit clock.
 * @param {{fps:30|60, orientation:"wide"|"vertical", quality?:keyof typeof videoQualities}} target
 */
export function planVideoExport(timeline, target) {
  if (!Number.isSafeInteger(timeline.fps) || timeline.fps < 1 || timeline.fps > 120 ||
      !Number.isSafeInteger(timeline.total) || timeline.total < 1) throw new Error("请先建立有时长的冻结时间轴");
  if (![30, 60].includes(target.fps) || !["wide", "vertical"].includes(target.orientation)) throw new Error("请选择画幅与 30 / 60 fps");
  const scaled = timeline.total * target.fps;
  if (!Number.isSafeInteger(scaled) || scaled % timeline.fps !== 0) {
    throw new Error("此导出帧率无法精确保留总时长。请选择另一档，不会自动补帧或截断。");
  }
  const vertical = target.orientation === "vertical";
  const profile = videoQualities[target.quality ?? "1080p"];
  if (!profile?.width) throw new Error("不支持的导出品质");
  return {
    timeline_fps: timeline.fps, timeline_frames: timeline.total,
    width: vertical ? profile.height : profile.width, height: vertical ? profile.width : profile.height,
    fps: target.fps, frames: scaled / timeline.fps, duration_seconds: timeline.total / timeline.fps,
  };
}

/** @param {number} outputFrame @param {{fps:number,timeline_fps:number}} plan */
export function editFrameAtOutputFrame(outputFrame, plan) {
  return outputFrame * plan.timeline_fps / plan.fps;
}
