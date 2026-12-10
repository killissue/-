// Public Sign Figure v1.0: stand-up dialogue performance and side-view running.
import data from './gestures.json' with {type:'json'};
import {indexLibrary,sample} from './motion.mjs';
import {solvePose} from './rig.mjs';
export {drawJointChain,solveProjectedArm,armBendDuringTurn} from './joints.mjs';
export {drawFigure} from './rig.mjs';
export {runPose,cycle as runCycleSeconds} from './run-cycle.mjs';

const bank=indexLibrary(data);
export const dialoguePresets=Object.freeze(data.gestures.map(({id,meaning,to,context})=>Object.freeze({id,meaning,to,context})));

export function dialoguePose(id,time,options) {
 const gesture=bank.get(id);
 if(!gesture)throw new RangeError('Unknown public-sign-figure dialogue preset: '+id);
 const controls=sample(gesture,time,options);
 return {controls,...solvePose(controls)};
}
