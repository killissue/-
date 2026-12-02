import { z } from "zod";
import { scriptParagraphs } from "./script-paragraphs";

export const transitionIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const transitionResourceSchema = z.object({
  version: z.literal(1), id: transitionIdSchema, name: z.string().trim().min(1).max(60),
  duration_ms: z.number().int().min(0).max(5000),
  instruction: z.string().trim().min(1).max(600),
}).strict();
export type TransitionResource = z.infer<typeof transitionResourceSchema>;
export const transitionResources = [
  { version:1, id:"hard-cut", name:"硬切", duration_ms:0, instruction:"直接切到后段，不叠化、不插黑。" },
  { version:1, id:"dissolve", name:"交叉溶解", duration_ms:420, instruction:"前画面淡出与后画面淡入重叠，避免主体同时变得不可读。" },
  { version:1, id:"fade-black", name:"渐隐入黑", duration_ms:600, instruction:"前画面渐隐至黑，再从黑淡入下一画面。" },
  { version:1, id:"wipe", name:"横向擦除", duration_ms:360, instruction:"由左向右揭开下一画面，保持字幕安全区。" },
  { version:1, id:"match-cut", name:"形状匹配切", duration_ms:0, instruction:"让前后段的形状、位置或运动方向对齐，然后硬切。" },
] satisfies TransitionResource[];
export const transitionRegistryKey = "script_transition_resources";
export const customTransitionsSchema = z.array(transitionResourceSchema).max(100)
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length
    && rows.every(row => !transitionResources.some(builtin => builtin.id === row.id)), "转场 ID 重复或已被内置转场保留");

export function paragraphBoundary(script: string, leftStart: number, rightStart: number) {
  const parts = scriptParagraphs(script);
  const i = parts.findIndex(part => part.start === leftStart);
  const left = parts[i], right = parts[i + 1];
  return i >= 0 && left && right?.start === rightStart ? { left, right } : null;
}

export const transitionStatsKey = "script_transition_stats";
export const transitionStatSchema = z.object({id:transitionIdSchema, favorite:z.boolean(), uses:z.number().int().nonnegative()});
export const transitionStatsSchema = z.array(transitionStatSchema).max(105)
  .refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length,"转场统计包含重复 ID");
export const transitionPickerResourceSchema = transitionResourceSchema.extend({favorite:z.boolean(),uses:z.number().int().nonnegative()});
export type TransitionPickerResource = z.infer<typeof transitionPickerResourceSchema>;
