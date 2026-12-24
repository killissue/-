// A reusable candidate is a local snapshot and a short style description, not
// a verified lesson, automatic project choice, or permission to reuse third-party media.
import { createHash } from "node:crypto";
import { z } from "../../../../runtime/actions";
import type { SketchDocument } from "../../../../shared/design-sketch";
import { STYLE_FAMILIES, type StyleFamily } from "../../../../shared/style-tree";
import { inspectSketchFrame } from "../../../../shared/sketch-inspection";
import { sketchRenderFrames } from "../../../../shared/sketch-playback";

const short = (max:number) => z.string().trim().min(1).max(max);
export const saveSketchStyleRequest = z.strictObject({
  project_id:z.number().int().positive(),
  sketch_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i),
  design_revision:z.number().int().positive().describe("listSketches 返回的 design_revision；读取这个已保存版本，不取最新版本"),
  system_id:z.string().max(80).regex(/^[a-z0-9][a-z0-9._-]*$/).default("core"),
  name:short(120).describe("可跨项目使用的风格名称，勿用具体文案标题"),
  essence:short(300).describe("AI 或用户填写一句风格本质，只定义画面与运动方法，不复制原稿内容"),
  family:z.enum(STYLE_FAMILIES).optional().describe("语义树大类，可明确指定；不填按可见画布原语/材质提供候选分类"),
  techniques:z.array(short(40)).max(12).default([]).describe("可复用手法标签；不填从稿纸的材质、形态、动作脚本提取候选"),
});
type SaveRequest=z.output<typeof saveSketchStyleRequest>;
const unique=<T,>(list:T[])=>[...new Set(list)];
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const effectNames:Record<string,string>={blind:"百叶开合",lamp:"灯柱生长",fade:"渐现",wind:"风吹",};
const kindNames:Record<string,string>={rect:"矩形构图",ellipse:"椭圆形态",line:"线条构图",arrow:"指向引导",text:"文字排版",figure:"小人构图",primitive3d:"三维几何"};
const dims={wide:[1920,1080],portrait:[1080,1920],square:[1080,1080]} as const;
const familyFor=(doc:SketchDocument):StyleFamily=>{
  const shapes=doc.keyframes.flatMap(frame=>frame.shapes);
  if(shapes.some(s=>s.kind==="primitive3d"))return "三维场景";
  if(shapes.some(s=>s.surface?.texture==="paper"))return "纸艺";
  return "插画图形";
};

function measureSource(doc:SketchDocument){
  // Two actual sampled frames are sufficient as a candidate's evidence;
  // do not put an entire per-element/overlap table into every recommendation.
  const start=doc.keyframes.find(frame=>frame.shapes.length)?.frame??0;
  const end=sketchRenderFrames(doc)-1;
  const frames=unique([start,end]);
  try {
    return {status:"sampled",samples:frames.map(frame=>{
      const r=inspectSketchFrame(doc,{frame,limit:1}),m=r.measure;
      return {frame:r.frame,basis:m.basis,shape_count:m.shape_count,visible_count:m.visible_count,
        overlap_count:m.overlap_count,overflow_count:m.overflow_count};
    }),note:"只记录抽样帧的盒体与名义色值代理；非真实像素、非完整成片验收。"};
  } catch {
    return {status:"unavailable",samples:[],note:"抽样量尺暂不可读；需另行预览检查，不标记通过。"};
  }
}

