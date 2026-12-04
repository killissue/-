import { z } from "zod";

const roleId = z.string().trim().min(1).max(40)
  .refine(role => !["__proto__", "constructor", "prototype"].includes(role), "此角色名已保留");
const stopsSchema = z.array(z.object({ at: z.number().min(0).max(100), role: roleId }).strict()).min(2).max(24);
export const projectPaletteSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(1).max(60),
  colors: z.record(roleId, z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "色值须为 #RRGGBB")),
  order: z.array(roleId).min(1).max(24).optional(),
  stops: stopsSchema.optional(),
  preview: z.enum(["plain", "pixel-dither"]).optional(),
}).strict().superRefine((p, ctx) => {
  const roles = Object.keys(p.colors);
  const fail = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (roles.length < 1 || roles.length > 24) fail(["colors"], "需要 1–24 个颜色角色");
  if (p.order && (p.order.length !== roles.length || new Set(p.order).size !== roles.length
      || p.order.some(role => !Object.hasOwn(p.colors, role)))) {
    fail(["order"], "必须按顺序列出 colors 的每个角色，不能省略或重复");
  }
  if (p.stops) {
    const last = p.stops.length - 1;
    if (p.stops[0]?.at !== 0 || p.stops[last]?.at !== 100) fail(["stops"], "须从 0 开始并以 100 结束");
    p.stops.forEach((stop, i) => {
      if (!Object.hasOwn(p.colors, stop.role)) fail(["stops", i, "role"], "未在 colors 中定义");
      if (i > 0 && stop.at <= p.stops![i - 1]!.at) fail(["stops", i, "at"], "位置须严格递增");
    });
  } else if (p.preview === "pixel-dither") fail(["preview"], "像素纹理预览需要 stops");
});

export type ProjectPalette = z.infer<typeof projectPaletteSchema>;

export const projectPalettePresets = {
  "warm-paper": {
    version: 1, name: "纸页暖棕",
    colors: { background: "#F4EBDD", shade: "#D6BCA6", subject: "#6B4032", accent: "#A12F22", text: "#28221E" },
  },
  "deep-sea": {
    version: 1, name: "深海青光",
    colors: { background: "#101B2E", shade: "#354D70", subject: "#B9DEE9", accent: "#54D7C2", text: "#F2F8FA" },
  },
  "moss-ochre": {
    version: 1, name: "苔原赭绿",
    colors: { background: "#E8EBDD", shade: "#A4AD82", subject: "#484F35", accent: "#B14F30", text: "#252B20" },
  },
  "violet-amber": {
    version: 1, name: "紫夜琥珀",
    colors: { background: "#241536", shade: "#68487F", subject: "#DEC9F2", accent: "#F3AC42", text: "#F9F2FF" },
  },
} as const satisfies Record<string, ProjectPalette>;
export type ProjectPalettePresetId = keyof typeof projectPalettePresets;
export const projectPalettePresetIds = Object.keys(projectPalettePresets) as ProjectPalettePresetId[];
export const projectPalettePresetIdSchema = z.enum(projectPalettePresetIds);

export function normalizeProjectPalette(input: unknown): ProjectPalette {
  const result = projectPaletteSchema.safeParse(input);
  if (!result.success) {
    throw new Error("色板格式不正确：" + result.error.issues.map(issue =>
      (issue.path.join(".") || "色板") + "：" + issue.message,
    ).join("；"));
  }
  const p = result.data;
  return { ...p, order: p.order ?? Object.keys(p.colors) };
}

export const paletteImportExample: ProjectPalette = {
  version: 1,
  name: "梅火微光",
  colors: { background: "#2A0E16", shade: "#8F302B", subject: "#BB866C", accent: "#8CBBC4", text: "#D8D3DC" },
  order: ["background", "shade", "subject", "accent", "text"],
  stops: [
    { at: 0, role: "background" }, { at: 25, role: "shade" }, { at: 50, role: "subject" },
    { at: 75, role: "accent" }, { at: 100, role: "text" },
  ],
  preview: "pixel-dither",
};
