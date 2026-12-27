import { z } from "zod";

export const preferencesSchema = z
  .object({
    palette: z.enum(["porcelain", "inkroom"]),
    // 新建执行单的全局默认用途：work 工作模式 / pretrain 预训练。
    default_run_intent: z.enum(["work", "pretrain"]),
    theme: z.enum(["system", "light", "dark"]),
    density: z.enum(["comfortable", "compact"]),
    start_page: z.enum(["overview", "projects", "runs"]),
    review_muted: z.boolean(),
    review_rate: z.union([
      z.literal(0.5),
      z.literal(1),
      z.literal(1.5),
      z.literal(2),
    ]),
    show_markers: z.boolean(),
    show_resolved: z.boolean(),
    studio_library: z.enum(["auto", "show", "hide"]),
    studio_inspector: z.boolean(),
    studio_filmstrip: z.boolean(),
    studio_all_batches: z.boolean(),
    lci_capture: z.boolean(),
    default_rewrite_skill: z.string().trim().min(1).max(256).nullable(),
  })
  .strict();
export type Preferences = z.infer<typeof preferencesSchema>;
export const DEFAULT_PREFERENCES: Preferences = {
  palette: "porcelain",
  default_run_intent: "work",
  theme: "system",
  density: "comfortable",
  start_page: "overview", // 今天页三步为默认面，账本模块下沉一层
  review_muted: true,
  review_rate: 1,
  show_markers: true,
  show_resolved: true,
  studio_library: "auto",
  studio_inspector: true,
  studio_filmstrip: true,
  studio_all_batches: false,
  lci_capture: true,
  default_rewrite_skill: null,
};
// The local defaults preview stored this retired key alongside unrelated UI preferences.
export function storedPreferences({motion_baseline: _retired, ...values}: Record<string, unknown>) {
  return { ...DEFAULT_PREFERENCES, ...values };
}
export function parsePreferences(raw: string | null | undefined): Preferences {
  try {
    const parsed = preferencesSchema.safeParse(storedPreferences(JSON.parse(raw || "{}")));
    return parsed.success ? parsed.data : { ...DEFAULT_PREFERENCES };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}
