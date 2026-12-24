// 确定性色值测量：k-means 量精确色值+覆盖率+角色，ΔE 打分 PASS/FAIL。
// 机制借鉴 zanwei/design-dna（MIT，Copyright (c) 2026 the design-dna authors），
// 色彩数学与聚类/合并/角色规则按其 scripts/color-math.mjs、measure-colors.mjs、verify.mjs 改写为 TS，
// 输入改为台内 ffmpeg rgb24 采样像素，不引入 sharp 依赖。
export type Rgb = [number, number, number];
export type PaletteEntry = { hex: string; coverage: number; role: "background" | "text" | "accent" | "unassigned" };

export function srgbToLab([r, g, b]: Rgb): Rgb {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [f(r), f(g), f(b)];
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  [x, y, z] = [t(x), t(y), t(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function deltaE(a: Rgb, b: Rgb): number {
  const [l1, a1, b1] = srgbToLab(a); const [l2, a2, b2] = srgbToLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}
export const rgbHex = ([r, g, b]: Rgb) => "#" + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
export const parseHex = (s: string): Rgb => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)) as Rgb;
function hsv([r, g, b]: Rgb): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const s = max === 0 ? 0 : d / max, l = (max + min) / 2;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return [(h + 360) % 360, s, l];
}

type Cluster = { center: Rgb; share: number };
function kmeans(pixels: Rgb[], k: number, iters = 24): Cluster[] {
  if (!pixels.length) return [];
  const sorted = [...pixels].sort((a, b) => a[0] * 3 + a[1] * 6 + a[2] - (b[0] * 3 + b[1] * 6 + b[2]));
  const centers: Rgb[] = [[...sorted[0]!] as Rgb];
  const nearest = new Array(pixels.length).fill(Infinity);
  while (centers.length < k) {
    const last = centers[centers.length - 1]!;
    let far = 0, fd = -1;
    for (let p = 0; p < pixels.length; p++) {
      const px = pixels[p]!;
      const d = (px[0] - last[0]) ** 2 + (px[1] - last[1]) ** 2 + (px[2] - last[2]) ** 2;
      if (d < nearest[p]) nearest[p] = d;
      if (nearest[p] > fd) { fd = nearest[p]; far = p; }
    }
    if (fd <= 0) break;
    centers.push([...pixels[far]!] as Rgb);
  }
  const kk = centers.length;
  const assign = new Array(pixels.length).fill(0);
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let p = 0; p < pixels.length; p++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < kk; c++) {
        const px = pixels[p]!, ct = centers[c]!;
        const d = (px[0] - ct[0]) ** 2 + (px[1] - ct[1]) ** 2 + (px[2] - ct[2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      if (assign[p] !== best) { assign[p] = best; moved = true; }
    }
    const sums: [number,number,number,number][] = Array.from({ length: kk }, () => [0, 0, 0, 0]);
    for (let p = 0; p < pixels.length; p++) {
      const s = sums[assign[p]]!, px = pixels[p]!;
      s[0] += px[0]; s[1] += px[1]; s[2] += px[2]; s[3]++;
    }
    for (let c = 0; c < kk; c++) if (sums[c]![3] > 0)
      centers[c] = [sums[c]![0] / sums[c]![3], sums[c]![1] / sums[c]![3], sums[c]![2] / sums[c]![3]] as Rgb;
    if (!moved) break;
  }
  const counts = new Array(kk).fill(0);
  for (const a of assign) counts[a]++;
  return centers.map((center, i) => ({ center, share: counts[i] / pixels.length }))
    .filter(c => c.share > 0).sort((a, b) => b.share - a.share);
}
function mergeSimilar(clusters: Cluster[], maxDE = 2.5): Cluster[] {
  const merged: Cluster[] = [];
  for (const c of clusters) {
    const near = merged.find(m => deltaE(m.center, c.center) <= maxDE);
    if (near) {
      const total = near.share + c.share;
      near.center = near.center.map((v, i) => (v * near.share + c.center[i]! * c.share) / total) as Rgb;
      near.share = total;
    } else merged.push({ center: [...c.center] as Rgb, share: c.share });
  }
  return merged.sort((a, b) => b.share - a.share);
}
// 角色：最大覆盖=background；与背景明度差最大且覆盖>=0.5%=text；饱和度最高且覆盖>=0.5%=accent。
function assignRoles(clusters: Cluster[]): PaletteEntry[] {
  const entries: PaletteEntry[] = clusters.map(c => ({ hex: rgbHex(c.center), coverage: c.share, role: "unassigned" as const }));
  if (!entries.length) return entries;
  entries[0]!.role = "background";
  const bg = clusters[0]!.center;
  let textIdx = -1, textScore = -1, accentIdx = -1, accentScore = -1;
  clusters.forEach((c, i) => {
    if (i === 0 || c.share < 0.005) return;
    const lumDiff = Math.abs(srgbToLab(c.center)[0] - srgbToLab(bg)[0]);
    if (lumDiff > textScore) { textScore = lumDiff; textIdx = i; }
    const sat = hsv(c.center)[1];
    if (sat > accentScore) { accentScore = sat; accentIdx = i; }
  });
  if (textIdx > 0) entries[textIdx]!.role = "text";
  if (accentIdx > 0 && accentIdx !== textIdx) entries[accentIdx]!.role = "accent";
  return entries;
}
export function measurePalette(pixels: Rgb[], k = 8): PaletteEntry[] {
  const kk = Math.max(2, Math.min(16, Math.trunc(k) || 8));
  return assignRoles(mergeSimilar(kmeans(pixels, kk)));
}
export const COLOR_THRESHOLDS = { mean_delta_e: 5, max_delta_e: 20, coverage_drift: 0.35, significant_coverage: 0.005 } as const;
export function verifyPalette(spec: PaletteEntry[], actual: PaletteEntry[], thresholds: Record<keyof typeof COLOR_THRESHOLDS,number> = COLOR_THRESHOLDS) {
  const entries = spec.map(s => {
    let nearest: PaletteEntry | null = null, best = Infinity;
    for (const a of actual) { const d = deltaE(parseHex(s.hex), parseHex(a.hex)); if (d < best) { best = d; nearest = a; } }
    return { spec_hex: s.hex, role: s.role, nearest_hex: nearest?.hex ?? null,
      delta_e: nearest ? best : null, spec_coverage: s.coverage, actual_coverage: nearest?.coverage ?? 0 };
  });
  const significant = entries.filter(e => e.spec_coverage >= thresholds.significant_coverage);
  const mean = significant.length ? significant.reduce((sum, e) => sum + (e.delta_e ?? 100), 0) / significant.length : 0;
  const max = significant.length ? Math.max(...significant.map(e => e.delta_e ?? 100)) : 0;
  const drift = entries.reduce((sum, e) => sum + Math.abs(e.spec_coverage - e.actual_coverage), 0) / 2;
  return { entries, mean_delta_e: mean, max_delta_e: max, coverage_drift: drift, thresholds,
    pass: mean <= thresholds.mean_delta_e && max <= thresholds.max_delta_e && drift <= thresholds.coverage_drift };
}
