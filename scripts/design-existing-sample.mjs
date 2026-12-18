import assert from "node:assert/strict";
import { directorCall } from "./lib/director-api.mjs";

const endpoint = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
const call = (action, args) => directorCall(action, args, endpoint);
const project_id = 8;
let design = await call("getDesignSpace", { project_id });
async function apply(operation, actor = "user") {
  design = await call("applyDesignSpace", { project_id, expected_revision: design.revision, actor, operation });
}
if (!design.revision) await apply({ kind: "initialize", from: "scenes" });

const [base, variants] = await Promise.all([
  call("listDesignSources", { project_id, run_id: 10 }),
  call("listDesignSources", { project_id, run_id: 12 }),
]);
const baseAsset = base.assets.find(item => item.ref.endsWith("/flexible-motion.mp4"));
const a = variants.assets.find(item => item.label.startsWith("A ·") && item.ref.endsWith(".mp4"));
const b = variants.assets.find(item => item.label.startsWith("B ·") && item.ref.endsWith(".mp4"));
assert.ok(baseAsset && a && b, "已有样片来源不完整");
const defined = [
  { scene:"果冻", title:"果冻落地 · 原样片", description:"固定机位突出压扁与回弹，橙色暖光和地面阴影帮助观察触地。", tone:"#4a2915", material:"亮面凝胶", motion:"压扁、回弹", asset:baseAsset, range:[0,3] },
  { scene:"触手", title:"触手弯曲 · 原样片", description:"保持根部固定，由轮廓和吸盘的变化表现弯曲向末梢传播。", tone:"#154240", material:"柔软曲面", motion:"逐段弯曲", asset:baseAsset, range:[3,6] },
  { scene:"丝带", title:a.label, description:"深色画面配时间读数和两条动作说明，用于讲解波峰传播与带面翻转。", tone:"#181724", material:"缎面", motion:"波形传播、带面翻转", asset:a },
  { scene:"丝带", title:b.label, description:"以暖纸色、宋体和非对称画框突显轮廓和材质，用于品牌片头。", tone:"#efe7d2", material:"缎面", motion:"波形传播、带面翻转", asset:b },
];
for (const item of defined) {
  const segment = design.state.segments.find(part => part.source.kind === "scene" && part.title.includes(item.scene));
  assert.ok(segment, `找不到场景 ${item.scene}`);
  if (segment.candidates.some(option => option.preview?.ref === item.asset.ref)) continue;
  const { run_id, batch_id, ref } = item.asset;
  await apply({ kind:"candidate",segment_id:segment.id,candidate:{ title:item.title,description:item.description,
    features:{tone:item.tone,material:item.material,motion:item.motion,duration:"3"},keys:["tone","material","motion","duration"],
    neighbors:true,preview:{run_id,batch_id,ref,...(item.range ? { range:item.range } : {})} } }, "ai");
}
console.log(JSON.stringify({ project_id, revision:design.revision, segments:design.state.segments.map(part=>({id:part.id,title:part.title,candidates:part.candidates.length})), approvals:design.statuses.filter(status=>status.contract_active).length }));
