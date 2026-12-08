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

// Stream-copy assembly can only hard cut. A zero-duration match cut still requires
// authoring on both sides, and custom instructions are not a renderer contract.
export function assertIndependentSceneExport(scenes, sceneId) {
  for (const [index, scene] of scenes.entries()) {
    const transition = scene.transition_to_next;
    if (transition == null) continue;
    const next = scenes[index + 1]?.id;
    if (sceneId !== undefined && sceneId !== scene.id && sceneId !== next && sceneId !== transition.scene_id) continue;
    if (next && transition.scene_id === next && transition.resource?.id === "hard-cut" &&
        transition.resource.duration_ms === 0) continue;
    const boundary = scene.id + " → " + (next ?? "无后续场景");
    const name = transition.resource?.name || "无法识别的转场";
    throw new Error(`冻结场景 ${boundary} 已指定「${name}」，不能按独立镜头硬切；请用包含这段转场的连续合成导出，或明确调整规划后新建执行单`);
  }
}
