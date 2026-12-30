// Facial performance is independent of the body and uses the same absolute time.
// Values are semantic normalized controls, never renderer-specific morph names.
import {z} from "zod";
import {
 STANDARD_EXPRESSION_BRANCH,TOON_EXPRESSION_BRANCH,expressionBranches,
 resolveExpressionBranch,clampToonExpression,mapToonToFace,toonPreset,
 toonChannels,toonChannelBounds,toonPresetLabels,
 type ToonChannel,type ToonExpressionValues,type ToonPreset,
} from "./toon-exaggerated.ts";
export const faceChannels=["blinkLeft","blinkRight","eyeWide","browRaise","browFurrow","browSad","smile","frown","jawOpen","mouthPucker","cheekRaise","lookLeft","lookRight","lookUp","lookDown"] as const;
export type FaceChannel=typeof faceChannels[number];
const weight=z.number().min(0).max(1);
export const faceValuesSchema=z.strictObject(Object.fromEntries(faceChannels.map(k=>[k,weight.default(0)])) as Record<FaceChannel,ReturnType<typeof weight.default>>);
export type FaceValues=z.output<typeof faceValuesSchema>;
export const neutralFace=():FaceValues=>faceValuesSchema.parse({});
const toonPresetIds=Object.keys(toonPresetLabels) as [ToonPreset,...ToonPreset[]];
export const toonPartialSchema=z.strictObject(Object.fromEntries(toonChannels.map(channel=>{
 const [min,max]=toonChannelBounds[channel];
 return [channel,z.number().finite().min(min).max(max).optional()];
})) as Record<ToonChannel,z.ZodOptional<z.ZodNumber>>);
const faceKeyFields={
 time:z.number().min(0).max(120),
 ease:z.enum(["linear","smooth","hold"]).default("smooth"),
 branch:z.enum(expressionBranches).optional(),
 toon_preset:z.enum(toonPresetIds).optional(),
 toon_strength:z.number().finite().min(0).max(1).optional(),
 toon:toonPartialSchema.optional(),
};
export const faceKeySchema=z.strictObject({...faceKeyFields,values:faceValuesSchema});
export type FaceKey=z.output<typeof faceKeySchema>;
export const faceKeyWriteSchema=z.strictObject({...faceKeyFields,values:faceValuesSchema.optional()}).superRefine((key,ctx)=>{
 const branch=resolveExpressionBranch(key.branch);
 if(branch!==TOON_EXPRESSION_BRANCH&&key.values===undefined){
  ctx.addIssue({code:"custom",message:"标准表情需要 values",path:["values"]});
 }
 if(branch===STANDARD_EXPRESSION_BRANCH&&(key.toon_preset!==undefined||key.toon_strength!==undefined||key.toon!==undefined)){
  ctx.addIssue({code:"custom",message:"标准表情分支不接受 toon 参数",path:["branch"]});
 }
});
export type FaceKeyWrite=z.input<typeof faceKeyWriteSchema>;
const target=z.string().trim().min(1).max(120);
const morphMap=z.partialRecord(z.enum(faceChannels),target).refine(m=>Object.keys(m).length>0&&new Set(Object.values(m)).size===Object.keys(m).length,"至少绑定一个不重复的实际 morph target");
export const faceTrackSchema=z.strictObject({
 base:faceValuesSchema,keys:z.array(faceKeySchema).max(96),
 binding:z.strictObject({model_sha256:z.string().regex(/^[a-f0-9]{64}$/),targets:morphMap}).optional(),
}).refine(t=>t.keys.every((k,i)=>i===0||k.time>t.keys[i-1]!.time),"表情关键帧时间必须严格递增");
export type FaceTrack=z.output<typeof faceTrackSchema>;
export const faceChannelLabels:Record<FaceChannel,string>={
 blinkLeft:"左眼闭合",blinkRight:"右眼闭合",eyeWide:"睁大眼睛",browRaise:"抬眉",browFurrow:"皱眉",browSad:"内眉上扬",
 smile:"微笑",frown:"嘴角下垂",jawOpen:"张嘴",mouthPucker:"嘟嘴",cheekRaise:"提颊",
 lookLeft:"看左",lookRight:"看右",lookUp:"看上",lookDown:"看下"
};
export const facePresetLabels={neutral:"中性",happy:"开心",sad:"悲伤",angry:"生气",surprised:"惊讶",fear:"害怕",focused:"专注",relaxed:"放松",disgust:"嫌弃"} as const;
export type FacePreset=keyof typeof facePresetLabels;
const presets:Record<FacePreset,Partial<FaceValues>>={
 neutral:{},happy:{smile:.94,cheekRaise:.62,browRaise:.24},sad:{browSad:.87,frown:.8,blinkLeft:.22,blinkRight:.22,lookDown:.24},
 angry:{browFurrow:1,frown:.55,eyeWide:.17},surprised:{browRaise:.95,eyeWide:1,jawOpen:.9,mouthPucker:.32},
 fear:{eyeWide:.78,browSad:.84,browRaise:.55,jawOpen:.49,frown:.54},focused:{browFurrow:.58,blinkLeft:.18,blinkRight:.18,mouthPucker:.2},
 relaxed:{smile:.28,blinkLeft:.3,blinkRight:.3},disgust:{browFurrow:.47,cheekRaise:.68,frown:.58,mouthPucker:.5},
};
export function facePreset(id:FacePreset,strength=1):FaceValues{
 if(!Object.hasOwn(presets,id)||!Number.isFinite(strength)||strength<0||strength>1)throw Error("无效表情或强度");
 return Object.fromEntries(faceChannels.map(k=>[k,(presets[id][k]??0)*strength])) as FaceValues;
}
export function blendFace(a:FaceValues,b:FaceValues,t:number):FaceValues{
 const u=Math.max(0,Math.min(1,t));
 return Object.fromEntries(faceChannels.map(k=>[k,a[k]+(b[k]-a[k])*u])) as FaceValues;
}
/** Keys are complete facial snapshots, separate from body keyframes. The right
 key sets the incoming interpolation. An exact time resolves the authored key. */
