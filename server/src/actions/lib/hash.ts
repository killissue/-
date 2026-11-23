// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import * as schema from "../../schema";
import { asRecord } from "./parse";

// ---------- 哈希与漂移检测（三条原则之三：双向同步 + 漂移检测 + 最小变更） ----------
// 规范化序列化：对象键递归排序后 JSON 化——同一份内容不论键序如何写，
// 得到的字符串恒等，哈希才可比。这是配方 content_hash、执行单规划指纹、
// 配方三表 diff 的共同口径。
export function stableStringify(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) {
    return `[${v.map((x) => stableStringify(x)).join(",")}]`;
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

// SHA-256 纯实现（FIPS 180-4）：动作层不能引入 node:crypto 等宿主模块，
// 故在此按标准实现，输入按 UTF-8 编码。仅用于内容哈希/指纹比对。
export const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const msg = new Uint8Array(totalLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(totalLen - 4, bitLen >>> 0);
  dv.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000));
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < totalLen; off += 64) {
    for (let t = 0; t < 16; t += 1) {
      W[t] = dv.getUint32(off + t * 4);
    }
    for (let t = 16; t < 64; t += 1) {
      const w15 = W[t - 15] ?? 0;
      const w2 = W[t - 2] ?? 0;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      W[t] =
        ((W[t - 16] ?? 0) + s0 + (W[t - 7] ?? 0) + s1) >>> 0;
    }
    let a = H[0] ?? 0;
    let b = H[1] ?? 0;
    let c = H[2] ?? 0;
    let d = H[3] ?? 0;
    let e = H[4] ?? 0;
    let f = H[5] ?? 0;
    let g = H[6] ?? 0;
    let h = H[7] ?? 0;
    for (let t = 0; t < 64; t += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 =
        (h + s1 + ch + (SHA256_K[t] ?? 0) + (W[t] ?? 0)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = ((H[0] ?? 0) + a) >>> 0;
    H[1] = ((H[1] ?? 0) + b) >>> 0;
    H[2] = ((H[2] ?? 0) + c) >>> 0;
    H[3] = ((H[3] ?? 0) + d) >>> 0;
    H[4] = ((H[4] ?? 0) + e) >>> 0;
    H[5] = ((H[5] ?? 0) + f) >>> 0;
    H[6] = ((H[6] ?? 0) + g) >>> 0;
    H[7] = ((H[7] ?? 0) + h) >>> 0;
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}

/** 配方内容哈希：对配方规范化 JSON 算 SHA-256（服务端生成，保存/更新/导入时刷新）。
 * 规范化口径：键递归排序之外，三表（geometries/materials/nodes）按 id 排序后再序列化——
 * 三表是 id 键的集合，行序不承载语义，同一配方换行序重存哈希不变；
 * 其余数组（如 position 坐标）保持原序。 */
export function recipeContentHash(recipe: unknown): string {
  const root = asRecord(recipe);
  if (!root) return sha256Hex(stableStringify(recipe));
  const canon: Record<string, unknown> = { ...root };
  for (const table of ["geometries", "materials", "nodes"] as const) {
    const arr = root[table];
    if (Array.isArray(arr)) {
      canon[table] = [...arr].sort((a, b) => {
        const ia = asRecord(a);
        const ib = asRecord(b);
        const ka = ia && typeof ia.id === "string" ? ia.id : "";
        const kb = ib && typeof ib.id === "string" ? ib.id : "";
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    }
  }
  return sha256Hex(stableStringify(canon));
}

/** 由配方全文字段（recipe_json 字符串）算内容哈希；解析失败按空对象计 */
export function hashRecipeJsonString(recipeJson: string): string {
  try {
    return recipeContentHash(JSON.parse(recipeJson) as unknown);
  } catch {
    return recipeContentHash({});
  }
}

/** 配方记录的当前哈希：已存值优先，旧行（空串）按全文即时补算，不回写 */
export function recipeRowHash(row: typeof schema.recipes3d.$inferSelect): string {
  return row.contentHash
    ? row.contentHash
    : hashRecipeJsonString(row.recipeJson);
}

/** 证据导入传入的哈希与当前哈希比对：全等，或传入值为当前哈希的前缀（≥8 位，容短显） */
export function evidenceHashMatches(provided: string, current: string): boolean {
  const p = provided.trim().toLowerCase();
  if (!p) return true;
  if (p === current) return true;
  return p.length >= 8 && current.startsWith(p);
}

// 三表最小变更 diff：按 id 集合比对新旧配方——新增（新有旧无）/ 删除（旧有新无）/
// 修改（同 id 内容不同，内容按规范化序列化比对）。只产计数，配方存储方式不变。
export type RecipeTableDiff = {
  table: "geometries" | "materials" | "nodes";
  added: number;
  removed: number;
  modified: number;
};

export function recipeTableDiff(
  oldRecipe: unknown,
  newRecipe: unknown,
): RecipeTableDiff[] {
  const tables = ["geometries", "materials", "nodes"] as const;
  const byId = (recipe: unknown, table: string): Map<string, string> => {
    const root = asRecord(recipe);
    const arr = root && Array.isArray(root[table]) ? root[table] : [];
    const m = new Map<string, string>();
    for (const item of arr as unknown[]) {
      const o = asRecord(item);
      if (o && typeof o.id === "string" && o.id !== "") {
        m.set(o.id, stableStringify(o));
      }
    }
    return m;
  };
  return tables.map((table) => {
    const oldMap = byId(oldRecipe, table);
    const newMap = byId(newRecipe, table);
    let added = 0;
    let removed = 0;
    let modified = 0;
    for (const [id, s] of newMap) {
      const prev = oldMap.get(id);
      if (prev === undefined) added += 1;
      else if (prev !== s) modified += 1;
    }
    for (const id of oldMap.keys()) {
      if (!newMap.has(id)) removed += 1;
    }
    return { table, added, removed, modified };
  });
}

export function recipeDiffSummary(diffs: RecipeTableDiff[]): string {
  return diffs
    .map((d) => `${d.table} +${d.added} -${d.removed} ~${d.modified}`)
    .join("；");
}

// 比较实际执行计划，排除生成时间、执行收据等运行结果；避免脚本/帧率/画面变更仍显示一致。
export function packFingerprint(pack: unknown, scopedChecks?: string[]): string | null {
  const o = asRecord(pack);
  if (!o || !asRecord(o.project) || !Array.isArray(o.scenes) || typeof o.fps !== "number") return null;
  const index = asRecord(o.index);
  const recipeRefs = Array.isArray(index?.recipes3d) ? index.recipes3d : [];
  const recipes = Array.isArray(o.recipes3d) ? o.recipes3d : [];
  // 老快照没有配方哈希时无法证明配方内容相同，明确未知，不能只比较三表数量。
  if (recipes.length && recipeRefs.length !== recipes.length) return null;
  if (recipeRefs.some(ref => typeof asRecord(ref)?.content_hash !== "string")) return null;
  return sha256Hex(stableStringify({
    format: o.format, title: o.title, project: o.project, fps: o.fps, formats: o.formats,
    design: o.design, designSystem: o.designSystem, scenes: o.scenes,
    recipes: recipeRefs, capabilities: o.capabilities, checks: scopedChecks ?? o.checks,
    lessons: o.lessons, knownFailures: o.knownFailures, designContracts: o.designContracts,
  }));
}
