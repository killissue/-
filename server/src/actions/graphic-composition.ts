import { defineAction, z } from "../../../runtime/actions";
import { motionBpmSchema } from "../../../shared/beat-grid";
import { HARD_TEXT_FLOOR_PX } from "../../../shared/vector-design-unit/contract";
import {
  COMPOSITION_LIMITS,
  assignTextSlots,
  mondrianSplit,
  renderCompositionSvg,
  type TextSlotRole,
  type TextSlotSpec,
} from "../../../shared/vector-design-unit/composition";
import { sanitizeSvg } from "../../../shared/vector-design-unit/sanitize";
import { BusinessError } from "./lib/audit";

const hexColor = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "色值须为 #RGB 或 #RRGGBB");
const slotId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/, "文字槽 id 须为安全标识");
const canvasEdge = z.number().finite().positive().max(8192);
const aspectSchema = z.enum(["16:9", "3:4", "9:16", "1:1"]);
const textSlotRole = z.enum(["headline", "metric", "body", "caption", "meta"]);

const textSlotSchema = z.strictObject({
  id: slotId,
  role: textSlotRole,
  minWidth: z.number().finite().positive().max(8192),
  minHeight: z.number().finite().positive().max(8192),
  minFontPx: z.number().finite().min(HARD_TEXT_FLOOR_PX).max(512).optional(),
  priority: z.number().finite().optional(),
  allowAccent: z.boolean().optional(),
  preferAccent: z.boolean().optional(),
});

const requestSchema = z.strictObject({
  width: canvasEdge,
  height: canvasEdge,
  aspect: aspectSchema.optional(),
  seed: z.number().int(),
  textSlots: z.array(textSlotSchema).min(1).max(COMPOSITION_LIMITS.maxTextSlots),
  cellFills: z.record(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/), hexColor).optional(),
  allowAccent: z.boolean().optional(),
  preferAccent: z.boolean().optional(),
  bpm: motionBpmSchema.optional(),
  flow: z.enum(["z", "column"]).optional(),
}).superRefine((value, ctx) => {
  if (!value.aspect) return;
  const [aw, ah] = value.aspect.split(":").map(Number);
  if (!aw || !ah) return;
  if (Math.abs(value.width / value.height - aw / ah) > 0.02) {
    ctx.addIssue({ code: "custom", message: "画幅宽高与 aspect 不一致", path: ["aspect"] });
  }
});

const assignedSlotSchema = z.strictObject({
  id: z.string(),
  role: textSlotRole,
  order: z.number().int().positive(),
  cellIds: z.array(z.string()),
  minFontPx: z.number(),
  sharedAxis: z.strictObject({
    kind: z.enum(["left", "top", "baseline", "none"]),
    value: z.number().optional(),
  }),
  revealBeat: z.number(),
  revealSec: z.number(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  onAccent: z.boolean(),
  ink: z.enum(["#000000", "#ffffff"]).optional(),
});

const responseSchema = z.strictObject({
  width: z.number(),
  height: z.number(),
  seed: z.number().int(),
  bpm: z.number(),
  slots: z.array(assignedSlotSchema),
  svg: z.string(),
});

function assertNoExternalUrl(svg: string): void {
  const withoutXmlns = svg.replace(/\sxmlns(?::[\w-]+)?="http:\/\/www\.w3\.org\/[^"]*"/gi, "");
  if (/(?:https?:|\/\/|javascript:|data:text\/html|file:)/i.test(withoutXmlns)) {
    throw new BusinessError("构成 SVG 含有外部地址，已拒绝返回");
  }
}

export const graphicCompositionActions = {
  composeGraphicLayout: defineAction({
    readOnly: true,
    description: "按画幅、seed 与 1–6 个文字槽做平面构成：整幅 Mondrian 分割、按阅读顺序分配槽位，色块承载时用相对亮度选择黑/白墨色。可选 aspect、cellFills（仅 #RGB/#RRGGBB）、allowAccent、preferAccent 与 bpm（40–240）。纯计算，返回 slots 与经 sanitizeSvg 消毒的 svg，不写磁盘、不返回外部 URL。",
    request: requestSchema,
    response: responseSchema,
    handler: (_ctx, args) => {
      try {
        const split = mondrianSplit({
          width: args.width,
          height: args.height,
          seed: args.seed,
          textSafeZone: null,
        });
        const specs: TextSlotSpec[] = args.textSlots.map(slot => ({
          id: slot.id,
          role: slot.role as TextSlotRole,
          minWidth: slot.minWidth,
          minHeight: slot.minHeight,
          ...(slot.minFontPx !== undefined ? { minFontPx: slot.minFontPx } : {}),
          ...(slot.priority !== undefined ? { priority: slot.priority } : {}),
          allowAccent: slot.allowAccent ?? args.allowAccent,
          preferAccent: slot.preferAccent ?? args.preferAccent,
        }));
        const assigned = assignTextSlots(split.cells, specs, {
          ...(args.bpm !== undefined ? { bpm: args.bpm } : {}),
          ...(args.flow !== undefined ? { flow: args.flow } : {}),
          ...(args.allowAccent !== undefined ? { allowAccent: args.allowAccent } : {}),
          ...(args.cellFills !== undefined ? { cellFills: args.cellFills } : {}),
        });
        const rendered = renderCompositionSvg({
          width: args.width,
          height: args.height,
          cells: assigned.cells,
          textSlots: assigned.slots,
          ...(args.cellFills !== undefined ? { cellFills: args.cellFills } : {}),
        });
        const svg = sanitizeSvg(rendered);
        assertNoExternalUrl(svg);
        return {
          width: args.width,
          height: args.height,
          seed: args.seed,
          bpm: assigned.bpm,
          slots: assigned.slots,
          svg,
        };
      } catch (error) {
        if (error instanceof BusinessError) throw error;
        throw new BusinessError(error instanceof Error ? error.message : "平面构成失败");
      }
    },
  }),
};
