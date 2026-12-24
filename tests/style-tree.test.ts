import { describe, expect, test } from "bun:test";
import { rankStylesBySemantic, styleFamilyMap, type StyleNode } from "../shared/style-tree";
import { diffusionCell } from "../shared/creative-chain";

const node = (ref: string, name: string, family: StyleNode["semantic"]["family"], triggers: string[], techniques: string[]): StyleNode => ({
  ref, system_id: "core", name, status: "candidate", triggers, tags: ["影片风格"],
  semantic: { family, techniques, grade: "candidate", measure_targets: [], evidence_projects: [] },
});
const nodes = [
  node("styles/pixel-quest", "复古像素", "复古电子", ["像素", "像素风"], ["像素网格", "横版闯关"]),
  node("styles/glass-studio", "玻璃摄影棚", "实拍质感", ["玻璃摄影棚", "玻璃质感"], ["玻璃折射", "高光边缘"]),
  node("styles/ink-wash", "水墨晕染", "国风", ["水墨"], ["墨扩散", "留白"]),
  node("styles/shadow-puppet", "皮影剪影", "剪影", ["皮影"], ["逆光剪影", "关节杆偶"]),
  node("styles/paper-collage", "纸面拼贴", "纸艺", ["纸面拼贴", "撕纸"], ["撕纸边", "硬阴影"]),
  node("styles/paper-layers", "剪纸分层", "纸艺", ["剪纸分层"], ["层叠阴影", "纸层视差"]),
];

describe("语义风格树", () => {
  test("像素/玻璃同中类命中排第一，不被字面误导", () => {
    expect(rankStylesBySemantic("像素", nodes)[0]?.node.ref).toBe("styles/pixel-quest");
    expect(rankStylesBySemantic("玻璃质感的产品片", nodes)[0]?.node.ref).toBe("styles/glass-studio");
  });
  test("上位词东方意境沿大类推到水墨", () => {
    const ranked = rankStylesBySemantic("东方意境", nodes);
    expect(ranked[0]?.node.ref).toBe("styles/ink-wash");
    expect(ranked[0]?.score).toBe(3);
  });
  test("手法标签可跨风格借用命中", () => {
    const ranked = rankStylesBySemantic("想要硬阴影转场", nodes);
    expect(ranked[0]?.node.ref).toBe("styles/paper-collage");
    expect(ranked[0]?.score).toBe(2);
  });
  test("大类地图渐进披露只给大类与中类名", () => {
    const map = styleFamilyMap(nodes);
    expect(map.map((row) => row.family)).toContain("纸艺");
    expect(JSON.stringify(map)).not.toContain("撕纸边");
  });
  test("裸词纸片沿纸艺大类并列给出拼贴与分层消歧", () => {
    const refs = rankStylesBySemantic("纸片", nodes).map((row) => row.node.ref);
    expect(refs).toContain("styles/paper-collage");
    expect(refs).toContain("styles/paper-layers");
  });
  test("空大类留在地图上并标注暂无登记风格", () => {
    const map = styleFamilyMap(nodes);
    expect(map).toHaveLength(8);
    expect(map.find((row) => row.family === "插画图形")?.note).toBe("暂无登记风格");
    expect(map.find((row) => row.family === "纸艺")?.note).toBeUndefined();
  });
  test("扩散 style 格可存 ref", () => {
    const cell = diffusionCell.parse({ status: "filled", value: "纸面拼贴", ref: "styles/paper-collage" });
    expect(cell.ref).toBe("styles/paper-collage");
  });
});
