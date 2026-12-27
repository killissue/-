// Independently sample the native stage's actual transforms against the shared semantic track.
import {readFileSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
import {storyStageSchema,evaluateStoryStage} from "../../../shared/story-stage.ts";
import {compiled,FPS,FRAMES} from "./story.mjs";
import {weightDistance,beamAngle,gateBottom,LEVER} from "../mechanism.ts";
const out=resolve(process.argv[2]??"work/rule-adventure-toy-v2"),stage=storyStageSchema.parse(JSON.parse(readFileSync(join(out,"stage.json"),"utf8")));
const proof=JSON.parse(readFileSync(join(out,"evidence.json"),"utf8"));
const bytes=readFileSync(new URL("../event-track.json",import.meta.url));
if(createHash("sha256").update(bytes).digest("hex")!==proof.eventTrackSha256)throw Error("Event track mismatch");
const floor=.205,py=2.96+floor;
let maxGateError=0,maxWeightError=0,maxRobotError=0,clearanceMin=Infinity,crossFrames=0;
const samples={};
for(let f=0;f<FRAMES;f++){
 const semantic=compiled.at(f).state,poses=evaluateStoryStage(stage,f/FPS).objects;
 const get=id=>poses.find(o=>o.id===id);
 const g=get("gate"),b=get("body"),w=get("weight"),head=get("head"),bulb=get("bulb");
 const a=beamAngle(Number(semantic["gate-open"])),d=weightDistance(Number(semantic["weight-pos"]))/100;
 const expectedGate=floor+(LEVER.ground-gateBottom(Number(semantic["gate-open"])))/100;
 const expectedWeight=[-d*Math.cos(a)+.18*Math.sin(a),py+d*Math.sin(a)+.18*Math.cos(a),0];
 maxGateError=Math.max(maxGateError,Math.abs(g.position[1]-expectedGate));
 maxWeightError=Math.max(maxWeightError,Math.hypot(...w.position.map((x,i)=>x-expectedWeight[i])));
 maxRobotError=Math.max(maxRobotError,Math.abs(b.position[0]-(Number(semantic["robot-x"])*12.8-6.4)));
 if(b.position[0]>1.56&&b.position[0]<2.50){
  crossFrames++;const clearance=g.position[1]-(head.position[1]+.45);
  clearanceMin=Math.min(clearanceMin,clearance);
  if(semantic.latched!=="yes"||clearance<0)throw Error("Robot crossed before lock or geometrically clips gate F"+f)
 }
 if(f<=269&&Math.abs(g.position[1]-floor)>.001)throw Error("Gate lifted prematurely");
 if(f<543&&bulb.scale[0]>.0501)throw Error("Light too early");
 if([268,353,380,412,476,543,620].includes(f))samples[f]={gate:g.position[1],weight:w.position,robot:b.position,bulb:bulb.scale[0],lock:semantic.latched};
}
if(!crossFrames||maxGateError>.06||maxWeightError>.08||maxRobotError>.10)throw Error(JSON.stringify({crossFrames,maxGateError,maxWeightError,maxRobotError}));
const outProof={nativeFrameSamples:FRAMES,trackSha256:proof.eventTrackSha256,gateErrorMetres:maxGateError,weightErrorMetres:maxWeightError,robotErrorMetres:maxRobotError,crossFrames,minGateClearanceMetres:clearanceMin,samples,limitations:"Authored key interpolation; simplified conservative head envelope, not full-geometry collision solver."};
writeFileSync(join(out,"stage-verification.json"),JSON.stringify(outProof,null,2));console.log(JSON.stringify(outProof,null,2))
