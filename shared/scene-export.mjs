// Freeze exact export intervals without rounding story time or altering the editor clock.
export function sceneExportRanges(scenes, editFps, outputFps) {
  if (!Number.isSafeInteger(editFps) || !Number.isSafeInteger(outputFps) || editFps <= 0 || outputFps <= 0)
    throw new Error("场景导出需要可核验的整数帧率");
  let end = 0;
  const ids = new Set();
  return scenes.map(scene => {
    if (!scene.id || ids.has(scene.id) || !Number.isSafeInteger(scene.dur) || scene.dur <= 0)
      throw new Error("逐镜导出要求唯一场景地址及正整数时长");
    ids.add(scene.id);
    const first = end;
    end += scene.dur;
    const first_frame = first * outputFps / editFps, end_frame = end * outputFps / editFps;
    if (!Number.isSafeInteger(first_frame) || !Number.isSafeInteger(end_frame))
      throw new Error("场景边界不能对齐导出帧率");
    return { scene_id: scene.id, first_frame, end_frame, frames:end_frame-first_frame };
  });
}