export function sampleFace(track:FaceTrack,time:number):FaceValues{
 const at=Number.isFinite(time)?Math.max(0,time):0;
 let left={time:0,values:track.base};
 for(const right of track.keys){
  if(at<right.time){
   let u=right.time===left.time?1:(at-left.time)/(right.time-left.time);
   if(right.ease==="hold")u=0;else if(right.ease==="smooth")u=u*u*(3-2*u);
   return blendFace(left.values,right.values,u);
  }
  left=right;
 }
 return {...left.values};
}
function resolveToonChannels(key:z.output<typeof faceKeyWriteSchema>):ToonExpressionValues{
 const strength=key.toon_strength??1;
 const base=key.toon_preset?toonPreset(key.toon_preset,strength):clampToonExpression({});
 return key.toon?clampToonExpression({...base,...key.toon}):base;
}
export function resolveFaceKeyWrite(key:FaceKeyWrite):FaceKey{
 const parsed=faceKeyWriteSchema.parse(key);
 const branch=resolveExpressionBranch(parsed.branch);
 if(branch===TOON_EXPRESSION_BRANCH){
  const toon=resolveToonChannels(parsed);
  return faceKeySchema.parse({
   time:parsed.time,ease:parsed.ease,values:faceValuesSchema.parse(mapToonToFace(toon)),
   branch:TOON_EXPRESSION_BRANCH,
   ...(parsed.toon_preset!==undefined?{toon_preset:parsed.toon_preset}:{}),
   ...(parsed.toon_strength!==undefined?{toon_strength:parsed.toon_strength}:{}),
   toon,
  });
 }
 return faceKeySchema.parse({time:parsed.time,ease:parsed.ease,values:parsed.values});
}
export function setFaceKey(track:FaceTrack,key:FaceKeyWrite):FaceTrack{
 const resolved=resolveFaceKeyWrite(key);
 return faceTrackSchema.parse({...track,keys:[...track.keys.filter(k=>k.time!==resolved.time),resolved].sort((a,b)=>a.time-b.time)});
}
/** Shared direction and antagonism rules, no generated blink or stateful smoothing.
 The authored sliders are retained; adapters use these resolved geometry values. */
export function resolveFace(v:FaceValues){
 return {leftOpen:(1-v.blinkLeft)*(1+.5*v.eyeWide)*(1-.22*v.cheekRaise),
  rightOpen:(1-v.blinkRight)*(1+.5*v.eyeWide)*(1-.22*v.cheekRaise),
  browHeight:v.browRaise-.33*v.browFurrow,innerBrow:v.browSad-v.browFurrow,
  smile:v.smile-v.frown,jaw:v.jawOpen,pucker:v.mouthPucker,
  gazeX:v.lookRight-v.lookLeft,gazeY:v.lookUp-v.lookDown};
}
export {
 STANDARD_EXPRESSION_BRANCH,TOON_EXPRESSION_BRANCH,DEFAULT_EXPRESSION_BRANCH,expressionBranches,expressionBranchLabels,
 toonChannels,toonChannelLabels,toonChannelBounds,toonPresetLabels,TALK_OPEN_JAW_MAX,TOON_REACTION_CHANNELS,
 resolveExpressionBranch,neutralToonExpression,clampToonExpression,toonPreset,blendToonExpression,gateToonReaction,
 evaluateSyllableLipSync,applySyllableLipSync,mapToonToFace,resolveToonExpression,resolveBranchedFace,
} from "./toon-exaggerated.ts";
export type {ExpressionBranch,ToonChannel,ToonExpressionValues,ToonPreset,SyllableLipSyncOptions} from "./toon-exaggerated.ts";
