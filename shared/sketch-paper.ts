import { sketchDocumentSchema, type SketchDocument, type SketchKeyframe } from "./design-sketch";

export const sketchPaperFormat = "forma-sketch-paper/v1";
export const maxSketchPaperBytes = 4 * 1024 * 1024;

// Keep standalone visual layers and timing without bindings to the original project.
function portableSketch(source:SketchDocument):SketchDocument {
  return {...source,...(source.workspace?{workspace:{...source.workspace,others:source.workspace.others.map(b=>({...b,paper:portableSketch(b.paper)}))}}:{}),anchor:null,keyframes:source.keyframes.map(frame=>({
    ...frame,
    ...(frame.layer_relations ? {layer_relations:frame.layer_relations.map(({source: _source,...relation})=>relation)} : {}),
  }))};
}
export function serializeSketchPaper(document: SketchDocument) {
  const portable=portableSketch(sketchDocumentSchema.parse(document));
  const content=JSON.stringify({format:sketchPaperFormat, sketch:portable});
  if(new TextEncoder().encode(content).byteLength>maxSketchPaperBytes) throw new Error("设计数据不能超过 4 MB。");
  return content;
}

export function parseSketchPaper(text: string): SketchDocument {
  if (new TextEncoder().encode(text).byteLength > maxSketchPaperBytes) throw new Error("设计数据不能超过 4 MB。");
  let payload: unknown;
  try { payload=JSON.parse(text); } catch { throw new Error("无法读取 JSON 设计数据。"); }
  if (!payload || typeof payload !== "object" || !("format" in payload) || payload.format!==sketchPaperFormat || !("sketch" in payload)) {
    throw new Error("请选择从 Forma 导出的稿纸设计数据。");
  }
  const decoded=sketchDocumentSchema.safeParse(payload.sketch);
  if (!decoded.success) throw new Error("设计数据包含无效的图层、关键帧或片段。");
  return portableSketch(decoded.data);
}

export function copySketchKeyframe(doc: SketchDocument, source: SketchKeyframe, target: number, id:string): SketchDocument {
  if (!Number.isInteger(target) || target<=source.frame || target>=doc.frames) throw new Error("目标必须在当前帧之后、编辑范围之内。");
  if (doc.keyframes.some(frame=>frame.frame===target)) throw new Error("目标已有关键帧，不会覆盖。请换一个时间。");
  if (doc.keyframes.length>=24) throw new Error("每张稿纸最多 24 个关键帧。");
  const section = doc.sections?.find(item=>item.id===source.section_id);
  const next = doc.sections?.find(item=>item.start>source.frame);
  if (doc.sections && (!section || (next && target>=next.start))) throw new Error("不能跨进下一个片段。");
  const sections = doc.sections?.map(item=>item.id===section?.id ? {...item,end:Math.max(item.end,target)} : item);
  // Element identity is needed for interpolation. Incoming motion belongs to the old interval.
  const copy = {...source,id,frame:target,shapes:source.shapes.map(({motion: _motion, ...shape})=>shape)};
  return sketchDocumentSchema.parse({...doc,...(sections?{sections}:{}),
    keyframes:[...doc.keyframes,copy].sort((a,b)=>a.frame-b.frame)});
}
