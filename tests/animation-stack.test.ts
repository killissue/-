import {test,expect} from "bun:test";
import {compileAnimationStack} from "../shared/motion-score";
import {referenceStack,FPS,INTRO,STAGE,RELEASE_FRAME,OUTRO} from "../shared/animation-stack/reference";
import {evaluateStoryStage} from "../shared/story-stage";
import {stageAnchors} from "../shared/rendered-memory";
import {generatedSrgbToRec709Filter} from "../scripts/lib/video-output.mjs";
test("common clock preserves half-open authored intervals and exact event positions",()=>{
 const r=referenceStack(),c=r.clock;
 expect(c.totalFrames).toBe(INTRO+STAGE+OUTRO);expect(c.at(INTRO-1).shot.id).toBe("signal");expect(c.at(INTRO).localFrame).toBe(0);
 expect(c.at(INTRO+STAGE-1).shot.id).toBe("body");expect(c.at(INTRO+STAGE).shot.id).toBe("echo");
 expect(c.at(INTRO+.5).localSeconds).toBe(.5/FPS);expect(()=>c.at(c.totalFrames)).toThrow();
 expect(()=>compileAnimationStack({...c.plan,shots:c.plan.shots.map((s,i)=>i===1?{...s,start:s.start+1}:s)})).toThrow();
 expect(()=>compileAnimationStack({...c.plan,events:[...c.plan.events,{...c.plan.events[0],frame:c.totalFrames}]})).toThrow();
 expect(c.audioCues.map(cue=>cue.frame)).toEqual(c.plan.events.filter(e=>e.sound).map(e=>e.frame));
 expect(c.audioCues.find(e=>e.id==="impact")?.seconds).toBe(r.impactFrame/FPS);
});
test("native contact, release, first floor impact, and projected handoff",()=>{
 const r=referenceStack();expect(r.sampled.slice(0,RELEASE_FRAME+1).every(f=>f.contact!==null&&f.contact<1e-9)).toBe(true);
 expect(r.sampled.slice(RELEASE_FRAME+1).every(f=>f.contact===null)).toBe(true);
 expect(r.sampled[r.impactFrame-INTRO]!.ball[1]).toBeLessThanOrEqual(.001);
 expect(r.sampled.slice(RELEASE_FRAME+1,r.impactFrame-INTRO).every(f=>f.ball[1]>.001)).toBe(true);
 expect(r.sampled.every(f=>!f.penetration.length)).toBe(true);expect(r.anchors.start.visibility).toBe("visible");expect(r.anchors.end.visibility).toBe("visible");
 expect(r.graphicAnchor(INTRO-1)).toEqual({x:r.anchors.start.x,y:r.anchors.start.y});
 expect(r.graphicAnchor(INTRO+STAGE)).toEqual({x:r.anchors.end.x,y:r.anchors.end.y});
 const a=evaluateStoryStage(r.stage,1.12);evaluateStoryStage(r.stage,3.9);expect(evaluateStoryStage(r.stage,1.12)).toEqual(a);
 expect(stageAnchors(r.stage,(STAGE-1)/FPS,16/9).find(a=>a.id==="object:pulse")?.position).toEqual([r.anchors.end.x,r.anchors.end.y]);
});
test("generated sRGB adapter conversion requires actual matrix and Rec.709 transfer",()=>{
 expect(generatedSrgbToRec709Filter("bt709")).toContain("itrc=srgb");expect(generatedSrgbToRec709Filter("smpte170m")).toContain("all=bt709");expect(()=>generatedSrgbToRec709Filter("unknown")).toThrow();
});
