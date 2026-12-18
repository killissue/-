import { z } from "zod";

// These inputs describe observable requirements, not stylistic keywords.
export const renderIntentSchema=z.strictObject({
  solid_subject:z.boolean().default(false),
  viewpoint_change:z.boolean().default(false),
  depth_relationships:z.boolean().default(false),
  spatial_lighting:z.boolean().default(false),
  raster_content:z.boolean().default(false),
});
export const renderEngineSchema=z.enum(["svg","three","blender","mesh","raster"]);
export const renderingDeclarationSchema=z.strictObject({
  intent:renderIntentSchema,engine:renderEngineSchema,
});
const spatial=[
  ["solid_subject","主体有可见的厚度、侧面或倒角"],
  ["viewpoint_change","换视角会露出新的面或产生视差"],
  ["depth_relationships","依赖真实遮挡、空间接触或前后距离"],
  ["spatial_lighting","光照或投影需随三维几何变化"],
];

/** @param {unknown} input */
export function chooseProductionRenderer(input){
  const needs=renderIntentSchema.parse(input);
  const reasons=spatial.filter(([key])=>needs[key]).map(([,label])=>label);
  if(reasons.length) return {mode:"model3d",primary:"three",allowed:["three","blender","mesh"],overlay:"svg",
    model_required:true,reasons,
    acceptance:"主体必须来自同一三维模型；用至少两个有代表性的机位检查轮廓、倒角及接触，再导出。"};
  if(needs.raster_content) return {mode:"composite",primary:"raster",allowed:["raster"],overlay:"svg",
    model_required:false,reasons:["原始照片、实拍、纹理或粒子需要独立位图层"]};
  return {mode:"vector2d",primary:"svg",allowed:["svg"],overlay:null,model_required:false,
    reasons:["需要的是平面图形或版式，无真实三维要求"]};
}

/** @param {unknown} declaration */
export function validateProductionRenderer(declaration){
  const {intent,engine}=renderingDeclarationSchema.parse(declaration);
  const plan=chooseProductionRenderer(intent);
  if(!plan.allowed.includes(engine))throw Error(
    plan.model_required?`该镜头必须以三维模型制作（${plan.reasons.join("、")}），不能只用 ${engine} 拼画面。`:
    `当前渲染声明与镜头要求不一致：默认 ${plan.primary}，收到 ${engine}。`);
  return {engine,...plan};
}
