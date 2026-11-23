// 由 server/src/actions.ts 原样迁出（拆分第 1 步，2026-11-22），逻辑未改。
import { z } from "../../../../runtime/actions";

export const okResponse = z.object({ ok: z.literal(true) });

export function parseJsonArray(raw: string): unknown[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function parseStringArray(raw: string): string[] {
  return parseJsonArray(raw).filter(
    (v): v is string => typeof v === "string",
  );
}

/** 触发词归一化：trim、去空、去重保序 */
export function normalizeTriggers(raw: string[]): string[] {
  const out: string[] = [];
  for (const t of raw) {
    const v = t.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

// 锚定图（评价 shots）：引用式 {label, ref}，与执行单 outputs 同口径
export const shotSchema = z.object({ label: z.string(), ref: z.string() });

export function parseShots(raw: string): z.infer<typeof shotSchema>[] {
  return parseJsonArray(raw).flatMap((v) => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return [
        {
          label: typeof o.label === "string" ? o.label : "",
          ref: typeof o.ref === "string" ? o.ref : "",
        },
      ];
    }
    return [];
  });
}
