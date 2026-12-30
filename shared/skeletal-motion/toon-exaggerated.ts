// Optional exaggerated cartoon acting branch. Default expression evaluation
// stays on the 15-channel facial-expression path unless this branch is chosen.
type MappedFace={
 blinkLeft:number;blinkRight:number;eyeWide:number;browRaise:number;browFurrow:number;browSad:number;
 smile:number;frown:number;jawOpen:number;mouthPucker:number;cheekRaise:number;
 lookLeft:number;lookRight:number;lookUp:number;lookDown:number;
};
const emptyFace=():MappedFace=>({
 blinkLeft:0,blinkRight:0,eyeWide:0,browRaise:0,browFurrow:0,browSad:0,smile:0,frown:0,
 jawOpen:0,mouthPucker:0,cheekRaise:0,lookLeft:0,lookRight:0,lookUp:0,lookDown:0,
});

export const STANDARD_EXPRESSION_BRANCH="standard" as const;
export const TOON_EXPRESSION_BRANCH="toon-exaggerated" as const;
export const expressionBranches=[STANDARD_EXPRESSION_BRANCH,TOON_EXPRESSION_BRANCH] as const;
export type ExpressionBranch=typeof expressionBranches[number];
export const expressionBranchLabels={
 standard:"标准",
 "toon-exaggerated":"夸张卡通表演",
} as const;
export const DEFAULT_EXPRESSION_BRANCH:ExpressionBranch=STANDARD_EXPRESSION_BRANCH;

export const toonChannels=[
 "eyePop","jawDrop","limbStretch","squashStretch","talkOpen",
 "gazeX","gazeY","lidHalf","blink",
 "browLiftL","browLiftR","browTiltL","browTiltR",
] as const;
export type ToonChannel=typeof toonChannels[number];
export type ToonExpressionValues=Record<ToonChannel,number>;
export const toonChannelLabels:Record<ToonChannel,string>={
 eyePop:"眼球弹出",jawDrop:"下巴掉落",limbStretch:"肢体拉伸",squashStretch:"挤压拉伸",talkOpen:"音节口型",
 gazeX:"左右注视",gazeY:"上下注视",lidHalf:"半垂眼睑",blink:"眨眼",
 browLiftL:"左眉升降",browLiftR:"右眉升降",browTiltL:"左眉倾斜",browTiltR:"右眉倾斜",
};
export const toonChannelBounds:Record<ToonChannel,readonly [number,number]>={
 eyePop:[0,1],jawDrop:[0,1],limbStretch:[0,1],squashStretch:[-1,1],talkOpen:[0,1],
 gazeX:[-1,1],gazeY:[-1,1],lidHalf:[0,1],blink:[0,1],
 browLiftL:[-1,1],browLiftR:[-1,1],browTiltL:[-1,1],browTiltR:[-1,1],
};
/** Compact speaking oval stays below this jaw, so dialogue never reads as a jaw-drop. */
export const TALK_OPEN_JAW_MAX=.42;
export const TOON_REACTION_CHANNELS=["eyePop","jawDrop","limbStretch","squashStretch"] as const;

const finite=(n:unknown,fallback=0)=>typeof n==="number"&&Number.isFinite(n)?n:fallback;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const unit=(n:number)=>clamp(n,0,1);

export function resolveExpressionBranch(id?:string|null):ExpressionBranch{
 if(id==null||id===""||id===STANDARD_EXPRESSION_BRANCH)return STANDARD_EXPRESSION_BRANCH;
 if(Object.hasOwn(expressionBranchLabels,id)&&id===TOON_EXPRESSION_BRANCH)return TOON_EXPRESSION_BRANCH;
 throw Error("无效表情分支");
}

export function neutralToonExpression():ToonExpressionValues{
 return Object.fromEntries(toonChannels.map(k=>[k,0])) as ToonExpressionValues;
}

