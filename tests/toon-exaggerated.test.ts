import {expect,test} from "bun:test";
import {faceChannels,facePresetLabels,facePreset,neutralFace,faceTrackSchema,sampleFace,resolveFace} from "../shared/skeletal-motion/facial-expression";
import {
 DEFAULT_EXPRESSION_BRANCH,STANDARD_EXPRESSION_BRANCH,TOON_EXPRESSION_BRANCH,expressionBranchLabels,
 resolveExpressionBranch,neutralToonExpression,clampToonExpression,toonPreset,toonPresetLabels,toonChannels,
 evaluateSyllableLipSync,applySyllableLipSync,mapToonToFace,resolveToonExpression,resolveBranchedFace,
 gateToonReaction,TALK_OPEN_JAW_MAX,blendToonExpression,
} from "../shared/skeletal-motion/toon-exaggerated";

test("default expression branch stays standard and leaves the 15-channel face path unchanged",()=>{
 expect(DEFAULT_EXPRESSION_BRANCH).toBe(STANDARD_EXPRESSION_BRANCH);
 expect(resolveExpressionBranch()).toBe("standard");
 expect(resolveExpressionBranch(null)).toBe("standard");
 expect(resolveExpressionBranch("")).toBe("standard");
 expect(resolveExpressionBranch("standard")).toBe("standard");
 expect(resolveExpressionBranch("toon-exaggerated")).toBe(TOON_EXPRESSION_BRANCH);
 expect(Object.hasOwn(expressionBranchLabels,"toon-exaggerated")).toBe(true);
 expect(faceChannels).toHaveLength(15);expect(Object.keys(facePresetLabels)).toHaveLength(9);
 const happy=facePreset("happy"),neutral=neutralFace();
 expect(resolveBranchedFace(undefined,happy)).toEqual(happy);
 expect(resolveBranchedFace("standard",happy,toonPreset("wild-take-eyepop"))).toEqual(happy);
 expect(sampleFace(faceTrackSchema.parse({base:neutral,keys:[{time:1,values:happy,ease:"linear"}]}),1)).toEqual(happy);
 expect(resolveFace(neutral).jaw).toBe(0);
});

