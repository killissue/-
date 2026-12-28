export const stages = [
  /音频|音效|配音|旁白|音乐|audio|sound|tts/,
  /剪辑|渲染|导出|编码|ffmpeg|render/,
  /文案|稿件|改写|script|draft/,
  /视觉|分镜|动画|动效|画面|设计|美术|visual|motion|art|canvas/,
  /审查|审片|验收|质检|review|qc/,
];

export function terms(text: string) {
  const result = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]{2,}/g) ?? []) {
    if (/^[a-z0-9]/.test(word)) result.add(word);
    else for (let i = 1; i < word.length; i++) result.add(word.slice(i - 1, i + 1));
  }
  for (const term of ["动画", "动效", "设计", "视觉", "画面", "渲染", "展示", "视频", "制作", "效果", "成片", "工具", "本地", "镜头", "风格", "code", "animation"]) result.delete(term);
  if (text.includes("雪")) result.add("雪");
  return result;
}
