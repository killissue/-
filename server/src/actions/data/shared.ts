// 由 server/src/actions.ts 原样迁出（拆分第 8 组，2026-11-22），逻辑未改。
import { asRecord } from "../lib/parse";

// An archived recipe is opaque backup data, never opened as an executable scene.
export function parseRecipeJson(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    const o = asRecord(v);
    return o ?? {};
  } catch {
    return {};
  }
}