export function canvasStyleDraft(doc:SketchDocument,args:SaveRequest){
  const observed=measureSource(doc);
  const snapshot=JSON.stringify({schema:"forma-canvas-style/v1",source:{project_id:args.project_id,sketch_id:args.sketch_id,design_revision:args.design_revision},sketch:doc},null,2)+"\n";
  const source_hash=digest(snapshot),id="styles/canvas-"+source_hash.slice(0,24);
  const shapes=doc.keyframes.flatMap(f=>f.shapes);
  const scriptEffects=unique((doc.motion_scripts??[]).map(s=>s.effect));
  const shapeKinds=unique(shapes.map(s=>s.kind));
  const materialTextures=unique(shapes.flatMap(s=>s.surface?[s.surface.material,s.surface.texture].filter(v=>v!=="none"):[]));
  const observedTechniques=unique([...scriptEffects.map(effect=>effectNames[effect]??effect),...shapeKinds.map(kind=>kindNames[kind]??kind),
    ...(shapes.some(s=>s.surface?.texture==="paper")?["纸张纹理"]:[]),
    ...(shapes.some(s=>s.shadow)?["投影层次"]:[])]);
  const techniques=unique([...args.techniques,...observedTechniques]).slice(0,16);
  const family=args.family??familyFor(doc);
  const palettes=unique([...doc.keyframes.map(f=>f.background),...shapes.flatMap(s=>[s.fill,s.stroke])]).slice(0,20);
  const [width,height]=dims[doc.aspect];
  const source={project_id:args.project_id,sketch_id:args.sketch_id,design_revision:args.design_revision,
    sha256:source_hash,file:"canvas.json",fps:doc.fps,frames:doc.frames,keyframe_count:doc.keyframes.length};
  // Measure targets are advisory checks, not invented thresholds or scene acceptance.
  // Actual geometry observations are separate, with their sampling basis.
  const measureTargets=[
    "按风格意图复核元素与背景的明度差，不把对比量尺当作审美评分",
    "核对主体越界与遮挡，区别有意叠放和无意遮挡",
    ...(shapeKinds.includes("text")?["复核文字可读性与留白；按实际字体测字宽"]:[]),
    ...(scriptEffects.length?["检查脚本中间姿态和关键时刻，不把参数记录等同成片"]:[]),
  ];
  const effects=scriptEffects.map(effect=>effectNames[effect]??effect);
  const body={
    category:family,
    look:{
      palette:palettes.join("、"),
      typography:shapeKinds.includes("text")?"观察并复用文字层级、留白和对齐；文案替换为新项目内容":"样稿未使用文字原语",
      materials:materialTextures.join("、")||"沿稿纸现有形状、填色和纹理设置",
      rendering:"以 Forma 设计画布保存的关键帧、材质与脚本为参数参考；使用既有渲染器验证，不宣称已通过成片验收",
    },
    sound:"仅来自画布草图，未验证音频；不附带配乐",
    signature_moves:effects.length?effects:["静态构图（本稿未登记脚本动作）"],
    suits:[family+"候选构图","同类动效局部试演"],
    avoid_for:[],
    essence:[args.essence],
    adjustable:[
      {key:"palette",label:"调色",description:"可换新项目配色，按风格本质和可读性复核"},
      {key:"layout",label:"构图",description:"复用层级方法，不复制原稿文字与内容"},
      ...(effects.length?[{key:"timing",label:"动作节奏",description:"根据新项目 fps 调整脚本的帧参数，实际预览"}]:[]),
    ],
    semantic:{family,techniques,grade:"candidate",measure_targets:measureTargets,evidence_projects:[args.project_id]},
    frame:{width,height,fps:doc.fps},
    canvas_source:source,
    canvas_measure:observed,
    // Small editable values stay discoverable; the immutable complete document is attached separately.
    canvas_parameters:{aspect:doc.aspect,fps:doc.fps,frames:doc.frames,
      shape_kinds:shapeKinds,script_effects:scriptEffects,script_count:doc.motion_scripts?.length??0,
      script_parameters:(doc.motion_scripts??[]).map(s=>({id:s.id,anchor_id:s.anchor_id,targets:s.targets.length,effect:s.effect,params:s.params}))},
  };
  return {
    id,snapshot,source,body,
    family,classification_source:args.family?"explicit" as const:"observed" as const,
    unit:{
      id,kind:"style" as const,name:args.name,version:"1.0.0",
      description:args.essence+"。本地稿纸参数风格候选（未验证）；只复用手法，不自动套用原稿内容。",
      source:{origin:"Forma 本地画布",license:"本地自制画布结构与参数；引用资料许可另核对，不复制引用媒体",attribution:"本地项目稿纸"},
      tags:unique(["影片风格","画布候选",family,...techniques]).slice(0,40),
      triggers:unique([args.name.slice(0,40),...techniques]).slice(0,40),
      io:{input:"canvas.json"},runtime:{type:"none" as const},
      checks:measureTargets,body,
      evidence:[{kind:"file" as const,role:"implementation" as const,ref:"canvas.json",locator:"已保存的画布原件与动作参数（不是验收成片）"}],
      constraint:"exploratory" as const,
      film_types:[],
    },
  };
}
