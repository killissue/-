// Export frames sample the same timeline in seconds. Never write these values back to a project.
/**
 * @param {{fps:number, total:number}} timeline Frozen edit clock.
 * @param {{fps:30|60, orientation:"wide"|"vertical"}} target
 */
export function planVideoExport(timeline, target) {
  if (!Number.isSafeInteger(timeline.fps) || timeline.fps < 1 || timeline.fps > 120 ||
      !Number.isSafeInteger(timeline.total) || timeline.total < 1) throw new Error("请先建立有时长的冻结时间轴");
  if (![30, 60].includes(target.fps) || !["wide", "vertical"].includes(target.orientation)) throw new Error("请选择 1080p 的画幅与 30 / 60 fps");
  const scaled = timeline.total * target.fps;
  if (!Number.isSafeInteger(scaled) || scaled % timeline.fps !== 0) {
    throw new Error("此导出帧率无法精确保留总时长。请选择另一档，不会自动补帧或截断。");
  }
  const vertical = target.orientation === "vertical";
  return {
    timeline_fps: timeline.fps, timeline_frames: timeline.total,
    width: vertical ? 1080 : 1920, height: vertical ? 1920 : 1080,
    fps: target.fps, frames: scaled / timeline.fps, duration_seconds: timeline.total / timeline.fps,
  };
}

/** @param {number} outputFrame @param {{fps:number,timeline_fps:number}} plan */
export function editFrameAtOutputFrame(outputFrame, plan) {
  return outputFrame * plan.timeline_fps / plan.fps;
}