test("toon-exaggerated clamps bounds, scales presets, and keeps reactions at rest unless authored",()=>{
 expect(toonChannels).toHaveLength(13);
 expect(Object.keys(toonPresetLabels)).toEqual(["neutral-clean","annoyed-glare","deadpan-side-eye","wild-take-eyepop","rubber-grab","squashed-defeat"]);
 const clean=toonPreset("neutral-clean");
 expect(clean).toEqual(neutralToonExpression());
 for(const id of Object.keys(toonPresetLabels)){
  const full=toonPreset(id),half=toonPreset(id,.5);
  for(const key of toonChannels){
   const [min,max]=key==="squashStretch"||key.startsWith("gaze")||key.startsWith("brow")?[-1,1]:[0,1];
   expect(full[key]>=min&&full[key]<=max).toBe(true);
   expect(half[key]).toBeCloseTo(full[key]*.5);
  }
  expect(JSON.stringify(full)).not.toMatch(/#[0-9a-fA-F]{3,8}|styleCard|palette|skin/i);
 }
 const wild=toonPreset("wild-take-eyepop");
 expect(wild.eyePop).toBe(1);expect(wild.jawDrop).toBeGreaterThan(.9);expect(wild.talkOpen).toBe(0);
 const grab=toonPreset("rubber-grab");expect(grab.limbStretch).toBeGreaterThan(.8);expect(grab.squashStretch).toBeGreaterThan(0);
 const defeat=toonPreset("squashed-defeat");expect(defeat.squashStretch).toBeLessThan(-.8);expect(defeat.browTiltL).toBeGreaterThan(.8);expect(defeat.browTiltR).toBeGreaterThan(.8);
 const annoyed=toonPreset("annoyed-glare");expect(annoyed.browLiftL).toBeLessThan(0);expect(annoyed.browTiltL).toBeLessThan(0);expect(annoyed.lidHalf).toBeGreaterThan(.5);
 const deadpan=toonPreset("deadpan-side-eye");expect(deadpan.browLiftL).toBeGreaterThan(deadpan.browLiftR);expect(Math.abs(deadpan.gazeX)).toBeGreaterThan(.5);
 const clamped=clampToonExpression({eyePop:4,jawDrop:-2,limbStretch:1.7,squashStretch:3,talkOpen:-1,gazeX:8,gazeY:-4,lidHalf:2,blink:-.3,browLiftL:5,browLiftR:-5,browTiltL:2,browTiltR:-3,syllableLipSync:.4});
 expect(clamped.eyePop).toBe(1);expect(clamped.jawDrop).toBe(0);expect(clamped.squashStretch).toBe(1);expect(clamped.gazeX).toBe(1);expect(clamped.browLiftR).toBe(-1);
 expect(clampToonExpression({syllableLipSync:.33}).talkOpen).toBeCloseTo(.33);
 expect(gateToonReaction(.9)).toBe(0);expect(gateToonReaction(.9,"dialogue")).toBe(0);expect(gateToonReaction(.9,"comedy")).toBeCloseTo(.9);
 expect(resolveToonExpression({}).body.scaleX).toBe(1);expect(resolveToonExpression({}).body.scaleY).toBe(1);
 expect(resolveToonExpression(defeat).body.squash).toBeGreaterThan(.8);
 expect(blendToonExpression(clean,wild,.5).eyePop).toBeCloseTo(.5);
 expect(()=>toonPreset("happy")).toThrow();expect(()=>toonPreset("neutral-clean",1.2)).toThrow();
 expect(()=>resolveExpressionBranch("cinematic")).toThrow();
});

test("syllable lip-sync alternates closed and compact open, pauses on punctuation, and stays distinct from jawDrop",()=>{
 const start=1,end=3,samples:number[]=[];
 for(let t=start;t<=end;t+=1/60)samples.push(evaluateSyllableLipSync(t,start,end));
 const inner=samples.slice(1,-1);
 const closed=inner.filter(v=>v===0).length/inner.length;
 expect(closed).toBeGreaterThanOrEqual(.35);expect(closed).toBeLessThanOrEqual(.45);
 expect(Math.max(...samples)).toBeGreaterThan(.2);expect(Math.max(...samples)).toBeLessThanOrEqual(TALK_OPEN_JAW_MAX);
 expect(samples[0]).toBe(0);expect(samples.at(-1)).toBe(0);
 expect(evaluateSyllableLipSync(.2,start,end)).toBe(0);expect(evaluateSyllableLipSync(3.4,start,end)).toBe(0);
 let opened=false,closedAfter=false;
 for(const v of inner){if(v>0)opened=true;else if(opened)closedAfter=true;}
 expect(opened&&closedAfter).toBe(true);
 const paused=evaluateSyllableLipSync(2,start,end,{pauses:[2]});
 expect(paused).toBe(0);
 const spoken=evaluateSyllableLipSync(1.12,start,end,{text:"你好，枫桥。"});
 const commaAt=start+(end-start)*(2.5/6);
 expect(evaluateSyllableLipSync(commaAt,start,end,{text:"你好，枫桥。"})).toBe(0);
 expect(spoken).toBeGreaterThanOrEqual(0);
 const talking=applySyllableLipSync(toonPreset("annoyed-glare"),1.12,start,end);
 expect(talking.jawDrop).toBe(0);expect(talking.eyePop).toBe(0);expect(talking.talkOpen).toBe(evaluateSyllableLipSync(1.12,start,end));
 const mappedTalk=mapToonToFace({talkOpen:1,jawDrop:0});
 const mappedDrop=mapToonToFace({talkOpen:0,jawDrop:1});
 expect(mappedTalk.jawOpen).toBeCloseTo(TALK_OPEN_JAW_MAX);expect(mappedDrop.jawOpen).toBe(1);
 expect(mappedTalk.jawOpen).toBeLessThan(mappedDrop.jawOpen);
 expect(mapToonToFace(toonPreset("neutral-clean"))).toEqual(neutralFace());
 expect(resolveBranchedFace("toon-exaggerated",neutralFace(),toonPreset("wild-take-eyepop")).eyeWide).toBe(1);
});

test("independent brows, gaze, lids and prototype keys stay bounded and safe",()=>{
 const left=clampToonExpression({browLiftL:.8,browLiftR:-.4,browTiltL:.3,browTiltR:-.7,gazeX:-.5,gazeY:.25,lidHalf:.4,blink:.1});
 expect(left.browLiftL).toBe(.8);expect(left.browLiftR).toBe(-.4);expect(left.browTiltL).toBe(.3);expect(left.browTiltR).toBe(-.7);
 const face=mapToonToFace(left);
 expect(face.lookLeft).toBeCloseTo(.5);expect(face.lookRight).toBe(0);expect(face.lookUp).toBeCloseTo(.25);
 expect(face.blinkLeft).toBeGreaterThanOrEqual(.4*.62);expect(resolveToonExpression(left).eyes.left.lift).toBe(.8);
 expect(resolveToonExpression(left).eyes.right.tilt).toBe(-.7);
 const polluted=Object.assign(Object.create({eyePop:1,jawDrop:1,__proto__:{limbStretch:1}}),{gazeX:.2});
 const safe=clampToonExpression(polluted);
 expect(safe.eyePop).toBe(0);expect(safe.jawDrop).toBe(0);expect(safe.limbStretch).toBe(0);expect(safe.gazeX).toBe(.2);
 expect(Object.hasOwn({["__proto__"]:1} as Record<string,number>,"eyePop")).toBe(false);
 expect(()=>toonPreset("__proto__")).toThrow();expect(()=>toonPreset("constructor")).toThrow();expect(()=>toonPreset("toString")).toThrow();
 expect(()=>resolveExpressionBranch("__proto__")).toThrow();expect(()=>resolveExpressionBranch("constructor")).toThrow();
 expect(clampToonExpression(null)).toEqual(neutralToonExpression());
 expect(clampToonExpression({eyePop:Number.NaN,gazeX:Number.POSITIVE_INFINITY}).eyePop).toBe(0);
});
