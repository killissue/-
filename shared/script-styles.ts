import { z } from "zod";

export const SCRIPT_STYLE_PRESETS = [
  { id: "question-led", label: "问题驱动科普", description: "从具体疑问切入，按因果顺序解释，结尾回答开头的问题。" },
  { id: "storytelling", label: "故事叙述", description: "跟随人物或事件推进，用具体行动和转折带出信息。" },
  { id: "step-by-step", label: "步骤讲解", description: "先说明目标，再逐步讲清操作和每一步的判断依据。" },
  { id: "concise-voiceover", label: "凝练旁白", description: "用短句留下关键信息，把动作和细节交给画面。" },
] as const;

export const scriptStyleSchema = z.enum(["", ...SCRIPT_STYLE_PRESETS.map(style => style.id)]);
export type ScriptStyleId = z.infer<typeof scriptStyleSchema>;

export function findScriptStyle(id: string) {
  return SCRIPT_STYLE_PRESETS.find(style => style.id === id);
}
