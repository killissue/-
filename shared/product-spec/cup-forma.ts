import { resolveTokens } from "../vector-design-unit/index.ts";
import type { CupMaterial, ProductSpec } from "./contract.ts";
import { formatMl, formatMm, type VerifyResult, assertVerified } from "./verify.ts";

function n(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/** Keep user text inside a single `#` comment line even if the contract is bypassed. */
export function sanitizeFormaComment(text: string): string {
  return text.replace(/[\r\n\u0000-\u001f]+/g, " ").trim();
}

function hexToRgb01(hex: string): [number, number, number] {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  return [Math.round(r * 1000) / 1000, Math.round(g * 1000) / 1000, Math.round(b * 1000) / 1000];
}

function materialFinish(material: CupMaterial): { metallic: number; roughness: number } {
  if (material === "stainless-steel") return { metallic: 0.86, roughness: 0.28 };
  if (material === "glass") return { metallic: 0.04, roughness: 0.12 };
  if (material === "porcelain") return { metallic: 0.02, roughness: 0.38 };
  return { metallic: 0.0, roughness: 0.62 };
}

function matCall(name: string, hex: string, material: CupMaterial): string {
  const [r, g, b] = hexToRgb01(hex);
  const finish = materialFinish(material);
  const extra = material === "glass" ? ", transmission=0.55, ior=1.5, alpha=0.72" : "";
  return `mat("${name}", color=(${n(r)}, ${n(g)}, ${n(b)}), metallic=${n(finish.metallic)}, roughness=${n(finish.roughness)}${extra})`;
}

export function generateCupForma(spec: ProductSpec, verification: VerifyResult): string {
  assertVerified(verification);
  const tokens = resolveTokens(spec.appearance.token_preset);
  const geo = verification.annotations.geometric;
  const topR = spec.top_diameter_mm / 2;
  const botR = spec.bottom_diameter_mm / 2;
  const innerTopR = topR - spec.wall_thickness_mm;
  const innerBotR = botR - spec.wall_thickness_mm;
  const lines: string[] = [
    `units("mm")`,
    `# product-spec@1 ${sanitizeFormaComment(spec.name)}`,
    `# 几何实算容积 computed_volume_ml=${formatMl(geo.computed_volume_ml)} ml`,
    `# 标称容积 target_volume_ml=${formatMl(geo.target_volume_ml)} ml`,
    `# 总高 height_mm=${formatMm(geo.height_mm)} mm`,
    `# 口径 top_diameter_mm=${formatMm(geo.top_diameter_mm)} mm`,
    `# 底径 bottom_diameter_mm=${formatMm(geo.bottom_diameter_mm)} mm`,
    `# 壁厚 wall_thickness_mm=${formatMm(geo.wall_thickness_mm)} mm`,
    `# 底厚 bottom_thickness_mm=${formatMm(geo.bottom_thickness_mm)} mm`,
    `# 液面安全余量 fill_headspace_mm=${formatMm(geo.fill_headspace_mm)} mm`,
    `# ${sanitizeFormaComment(verification.annotations.render_preview.note)}`,
    ``,
    `# 杯身：回转截面同时给出外壁、内壁与加厚杯底，单位 mm`,
    `cup_body = revolve([`,
    `  (0, 0),`,
    `  (${n(botR)}, 0),`,
    `  (${n(topR)}, ${n(spec.height_mm)}),`,
    `  (${n(innerTopR)}, ${n(spec.height_mm)}),`,
    `  (${n(innerBotR)}, ${n(spec.bottom_thickness_mm)}),`,
    `  (0, ${n(spec.bottom_thickness_mm)})`,
    `], segs=48)`,
    `  | ${matCall(spec.material.body, tokens.colors[spec.appearance.body_role], spec.material.body)}`,
  ];

  if (spec.handle) {
    const midR = (topR + botR) / 2;
    const tubeR = spec.handle.thickness_mm / 2;
    const rx = spec.handle.clearance_width_mm / 2 + tubeR;
    const rz = spec.handle.clearance_height_mm / 2 + tubeR;
    // arc_tube 在 ±90° 落到椭圆左右端；把左端埋进杯壁，避免把手悬空。
    const centerX = midR - 1.6;
    const centerZ = spec.height_mm * 0.5;
    const handleMaterial = spec.material.handle ?? spec.material.body;
    lines.push(
      ``,
      `# 把手净空高 ${formatMm(spec.handle.clearance_height_mm)} mm，净空宽 ${formatMm(spec.handle.clearance_width_mm)} mm，截面 ${formatMm(spec.handle.thickness_mm)} mm`,
      `cup_handle = arc_tube(center=(${n(centerX)}, 0, ${n(centerZ)}), rx=${n(rx)}, rz=${n(rz)}, start=-90, end=90, r=${n(tubeR)})`,
      `  | ${matCall(handleMaterial, tokens.colors[spec.appearance.handle_role], handleMaterial)}`,
    );
  }

  if (spec.lid) {
    const lidR = topR + spec.lid.fit_clearance_mm;
    const lidMaterial = spec.material.lid ?? spec.material.body;
    lines.push(
      ``,
      `# 杯盖高 ${formatMm(spec.lid.height_mm)} mm，配合间隙 ${formatMm(spec.lid.fit_clearance_mm)} mm`,
      `cup_lid = cyl(${n(lidR)}, ${n(spec.lid.height_mm)}, segs=48, z0=${n(spec.height_mm + 0.4)})`,
      `  | ${matCall(lidMaterial, tokens.colors[spec.appearance.lid_role], lidMaterial)}`,
    );
  }

  lines.push("");
  return lines.join("\n");
}
