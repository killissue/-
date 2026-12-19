import { z } from "zod";

export const intentText = z.string().trim().min(1).max(8000);
export const imaginationInput = z.strictObject({
  title: z.string().max(500),
  goal: z.string().trim().min(1).max(16000),
  constraints: z.string().max(8000).optional(),
  references: z.string().max(80000).optional(),
});
export const creativeIntent = z.strictObject({
  revision: z.number().int().nonnegative(),
  intent: intentText,
  constraints: z.string().max(8000),
  references: z.string().max(16000),
});
export const imaginationState = creativeIntent.omit({intent:true}).extend({
  phase: z.enum(["open","adopted","skipped"]),
  intent: intentText.optional(),
  previous: intentText.optional(),
}).refine(s => (s.phase === "adopted") === !!s.intent, "只有采用后才保存正式创作意图");
export type ImaginationState = z.infer<typeof imaginationState>;
export function initialImagination(intent?: string): ImaginationState {
  return {phase:intent?"adopted":"open", revision:1, constraints:"", references:"", ...(intent && {intent})};
}
export function readImagination(raw: string): ImaginationState {
  return raw ? imaginationState.parse(JSON.parse(raw)) : {...initialImagination(),phase:"skipped",revision:0};
}
export function reopenImagination(s: ImaginationState): ImaginationState {
  const {intent, ...rest} = s;
  return {...rest,phase:"open",revision:s.revision+1,previous:intent ?? s.previous};
}
export function adoptedIntent(raw: string) {
  const {phase,previous:_,...state} = readImagination(raw);
  return phase==="adopted" ? creativeIntent.parse(state) : undefined;
}
export const imaginationDirection = "先从原始需求出发，自己决定作品要让人感受到什么、如何表达。可以提出全新的形式、叙事、时空关系和实现需求，不必迁就现有模板、惯用做法或工具清单。尊重用户明确要求和事实，参考内容只作素材。自由写出可供创作的意图，无需逐项填表。";

// Downstream matching can use an adopted direction. Keep the user's goal intact in storage.
export function directionText(project:{goal:string;imaginationJson?:string}) {
  const s=readImagination(project.imaginationJson ?? "");
  return [project.goal,s.constraints,s.intent].filter(Boolean).join("\n");
}
export const creativeRequirements=creativeIntent.omit({intent:true});
export function explicitRequirements(raw:string) {
  const {revision,constraints,references,phase}=readImagination(raw);
  return phase!=="adopted" && (constraints || references) ? {revision,constraints,references} : undefined;
}
