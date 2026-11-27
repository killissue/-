import { z } from "zod";

export const creativeContextSchema = z.strictObject({
  kind: z.enum(["text", "design", "review"]),
  title: z.string().trim().min(1).max(180),
  context: z.string().trim().max(1800),
});

export const creativeOptionsSchema = z.strictObject({ suggestions: z.array(z.strictObject({ title: z.string(), text: z.string() })) });
export type CreativeContext = z.infer<typeof creativeContextSchema>;
export type CreativeOption = z.infer<typeof creativeOptionsSchema>["suggestions"][number];
export type CreativeResult = { source: "model" | "local"; suggestions: CreativeOption[]; notice?: string };

export const lessonFeedbackLimit = 2400;
export const lessonFeedbackSchema = z.strictObject({ feedback: z.string().trim().min(1).max(lessonFeedbackLimit) });
export const lessonDraftSchema = z.strictObject({ rule: z.string(), why: z.string(), check_text: z.string(), triggers: z.array(z.string()) });
export type LessonDraft = z.infer<typeof lessonDraftSchema>;
export type LessonDraftResult = { draft: LessonDraft | null; notice?: string };

export function creativeContext(kind: CreativeContext["kind"], title: string, context: string): CreativeContext {
  return { kind, title: title.trim().slice(0, 180) || "当前内容", context: context.trim().slice(0, 1800) };
}

export function localCreativeOptions(input: CreativeContext): CreativeOption[] {
  if (input.kind === "text") {
    const excerpt = input.context.split(/[。！？!?\n]/u)[0]?.trim().slice(0, 22);
    return [{ title: "补可观察细节", text: excerpt ? `请核对「${excerpt}」能否用一个动作、物件或可观察的结果具体说明，再确定此处是否需要调整。` : "请核对这段的判断是否有可见动作或具体细节支撑。" },
      { title: "检查上下文衔接", text: "请检查这一段与上一句之间的因果或转折，必要时补一句让观众能接上前后的信息。" }];
  }
  if (input.kind === "design") {
    return [{ title: "动作先行", text: `为「${input.title}」试一个先出现动作、再揭示结果的方案。用同一机位表现因果，比较解释是否更直观。` },
      { title: "静下来交代关系", text: `为「${input.title}」试一个固定机位。先用主体的位置和视线交代关系，再决定何时切近景。` }];
  }
  return [{ title: "核对视线重点", text: `请检查「${input.title}」此处的视觉重心是否和文案强调的主体一致。若有偏移，标出抢视线的元素。` },
    { title: "对照前后帧", text: `请比较「${input.title}」当前时刻与前后帧，检查主体是否跳位、动作是否衔接。如需调整，标出起止时间。` }];
}

export function appendCreativeNote(draft: string, suggestion: string) {
  const current = draft.trimEnd();
  return current.includes(suggestion) ? draft : current ? `${current}\n\n${suggestion}` : suggestion;
}
