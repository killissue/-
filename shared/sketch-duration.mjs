export const sketchBlankBackground = "#263B52";

// 旧草图没有独立编辑预留区，维持原导出长度。分片只按含画面内容的片段计算末端；
// 中间的空档按绝对帧地址保留，仅有说明或未使用的编辑尾区不增加时长。
/** @param {{frames: number, sections?: readonly {id: string, end: number}[], keyframes: readonly {section_id?: string, background: string, shapes: readonly unknown[]}[]}} doc */
export function sketchRenderFrames(doc) {
  if (!doc.sections) return doc.frames;
  const content = new Set(doc.keyframes.filter(frame => frame.shapes.length ||
    frame.background.toLowerCase() !== sketchBlankBackground.toLowerCase()).map(frame => frame.section_id));
  return doc.sections.reduce((end, section) => content.has(section.id) ? Math.max(end, section.end) : end, 0);
}
