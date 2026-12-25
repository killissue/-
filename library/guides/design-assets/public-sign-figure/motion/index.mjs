// Public Sign Figure: dialogue, profile stance and side-view running.
import data from './gestures.json' with {type:'json'};
import {indexLibrary,sample} from './motion.mjs';
import {solvePose} from './rig.mjs';
export {drawJointChain,solveProjectedArm,armBendDuringTurn} from './joints.mjs';
export {drawFigure,solvePose,solveProfileGrips} from './rig.mjs';
export {runPose,cycle as runCycleSeconds} from './run-cycle.mjs';

const bank=indexLibrary(data);
export const dialoguePresets=Object.freeze(data.gestures.map(({id,meaning,to,context})=>Object.freeze({id,meaning,to,context})));

export function dialoguePose(id,time,options) {
 const gesture=bank.get(id);
 if(!gesture)throw new RangeError('Unknown public-sign-figure dialogue preset: '+id);
 const controls=sample(gesture,time,options);
 return {controls,...solvePose(controls)};
}

/** Side-on stationary pose with fixed primary and secondary sole anchors. */
export function profileStandPose(controls,{farHandTarget}={}){
 return {controls,...solvePose(controls,{stance:'profile',farHandTarget})};
}

// New production path: 3D relationships with a flat output. Existing exports
// above remain only for old 2D scenes and their offline previews.
export {createPublicSignFigure,publicSignFigureMode} from './spatial/figure.mjs';
export {createPublicSignMotion} from './spatial/pose.mjs';

// Optional contact pose on the same 3D rig; no automatic project or physics mode.
export {createAnchoredPose,sideStepTrack} from "./spatial/anchored-pose.mjs";