export function clampToonExpression(input:unknown):ToonExpressionValues{
 const src=input&&typeof input==="object"?input as Record<string,unknown>: {};
 const out=neutralToonExpression();
 for(const key of toonChannels){
  if(!Object.hasOwn(src,key))continue;
  const [min,max]=toonChannelBounds[key];
  out[key]=clamp(finite(src[key]),min,max);
 }
 // syllableLipSync is an accepted alias of the compact dialogue mouth.
 if(Object.hasOwn(src,"syllableLipSync")&&!Object.hasOwn(src,"talkOpen"))
  out.talkOpen=clamp(finite(src.syllableLipSync),0,1);
 return out;
}

export const toonPresetLabels={
 "neutral-clean":"干净中性",
 "annoyed-glare":"恼怒瞪视",
 "deadpan-side-eye":"冷面斜视",
 "wild-take-eyepop":"夸张瞪眼",
 "rubber-grab":"橡皮伸手",
 "squashed-defeat":"压扁挫败",
} as const;
export type ToonPreset=keyof typeof toonPresetLabels;
const presets:Record<ToonPreset,Partial<ToonExpressionValues>>={
 "neutral-clean":{},
 "annoyed-glare":{lidHalf:.58,gazeX:.12,browLiftL:-.72,browLiftR:-.72,browTiltL:-.8,browTiltR:-.8},
 "deadpan-side-eye":{lidHalf:.46,gazeX:.78,gazeY:-.08,browLiftL:.52,browLiftR:-.06,browTiltL:.1,browTiltR:-.04},
 "wild-take-eyepop":{eyePop:1,jawDrop:.94,lidHalf:0,blink:0,browLiftL:.92,browLiftR:.92,browTiltL:.18,browTiltR:.18,gazeY:.12},
 "rubber-grab":{limbStretch:.88,squashStretch:.42,eyePop:.22,browLiftL:.34,browLiftR:.28,talkOpen:0},
 "squashed-defeat":{squashStretch:-.86,lidHalf:.34,browLiftL:-.28,browLiftR:-.28,browTiltL:.86,browTiltR:.86,gazeY:-.42,jawDrop:0,eyePop:0},
};

export function toonPreset(id:string,strength=1):ToonExpressionValues{
 if(!Object.hasOwn(presets,id)||!Number.isFinite(strength)||strength<0||strength>1)throw Error("无效夸张卡通表情或强度");
 const src=presets[id as ToonPreset],out=neutralToonExpression();
 for(const key of toonChannels)out[key]=(src[key]??0)*strength;
 return clampToonExpression(out);
}

export function blendToonExpression(a:ToonExpressionValues,b:ToonExpressionValues,t:number):ToonExpressionValues{
 const u=unit(finite(t)),left=clampToonExpression(a),right=clampToonExpression(b),out=neutralToonExpression();
 for(const key of toonChannels)out[key]=left[key]+(right[key]-left[key])*u;
 return clampToonExpression(out);
}

/** Contrast gate: reactions stay 0 in ordinary dialogue and only pass on comic beats. */
export function gateToonReaction(value:number,beat:"dialogue"|"comedy"|"shock"="dialogue"):number{
 if(beat==="dialogue")return 0;
 return unit(finite(value));
}

export type SyllableLipSyncOptions={
 syllableHz?:number;
 maxOpen?:number;
 closedRatio?:number;
 pauses?:readonly number[];
 text?:string;
 punctuationPauseSec?:number;
};

const PUNCTUATION=/[，。！？、；：,.!?;:]/u;

function punctuationPauses(text:string,start:number,end:number):number[]{
 const chars=[...text];
 if(!chars.length)return [];
 const span=Math.max(1e-6,end-start),out:number[]=[];
 for(let i=0;i<chars.length;i++)if(PUNCTUATION.test(chars[i]!))out.push(start+span*(i+.5)/chars.length);
 return out;
}

/** Deterministic open/close dialogue mouth. Always returns to a closed line;
 never holds a jaw-drop. Closed frames land near the requested 35–45% band. */
