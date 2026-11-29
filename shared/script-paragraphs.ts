export type ScriptParagraph = { start: number; end: number; text: string; title: string };
export type ScriptSpan = Pick<ScriptParagraph, "start" | "end">;

export function scriptParagraphs(text: string, offset = 0): ScriptParagraph[] {
  const paragraphs: ScriptParagraph[] = [];
  const append = (start: number, end: number) => {
    const body = text.slice(start, end);
    if (!body.trim()) return;
    const heading = body.trimStart().split(/[\r\n。！？!?；;]/u, 1)[0]!.replace(/^#{1,6}\s+/u, "");
    const characters = Array.from(heading);
    paragraphs.push({ start: offset + start, end: offset + end, text: body,
      title: characters.length > 22 ? characters.slice(0, 22).join("") + "…" : heading || "正文" });
  };
  let start = 0;
  for (const separator of text.matchAll(/(?:\r\n|\r(?!\n)|\n)(?:[^\S\r\n]*(?:\r\n|\r(?!\n)|\n))+/gu)) {
    append(start, separator.index);
    start = separator.index + separator[0].length;
  }
  append(start, text.length);
  return paragraphs;
}

export function scriptParagraphSource({ start, text }: Pick<ScriptParagraph, "start" | "text">): ScriptSpan {
  const from = start + text.length - text.trimStart().length;
  return { start: from, end: from + text.trim().length };
}