export function evaluateSyllableLipSync(timeSec:number,lineStartSec:number,lineEndSec:number,options:SyllableLipSyncOptions={}):number{
 const t=finite(timeSec,NaN),start=finite(lineStartSec,NaN),end=finite(lineEndSec,NaN);
 if(!Number.isFinite(t)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 0;
 if(t<=start+1e-9||t>=end-1e-9)return 0;
 const hz=clamp(finite(options.syllableHz,4.4),2,8);
 const maxOpen=clamp(finite(options.maxOpen,.36),.12,TALK_OPEN_JAW_MAX);
 const closedRatio=clamp(finite(options.closedRatio,.4),.35,.45);
 const pause=clamp(finite(options.punctuationPauseSec,.14),.06,.4);
 const pauses=[...(options.pauses??[])];
 if(typeof options.text==="string")pauses.push(...punctuationPauses(options.text,start,end));
 for(const mark of pauses)if(Number.isFinite(mark)&&Math.abs(t-mark)<=pause*.5)return 0;
 const period=1/hz,local=t-start,phase=(local%period)/period;
 const close=closedRatio*.5;
 if(phase<close||phase>=1-close)return 0;
 const u=(phase-close)/(1-closedRatio);
 const envelope=u<.22?u/.22:u>.78?(1-u)/.22:1;
 const open=clamp(maxOpen*envelope,0,maxOpen);
 return open<1e-9?0:open;
}

export function applySyllableLipSync(values:ToonExpressionValues,timeSec:number,lineStartSec:number,lineEndSec:number,options?:SyllableLipSyncOptions):ToonExpressionValues{
 const next=clampToonExpression(values);
 next.talkOpen=evaluateSyllableLipSync(timeSec,lineStartSec,lineEndSec,options);
 return next;
}

/** Map optional toon controls onto the existing 15-channel face track. */
export function mapToonToFace(input:unknown):MappedFace{
 const v=clampToonExpression(input),face=emptyFace();
 const blink=Math.max(v.blink,v.lidHalf*.62);
 face.blinkLeft=unit(blink);face.blinkRight=unit(blink);
 face.eyeWide=unit(v.eyePop);
 face.lookLeft=unit(-v.gazeX);face.lookRight=unit(v.gazeX);
 face.lookDown=unit(-v.gazeY);face.lookUp=unit(v.gazeY);
 const lift=(v.browLiftL+v.browLiftR)/2,tilt=(v.browTiltL+v.browTiltR)/2;
 face.browRaise=unit(lift);
 face.browFurrow=unit(Math.max(0,-lift)+Math.max(0,-tilt)*.55);
 face.browSad=unit(Math.max(0,tilt));
 // Dialogue uses a compact jaw; jawDrop is reserved for shock and wins when both are set.
 face.jawOpen=unit(Math.max(v.talkOpen*TALK_OPEN_JAW_MAX,v.jawDrop));
 face.frown=unit(Math.max(0,-lift)*.35);
 return face;
}

export function resolveToonExpression(input:unknown){
 const v=clampToonExpression(input);
 const squash=v.squashStretch<0?-v.squashStretch:0,stretch=v.squashStretch>0?v.squashStretch:0;
 return {
  values:v,
  face:mapToonToFace(v),
  mouth:{talkOpen:v.talkOpen,jawDrop:v.jawDrop,speakingJaw:v.talkOpen*TALK_OPEN_JAW_MAX,shockJaw:v.jawDrop},
  eyes:{
   pop:v.eyePop,gazeX:v.gazeX,gazeY:v.gazeY,lidHalf:v.lidHalf,blink:v.blink,
   left:{lift:v.browLiftL,tilt:v.browTiltL},right:{lift:v.browLiftR,tilt:v.browTiltR},
  },
  body:{
   limbStretch:v.limbStretch,
   squash,stretch,
   // Volume-preserving squash/stretch factors, identity when the channel is 0.
   scaleX:1+squash*.28-stretch*.16-v.limbStretch*.04,
   scaleY:1-squash*.32+stretch*.38+v.limbStretch*.22,
  },
 };
}

export function resolveBranchedFace<T extends MappedFace>(branch:string|null|undefined,face:T,toon?:unknown):T|MappedFace{
 return resolveExpressionBranch(branch)===TOON_EXPRESSION_BRANCH?mapToonToFace(toon??{}):face;
}
